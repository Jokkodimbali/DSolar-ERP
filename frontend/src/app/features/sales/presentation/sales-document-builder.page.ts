import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { ApplicationDatePipe } from '../../../shared/ui/application-date.pipe';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, NavigationEnd, Router, RouterLink } from '@angular/router';
import { catchError, filter, finalize, forkJoin, of, switchMap } from 'rxjs';
import { AutoFilterSubmitDirective } from '../../../shared/ui/auto-filter-submit.directive';
import { DebouncedSearchDirective } from '../../../shared/ui/debounced-search.directive';
import { isRecord } from '../../../core/api/api-contract';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';
import { PaginationComponent } from '../../../shared/ui/pagination.component';
import { NumericInputDirective } from '../../../shared/ui/numeric-input.directive';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import { ApplicationPreferencesService } from '../../settings/application/application-preferences.service';
import { CompanySettingsApi } from '../../settings/infrastructure/company-settings.api';
import {
  customerInput,
  parsePendingCustomer,
  type Customer,
  type PendingCustomer,
} from '../domain/customer.contract';
import { formatMoney } from '../../dashboard/domain/dashboard.contract';
import type { Store } from '../../stores/domain/store.contract';
import { storeId } from '../../stores/domain/store.contract';
import {
  deliveryInput,
  deliveryUpdateInput,
  deliveryStorageKey,
  parseDeliveryInput,
  type Delivery,
  type DeliveryInput,
} from '../domain/delivery.contract';
import { canInvoice, invoiceUpdateInput } from '../domain/invoice.contract';
import { newProformaReference } from '../domain/proforma-reference';
import {
  parsePendingProforma,
  proformaStorageKey,
  type PendingProforma,
} from '../domain/pending-proforma.contract';
import { expiryInput, keepSelected } from '../domain/proforma-form.contract';
import { proformaInput, type LineDraft, type SaleOption } from '../domain/proforma.contract';
import { type OrderDetail, type parseOrderPage } from '../domain/order-view.contract';
import type { DeliveryProgress } from '../domain/delivery.contract';
import type { Invoice } from '../domain/invoice.contract';
import type { Proforma } from '../domain/proforma-view.contract';
import { DeliveriesApi } from '../infrastructure/deliveries.api';
import { InvoicesApi } from '../infrastructure/invoices.api';
import { OrderViewApi } from '../infrastructure/order-view.api';
import { ProformaApi } from '../infrastructure/proforma.api';
import { CustomersApi } from '../infrastructure/customers.api';
import { ProductsApi } from '../../products/infrastructure/products.api';

type DocumentKind = 'proforma' | 'invoice' | 'delivery';

function scaled(value: string, decimals: number, maxWhole: number): bigint | null {
  const normalized = value.trim().replace(',', '.');
  if (!new RegExp('^\\d{1,' + maxWhole + '}(?:\\.\\d{1,' + decimals + '})?$').test(normalized)) return null;
  const [whole = '0', fraction = ''] = normalized.split('.');
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0'));
}

function round(value: bigint, divisor: bigint): bigint {
  return (value + divisor / 2n) / divisor;
}

function amount(cents: bigint): string {
  return (cents / 100n).toString() + '.' + String(cents % 100n).padStart(2, '0');
}

function cents(value: string): bigint {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

function catalogueProductIds(state: unknown): string[] {
  if (!isRecord(state) || !Array.isArray(state['catalogueProductIds'])) return [];
  const ids: string[] = [];
  for (const value of state['catalogueProductIds']) {
    if (typeof value !== 'string') continue;
    try {
      ids.push(storeId(value));
    } catch {
      continue;
    }
  }
  return [...new Set(ids)].slice(0, 100);
}

function lineForm(line?: Partial<LineDraft>) {
  const field = (value = '') =>
    new FormControl(value, { nonNullable: true, validators: [Validators.required] });
  return new FormGroup({
    productId: field(line?.productId),
    storeId: field(line?.storeId),
    quantity: field(line?.quantity ?? '1'),
    unitPrice: field(line?.unitPrice),
    discount: field(line?.discount ?? '0'),
    taxRate: field(line?.taxRate),
  });
}

@Component({
  selector: 'app-sales-document-builder',
  host: { class: 'sales-page sales-page--builder' },
  imports: [
    DebouncedSearchDirective,
    AutoFilterSubmitDirective,
    ApplicationDatePipe,
    ReactiveFormsModule,
    RouterLink,
    PageHeaderComponent,
    FeedbackComponent,
    PaginationComponent,
    NumericInputDirective,
    ModalComponent,
    UiIconComponent,
  ],
  templateUrl: './sales-document-builder.page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SalesDocumentBuilderPage {
  private readonly proformas = inject(ProformaApi);
  private readonly invoices = inject(InvoicesApi);
  private readonly deliveries = inject(DeliveriesApi);
  private readonly ordersApi = inject(OrderViewApi);
  private readonly customersApi = inject(CustomersApi);
  private readonly productsApi = inject(ProductsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly companyApi = inject(CompanySettingsApi);
  private readonly preferences = inject(ApplicationPreferencesService);
  private readonly destroy = inject(DestroyRef);
  readonly session = inject(SessionService);

  readonly kind = signal<DocumentKind>('proforma');
  readonly customers = signal<SaleOption[]>([]);
  readonly customerResults = signal<Customer[]>([]);
  readonly selectedCustomer = signal<Customer | null>(null);
  readonly customerMode = signal<'existing' | 'new'>('existing');
  readonly customerLoading = signal(false);
  readonly step = signal<1 | 2>(1);
  readonly products = signal<SaleOption[]>([]);
  readonly commercialProducts = signal<SaleOption[]>([]);
  readonly stores = signal<Store[]>([]);
  readonly company = this.preferences.companyBrand;
  readonly companyLogo = signal('');
  readonly ordersPage = signal<ReturnType<typeof parseOrderPage> | null>(null);
  readonly order = signal<OrderDetail | null>(null);
  readonly deliveryProgress = signal<DeliveryProgress | null>(null);
  readonly existingInvoice = signal<Invoice | null>(null);
  readonly checkingInvoice = signal(false);
  readonly loading = signal(false);
  readonly referencesLoading = signal(false);
  readonly cataloguePrefillLoading = signal(false);
  readonly prefilledFromCatalogue = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly created = signal<{ kind: DocumentKind; number: string; id: string } | null>(null);
  readonly savedAction = signal<'created' | 'updated'>('created');
  readonly edit = signal<{ kind: DocumentKind; id: string; orderId?: string } | null>(null);
  readonly editingProforma = signal<Proforma | null>(null);
  readonly editingInvoice = signal<Invoice | null>(null);
  readonly editingDelivery = signal<Delivery | null>(null);
  readonly invoiceEdits = signal<Record<string, { unitPrice: string; discount: string; taxRate: string }>>(
    {},
  );
  readonly pendingProforma = signal<PendingProforma | null>(null);
  readonly pendingCustomer = signal<PendingCustomer | null>(null);
  readonly customerQuery = signal('');
  readonly productQuery = signal('');
  readonly orderQuery = signal('');
  readonly customerPage = signal({ page: 1, pages: 1 });
  readonly productPage = signal({ page: 1, pages: 1 });
  readonly selectedOrderId = signal('');
  readonly deliveryValues = signal<Record<string, string>>({});
  readonly pendingDelivery = signal(false);
  readonly proformaReference = signal(newProformaReference());
  readonly draft = signal({ customerId: '', lines: [] as LineDraft[] });
  readonly today = new Date();
  private companyLogoObjectUrl = '';
  private companyLogoPath = '';
  private customerSearchTimer: ReturnType<typeof setTimeout> | null = null;
  private customerSearchRequest = 0;
  private catalogueProductSelection: string[] = [];
  private customerOperationStorageKey = '';
  readonly manualCustomerForm = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(180)],
    }),
    taxId: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(100)] }),
    phone: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(50)] }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.email, Validators.maxLength(254)],
    }),
    address: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500)] }),
  });
  readonly form = new FormGroup({
    customerId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    expiry: new FormControl('', { nonNullable: true }),
    lines: new FormArray([lineForm()]),
  });

  readonly proformaPreview = computed(() => {
    const snapshot = this.draft();
    const lines = snapshot.lines.map((line) => {
      const quantity = scaled(line.quantity, 3, 15);
      const unitPrice = scaled(line.unitPrice, 2, 16);
      const discount = scaled(line.discount, 2, 16);
      const taxRate = scaled(line.taxRate, 4, 3);
      const rawHt =
        quantity !== null && unitPrice !== null && discount !== null
          ? quantity * unitPrice - discount * 1000n
          : -1n;
      const htCents = rawHt >= 0n ? round(rawHt, 1000n) : 0n;
      const taxCents = taxRate !== null && rawHt >= 0n ? round(htCents * taxRate, 1000000n) : 0n;
      const product = this.products().find((item) => item.id === line.productId);
      const option = this.commercialProducts().find((item) => item.id === line.productId);
      const stock = option?.stocks?.find((item) => item.storeId === line.storeId);
      const store = this.stores().find((item) => item.id === line.storeId);
      return {
        name: product?.name || 'Article à sélectionner',
        store: stock?.storeName || store?.name || 'Magasin à sélectionner',
        quantity: line.quantity,
        ht: amount(htCents),
        tax: amount(taxCents),
        total: amount(htCents + taxCents),
      };
    });
    return {
      lines,
      ht: amount(lines.reduce((sum, line) => sum + cents(line.ht), 0n)),
      tax: amount(lines.reduce((sum, line) => sum + cents(line.tax), 0n)),
      total: amount(lines.reduce((sum, line) => sum + cents(line.total), 0n)),
      customer:
        this.selectedCustomer()?.name ||
        this.manualCustomerForm.controls.name.value ||
        'Client à sélectionner',
      customerAddress: this.selectedCustomer()?.address || this.manualCustomerForm.controls.address.value,
      customerTaxId: this.selectedCustomer()?.taxId || this.manualCustomerForm.controls.taxId.value,
      customerPhone: this.selectedCustomer()?.phone || this.manualCustomerForm.controls.phone.value,
      customerEmail: this.selectedCustomer()?.email || this.manualCustomerForm.controls.email.value,
    };
  });

  readonly invoicePreview = computed(() => {
    const invoice = this.editingInvoice();
    if (!invoice) return null;
    const order = this.order();
    const edits = this.invoiceEdits();
    const lines = invoice.lines.map((line) => {
      const edit = edits[line.id] ?? line;
      const quantity = scaled(line.quantity, 3, 15);
      const unitPrice = scaled(edit.unitPrice, 2, 16);
      const discount = scaled(edit.discount, 2, 16);
      const taxRate = scaled(edit.taxRate, 4, 3);
      const rawHt =
        quantity !== null && unitPrice !== null && discount !== null
          ? quantity * unitPrice - discount * 1000n
          : -1n;
      const htCents = rawHt >= 0n ? round(rawHt, 1000n) : 0n;
      const taxCents = taxRate !== null && rawHt >= 0n ? round(htCents * taxRate, 1000000n) : 0n;
      return {
        name:
          order?.lines.find((candidate) => candidate.productId === line.productId)?.product ?? line.productId,
        quantity: line.quantity,
        total: amount(htCents + taxCents),
      };
    });
    const total = amount(lines.reduce((sum, line) => sum + cents(line.total), 0n));
    return { lines, total };
  });

  constructor() {
    const browserState: unknown = typeof history === 'undefined' ? undefined : (history.state as unknown);
    const navigationState: unknown = this.router.getCurrentNavigation()?.extras.state ?? browserState;
    this.catalogueProductSelection = catalogueProductIds(navigationState);
    this.prefilledFromCatalogue.set(this.catalogueProductSelection.length > 0);
    const kind = this.route.snapshot.paramMap.get('kind');
    const id = this.route.snapshot.paramMap.get('id');
    const orderId = this.route.snapshot.paramMap.get('orderId');
    if (id && (kind === 'proforma' || kind === 'invoice' || kind === 'delivery')) {
      try {
        this.edit.set({ kind, id: storeId(id), ...(orderId ? { orderId: storeId(orderId) } : {}) });
        this.kind.set(kind);
      } catch {
        this.error.set('Référence de document invalide.');
      }
    }
    this.destroy.onDestroy(() => {
      if (this.companyLogoObjectUrl) URL.revokeObjectURL(this.companyLogoObjectUrl);
      if (this.customerSearchTimer) clearTimeout(this.customerSearchTimer);
    });
    effect((onCleanup) => {
      const logoUrl = this.company().logoUrl;
      if (logoUrl === this.companyLogoPath) return;
      this.companyLogoPath = logoUrl;
      if (this.companyLogoObjectUrl) URL.revokeObjectURL(this.companyLogoObjectUrl);
      this.companyLogoObjectUrl = '';
      this.companyLogo.set('');
      if (!logoUrl) return;
      const subscription = this.companyApi
        .image(logoUrl)
        .pipe(catchError(() => of(null)))
        .subscribe((blob) => {
          if (!blob || !['image/png', 'image/jpeg'].includes(blob.type)) return;
          const url = URL.createObjectURL(blob);
          this.companyLogoObjectUrl = url;
          this.companyLogo.set(url);
        });
      onCleanup(() => subscription.unsubscribe());
    });
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        filter((event) => /^\/ventes\/nouvelle(?:\/|$)/.test(event.urlAfterRedirects.split('?')[0] ?? '')),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe(() => this.loadCompanyBrand());
    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(() => this.draft.set(this.formSnapshot()));
    this.manualCustomerForm.valueChanges
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(() => this.draft.update((draft) => ({ ...draft })));
    this.loadReferences();
    if (!this.edit()) this.restorePendingCustomer();
  }

  closeBuilder(): void {
    if (this.busy()) return;
    const edit = this.edit();
    const kind = edit?.kind ?? this.kind();
    const destination =
      kind === 'proforma'
        ? '/ventes/proformas'
        : kind === 'invoice'
          ? '/ventes/factures'
          : edit?.orderId
            ? '/ventes/commandes/' + edit.orderId
            : '/ventes/commandes';
    void this.router.navigateByUrl(destination);
  }

  private restorePendingCustomer(): void {
    const actor = this.session.user()?.id;
    if (!actor) return;
    this.customerOperationStorageKey = 'dsolar.proforma.pending-customer.v1:' + storeId(actor);
    try {
      const raw = sessionStorage.getItem(this.customerOperationStorageKey);
      if (!raw) return;
      const pending = parsePendingCustomer(JSON.parse(raw));
      this.pendingCustomer.set(pending);
      this.customerMode.set('new');
      this.manualCustomerForm.reset({
        name: pending.input.name,
        taxId: pending.input.taxId ?? '',
        phone: pending.input.phone ?? '',
        email: pending.input.email ?? '',
        address: pending.input.address ?? '',
      });
    } catch {
      this.error.set('Les coordonnées du nouveau client en attente ne peuvent pas être relues.');
    }
  }

  private loadCompanyBrand(): void {
    this.companyApi
      .documentBrand()
      .pipe(
        takeUntilDestroyed(this.destroy),
        catchError(() => of(null)),
      )
      .subscribe((brand) => {
        if (!brand) return;
        this.preferences.updateBrand(brand);
      });
  }

  private formSnapshot() {
    const value = this.form.getRawValue();
    return { customerId: value.customerId, lines: value.lines };
  }

  private loadReferences(): void {
    const actor = this.session.user()?.id;
    if (actor && !this.edit()) {
      try {
        const raw = sessionStorage.getItem(proformaStorageKey(actor));
        if (raw) {
          const pending = parsePendingProforma(JSON.parse(raw));
          this.pendingProforma.set(pending);
          this.proformaReference.set(pending.number);
        }
      } catch {
        this.error.set('Le devis en attente ne peut pas être relu. Vérifiez le stockage de cette session.');
      }
    }
    this.referencesLoading.set(true);
    this.proformas
      .options(null)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.referencesLoading.set(false)),
      )
      .subscribe({
        next: ({ customers, products, stores }) => {
          this.customers.set(customers.items);
          this.products.set(products.items);
          this.stores.set(stores.filter((store) => store.status === 'ACTIVE'));
          this.commercialProducts.set([]);
          this.customerPage.set({ page: customers.page, pages: customers.pages });
          this.productPage.set({ page: products.page, pages: products.pages });
          if (this.edit()) this.loadEditingDocument();
          else if (this.catalogueProductSelection.length) {
            const selectedIds = this.catalogueProductSelection;
            this.catalogueProductSelection = [];
            if (this.pendingProforma()) {
              this.prefilledFromCatalogue.set(false);
              this.error.set(
                'Un devis est déjà en attente pour cette session. Reprenez-le avant de préparer une nouvelle vente.',
              );
            } else {
              this.prefillCatalogueProducts(selectedIds);
            }
          }
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  private prefillCatalogueProducts(ids: string[]): void {
    this.cataloguePrefillLoading.set(true);
    this.form.disable({ emitEvent: false });
    const storeIds = this.stores().map((store) => store.id);
    this.proformas
      .commercialOptions(ids, storeIds)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          this.cataloguePrefillLoading.set(false);
          this.form.enable({ emitEvent: false });
        }),
      )
      .subscribe({
        next: (options) => {
          const selectedIds = new Set(options.map((option) => option.id));
          this.products.set([
            ...options.map(({ id, name, sku }) => ({ id, name, sku })),
            ...this.products().filter((product) => !selectedIds.has(product.id)),
          ]);
          this.commercialProducts.set(options);
          const lines = options.map((option) => {
            const stocks = option.stocks ?? [];
            const store = stocks.find((stock) => Number(stock.available) > 0) ?? stocks[0];
            return lineForm({
              productId: option.id,
              storeId: store?.storeId ?? '',
              quantity: '1',
              unitPrice: option.salePrice ?? '',
              discount: '0',
              taxRate: option.taxRate ?? '0',
            });
          });
          this.form.controls.lines.clear({ emitEvent: false });
          if (lines.length)
            lines.forEach((line) => this.form.controls.lines.push(line, { emitEvent: false }));
          else this.form.controls.lines.push(lineForm(), { emitEvent: false });
          this.draft.set(this.formSnapshot());

          const warnings: string[] = [];
          if (options.length < ids.length)
            warnings.push('Certains produits ne sont plus actifs ou ne sont pas disponibles.');
          if (options.some((option) => !option.salePrice))
            warnings.push('Un prix de vente manque pour certains produits.');
          if (options.some((option) => !option.stocks?.length))
            warnings.push('Aucun magasin accessible n’est associé à certains produits.');
          else if (options.some((option) => !option.stocks?.some((stock) => Number(stock.available) > 0)))
            warnings.push('Certains produits n’ont pas de stock disponible dans les magasins accessibles.');
          this.error.set(warnings.join(' '));
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  private loadEditingDocument(): void {
    const edit = this.edit();
    if (!edit) return;
    this.loading.set(true);
    if (edit.kind === 'proforma') {
      this.proformas
        .get(edit.id)
        .pipe(
          switchMap((item) => {
            if (item.status !== 'DRAFT') throw new Error('Seul un brouillon de devis peut être modifié.');
            const ids = [...new Set(item.lines.map((line) => line.productId))];
            return forkJoin({
              item: of(item),
              options: this.proformas.options(item),
              customer: this.customersApi.get(item.customerId),
              products: forkJoin(ids.map((productId) => this.productsApi.get(productId))),
            });
          }),
          takeUntilDestroyed(this.destroy),
          finalize(() => this.loading.set(false)),
        )
        .subscribe({
          next: ({ item, options, customer, products }) => {
            const selectedProducts = products.map(({ id, name, sku }) => ({ id, name, sku }));
            this.editingProforma.set(item);
            this.proformaReference.set(item.number);
            this.customers.set(options.customers.items);
            this.products.set(
              keepSelected(
                options.products.items,
                selectedProducts,
                selectedProducts.map((p) => p.id),
              ),
            );
            this.stores.set(options.stores.filter((store) => store.status === 'ACTIVE'));
            this.selectedCustomer.set(customer);
            this.customerMode.set('existing');
            this.customerQuery.set(customer.name);
            this.form.controls.customerId.setValue(customer.id);
            this.form.controls.expiry.setValue(this.toDateTimeLocal(item.expiresAt));
            this.form.controls.lines.clear();
            for (const line of item.lines) {
              this.form.controls.lines.push(
                lineForm({
                  productId: line.productId,
                  storeId: line.storeId,
                  quantity: line.quantity,
                  unitPrice: line.unitPrice,
                  discount: line.discount,
                  taxRate: line.taxRate,
                }),
              );
            }
            this.loadCommercialOptions(selectedProducts.map((product) => product.id));
            this.draft.set(this.formSnapshot());
            this.step.set(1);
          },
          error: (error: unknown) => this.error.set(errorMessage(error)),
        });
      return;
    }
    if (edit.kind === 'invoice') {
      this.invoices
        .get(edit.id)
        .pipe(
          switchMap((invoice) => {
            if (invoice.status !== 'DRAFT')
              throw new Error('Seul un brouillon de facture peut être modifié.');
            return this.ordersApi.detail(invoice.orderId).pipe(switchMap((order) => of({ invoice, order })));
          }),
          takeUntilDestroyed(this.destroy),
          finalize(() => this.loading.set(false)),
        )
        .subscribe({
          next: ({ invoice, order }) => {
            this.editingInvoice.set(invoice);
            this.existingInvoice.set(invoice);
            this.order.set(order);
            this.selectedOrderId.set(order.id);
            this.invoiceEdits.set(
              Object.fromEntries(
                invoice.lines.map((line) => [
                  line.id,
                  {
                    unitPrice: line.unitPrice,
                    discount: line.discount,
                    taxRate: line.taxRate,
                  },
                ]),
              ),
            );
          },
          error: (error: unknown) => this.error.set(errorMessage(error)),
        });
      return;
    }
    if (!edit.orderId) {
      this.loading.set(false);
      this.error.set('La commande associée au bon de livraison est introuvable.');
      return;
    }
    forkJoin({
      note: this.deliveries.get(edit.orderId, edit.id),
      order: this.ordersApi.detail(edit.orderId),
      progress: this.deliveries.progress(edit.orderId),
    })
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: ({ note, order, progress }) => {
          if (note.status !== 'DRAFT') {
            this.error.set('Seul un brouillon de bon de livraison peut être modifié.');
            return;
          }
          this.editingDelivery.set(note);
          this.order.set(order);
          this.selectedOrderId.set(order.id);
          this.deliveryProgress.set(progress);
          this.deliveryValues.set(
            Object.fromEntries(note.lines.map((line) => [this.deliveryKey(line), line.quantity])),
          );
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  private toDateTimeLocal(value: string | null): string {
    if (!value) return '';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  }

  private loadCommercialOptions(productIds: string[]): void {
    const stores = this.stores();
    if (!productIds.length || !stores.length) {
      const retainedIds = new Set(
        this.form.controls.lines
          .getRawValue()
          .map((line) => line.productId)
          .filter(Boolean),
      );
      this.commercialProducts.update((current) => current.filter((item) => retainedIds.has(item.id)));
      return;
    }
    this.proformas
      .commercialOptions(
        productIds,
        stores.map((store) => store.id),
      )
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (options) => {
          const incomingIds = new Set(options.map((option) => option.id));
          const selectedIds = this.form.controls.lines
            .getRawValue()
            .map((line) => line.productId)
            .filter(Boolean);
          const retainedIds = new Set([...selectedIds, ...productIds]);
          this.commercialProducts.update((current) => [
            ...current.filter((item) => retainedIds.has(item.id) && !incomingIds.has(item.id)),
            ...options,
          ]);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  productChanged(index: number, productId: string): void {
    if (this.cataloguePrefillLoading()) return;
    const line = this.form.controls.lines.at(index);
    const productChanged = line.controls.productId.value !== productId;
    line.controls.productId.setValue(productId);
    if (productChanged) {
      line.controls.storeId.setValue('');
      line.controls.unitPrice.setValue('');
      line.controls.taxRate.setValue('');
    }
    if (!productId) {
      line.controls.storeId.setValue('');
      line.controls.unitPrice.setValue('');
      line.controls.taxRate.setValue('');
      this.draft.set(this.formSnapshot());
      return;
    }
    const applyOption = (option: SaleOption): void => {
      if (line.controls.productId.value !== productId) return;
      const stocks = option.stocks ?? [];
      const available = stocks.filter((stock) => Number(stock.available) > 0);
      const selectedStore =
        available.find((stock) => stock.storeId === line.controls.storeId.value) ??
        available[0] ??
        stocks.find((stock) => stock.storeId === line.controls.storeId.value) ??
        stocks[0];
      line.controls.storeId.setValue(selectedStore?.storeId ?? '');
      line.controls.unitPrice.setValue(option.salePrice ?? '');
      line.controls.taxRate.setValue(option.taxRate ?? '0');
      this.draft.set(this.formSnapshot());
      this.error.set(
        selectedStore && Number(selectedStore.available) > 0
          ? ''
          : 'Ce produit est en rupture dans les magasins accessibles.',
      );
    };
    const option = this.commercialProducts().find((item) => item.id === productId);
    if (option) {
      applyOption(option);
      return;
    }
    this.referencesLoading.set(true);
    this.proformas
      .commercialOptions(
        [productId],
        this.stores().map((store) => store.id),
      )
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.referencesLoading.set(false)),
      )
      .subscribe({
        next: (options) => {
          this.commercialProducts.update((current) => [
            ...current.filter((item) => item.id !== productId),
            ...options,
          ]);
          if (line.controls.productId.value !== productId) return;
          const selected = options.find((item) => item.id === productId);
          if (selected) applyOption(selected);
          else this.error.set('Les informations commerciales de cet article sont indisponibles.');
        },
        error: (error: unknown) => {
          if (line.controls.productId.value === productId) this.error.set(errorMessage(error));
        },
      });
  }

  selectKind(value: string): void {
    if (
      this.edit() ||
      this.prefilledFromCatalogue() ||
      !['proforma', 'invoice', 'delivery'].includes(value) ||
      this.busy()
    )
      return;
    this.kind.set(value as DocumentKind);
    this.error.set('');
    this.created.set(null);
    this.step.set(1);
    this.selectOrder('');
    if (value !== 'proforma') this.loadOrders(1);
  }

  customerQueryChange(query: string): void {
    this.customerSearchRequest += 1;
    this.customerLoading.set(false);
    this.customerQuery.set(query);
    this.customerResults.set([]);
    this.customerPage.set({ page: 1, pages: 1 });
    if (this.selectedCustomer()) {
      this.selectedCustomer.set(null);
      this.form.controls.customerId.setValue('');
    }
    if (this.customerSearchTimer) clearTimeout(this.customerSearchTimer);
    if (!query.trim()) {
      this.customerLoading.set(false);
      return;
    }
    this.customerSearchTimer = setTimeout(() => this.searchCustomers(query), 150);
  }

  searchCustomers(query = this.customerQuery(), page = 1): void {
    if (this.busy() || !query.trim()) return;
    const request = ++this.customerSearchRequest;
    this.customerLoading.set(true);
    this.customersApi
      .search(page, query.trim())
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          if (request === this.customerSearchRequest) this.customerLoading.set(false);
        }),
      )
      .subscribe({
        next: (result) => {
          if (request !== this.customerSearchRequest) return;
          this.customerPage.set({ page: result.page, pages: result.pages });
          this.customerResults.set(result.items);
        },
        error: (error: unknown) => {
          if (request === this.customerSearchRequest) this.error.set(errorMessage(error));
        },
      });
  }

  setCustomerMode(mode: 'existing' | 'new'): void {
    if (this.busy()) return;
    this.customerMode.set(mode);
    this.error.set('');
    this.selectedCustomer.set(null);
    this.form.controls.customerId.setValue('');
    if (mode === 'new' && !this.pendingCustomer()) {
      this.manualCustomerForm.reset({
        name: this.customerQuery().trim(),
        taxId: '',
        phone: '',
        email: '',
        address: '',
      });
      this.customerResults.set([]);
    }
  }

  selectCustomer(customer: Customer): void {
    if (this.busy()) return;
    this.customerSearchRequest += 1;
    this.customerLoading.set(false);
    this.customerMode.set('existing');
    this.selectedCustomer.set(customer);
    this.form.controls.customerId.setValue(customer.id);
    this.customerQuery.set(customer.name);
    this.customerResults.set([]);
    if (this.customerSearchTimer) clearTimeout(this.customerSearchTimer);
  }

  searchProducts(query: string, page = 1): void {
    if (this.referencesLoading() || this.cataloguePrefillLoading() || this.busy()) return;
    this.referencesLoading.set(true);
    this.proformas
      .productOptions(page, query.trim())
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.referencesLoading.set(false)),
      )
      .subscribe({
        next: (result) => {
          this.productQuery.set(query.trim());
          this.productPage.set({ page: result.page, pages: result.pages });
          this.products.set(
            keepSelected(
              this.products(),
              result.items,
              this.form.controls.lines.getRawValue().map((line) => line.productId),
            ),
          );
          this.loadCommercialOptions(result.items.map((item) => item.id));
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  searchOrders(query: string, page = 1): void {
    if (this.loading() || this.busy()) return;
    this.orderQuery.set(query.trim());
    this.loadOrders(page);
  }

  private loadOrders(page: number): void {
    this.loading.set(true);
    this.ordersApi
      .list(page, this.orderQuery())
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (result) => {
          this.ordersPage.set(result);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  selectOrder(id: string): void {
    this.selectedOrderId.set(id);
    this.order.set(null);
    this.deliveryProgress.set(null);
    this.existingInvoice.set(null);
    this.checkingInvoice.set(false);
    this.deliveryValues.set({});
    this.pendingDelivery.set(false);
    this.error.set('');
    if (!id) return;
    this.loading.set(true);
    const detail = this.ordersApi.detail(storeId(id));
    const progress = this.kind() === 'delivery' ? this.deliveries.progress(id) : null;
    forkJoin({ detail, ...(progress ? { progress } : {}) })
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (result) => {
          if (this.selectedOrderId() !== id) return;
          this.order.set(result.detail);
          if ('progress' in result && result.progress) {
            this.deliveryProgress.set(result.progress);
            this.restorePendingDelivery(result.detail.id, result.progress);
          }
          if (this.kind() === 'invoice') this.checkExistingInvoice(result.detail);
        },
        error: (error: unknown) => {
          if (this.selectedOrderId() === id) this.error.set(errorMessage(error));
        },
      });
  }

  private checkExistingInvoice(order: OrderDetail): void {
    this.checkingInvoice.set(true);
    this.invoices
      .linked(order)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          if (this.selectedOrderId() === order.id) this.checkingInvoice.set(false);
        }),
      )
      .subscribe({
        next: (invoice) => {
          if (this.selectedOrderId() === order.id) this.existingInvoice.set(invoice);
        },
        error: (error: unknown) => {
          if (this.selectedOrderId() === order.id) this.error.set(errorMessage(error));
        },
      });
  }

  private restorePendingDelivery(orderId: string, progress: DeliveryProgress): void {
    const actor = this.session.user()?.id;
    if (!actor) return;
    try {
      const raw = sessionStorage.getItem(deliveryStorageKey(actor, orderId));
      if (!raw) return;
      const pending = parseDeliveryInput(JSON.parse(raw));
      this.pendingDelivery.set(true);
      this.deliveryValues.set(
        Object.fromEntries(pending.lines.map((line) => [this.deliveryKey(line), line.quantity])),
      );
      if (
        pending.lines.some(
          (item) => !progress.lines.some((line) => this.deliveryKey(line) === this.deliveryKey(item)),
        )
      )
        this.error.set('Un bon est en attente. Sa demande d’origine sera reprise avec la même référence.');
    } catch {
      this.error.set('Le bon en attente ne peut pas être relu. Actualisez la commande avant de continuer.');
    }
  }

  addLine(): void {
    if (this.cataloguePrefillLoading() || this.form.controls.lines.length >= 100) return;
    this.form.controls.lines.push(lineForm());
    this.draft.set(this.formSnapshot());
  }

  availableStoresFor(
    productId: string,
  ): readonly { readonly storeId: string; readonly storeName: string; readonly available: string }[] {
    const option = this.commercialProducts().find((item) => item.id === productId);
    if (!option) return [];
    return option.stocks ?? [];
  }

  productAvailability(productId: string): string[] {
    const option = this.commercialProducts().find((item) => item.id === productId);
    if (!option) return [];
    return (option.stocks ?? []).map((stock) =>
      `${stock.storeName} : ${stock.available} ${option.unit ?? ''}`.trim(),
    );
  }

  removeLine(index: number): void {
    if (this.cataloguePrefillLoading() || this.form.controls.lines.length <= 1) return;
    this.form.controls.lines.removeAt(index);
    const ids = this.form.controls.lines
      .getRawValue()
      .map((line) => line.productId)
      .filter(Boolean);
    this.commercialProducts.update((options) => options.filter((option) => ids.includes(option.id)));
    this.draft.set(this.formSnapshot());
  }

  setDeliveryQuantity(key: string, value: string): void {
    if (this.pendingDelivery()) return;
    this.deliveryValues.update((items) => ({ ...items, [key]: value }));
  }

  deliveryKey(line: { storeId: string; productId: string }): string {
    return line.storeId + ':' + line.productId;
  }
  orderChoices() {
    return (this.ordersPage()?.items ?? []).filter((item) =>
      this.kind() === 'invoice'
        ? ['CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED'].includes(item.rawStatus)
        : ['CONFIRMED', 'PARTIALLY_DELIVERED'].includes(item.rawStatus),
    );
  }

  canCreateDelivery(): boolean {
    const status = this.deliveryProgress()?.status;
    return status === 'CONFIRMED' || status === 'PARTIALLY_DELIVERED';
  }

  productsReady(): boolean {
    if (
      this.referencesLoading() ||
      this.cataloguePrefillLoading() ||
      this.form.disabled ||
      this.form.controls.lines.invalid
    )
      return false;
    try {
      proformaInput('00000000-0000-4000-8000-000000000000', this.form.controls.lines.getRawValue());
      return true;
    } catch {
      return false;
    }
  }

  continueToCustomer(): void {
    if (this.cataloguePrefillLoading()) return;
    this.error.set('');
    this.form.controls.lines.markAllAsTouched();
    if (!this.productsReady()) {
      this.error.set('Complétez les produits, magasins, quantités, prix et taxes avant de continuer.');
      return;
    }
    this.step.set(2);
  }

  backToProducts(): void {
    if (!this.busy()) this.step.set(1);
  }

  canCreateProforma(): boolean {
    if (
      this.busy() ||
      this.referencesLoading() ||
      this.cataloguePrefillLoading() ||
      this.customerLoading() ||
      !this.productsReady()
    )
      return false;
    if (this.customerMode() === 'existing') return !!this.selectedCustomer();
    return this.manualCustomerForm.valid;
  }

  submit(): void {
    if (this.busy() || this.loading() || this.cataloguePrefillLoading() || !this.session.can('sales.manage'))
      return;
    this.error.set('');
    if (this.edit()) {
      if (this.kind() === 'proforma') this.updateProforma();
      else if (this.kind() === 'invoice') this.updateInvoice();
      else this.updateDelivery();
      return;
    }
    if (this.kind() === 'proforma') this.createProforma();
    else if (this.kind() === 'invoice') this.createInvoice();
    else this.createDelivery();
  }

  private updateProforma(): void {
    const edit = this.edit();
    const item = this.editingProforma();
    const customer = this.selectedCustomer();
    if (!edit || edit.kind !== 'proforma' || !item || item.status !== 'DRAFT' || !customer) {
      this.error.set('Le brouillon du devis ou son client ne peut pas être modifié.');
      return;
    }
    try {
      this.form.controls.lines.markAllAsTouched();
      if (!this.productsReady()) throw new Error('Vérifiez les produits et leurs montants.');
      const value = this.form.getRawValue();
      const expiry = expiryInput(value.expiry);
      const input = {
        ...proformaInput(customer.id, value.lines),
        number: item.number,
        ...(expiry ? { expiresAt: expiry } : {}),
      };
      this.busy.set(true);
      this.proformas
        .update(edit.id, input)
        .pipe(
          takeUntilDestroyed(this.destroy),
          finalize(() => this.busy.set(false)),
        )
        .subscribe({
          next: (updated) => {
            this.savedAction.set('updated');
            this.created.set({ kind: 'proforma', number: updated.number, id: updated.id });
          },
          error: (error: unknown) => this.error.set(errorMessage(error)),
        });
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Vérifiez les informations du devis.');
    }
  }

  private updateInvoice(): void {
    const edit = this.edit();
    const invoice = this.editingInvoice();
    if (!edit || edit.kind !== 'invoice' || !invoice || invoice.status !== 'DRAFT') {
      this.error.set('Le brouillon de facture ne peut plus être modifié.');
      return;
    }
    try {
      const input = invoiceUpdateInput(invoice, this.invoiceEdits());
      this.busy.set(true);
      this.invoices
        .update(edit.id, input)
        .pipe(
          takeUntilDestroyed(this.destroy),
          finalize(() => this.busy.set(false)),
        )
        .subscribe({
          next: (updated) => {
            this.savedAction.set('updated');
            this.created.set({ kind: 'invoice', number: updated.number, id: updated.id });
          },
          error: (error: unknown) => this.error.set(errorMessage(error)),
        });
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Vérifiez les montants de la facture.');
    }
  }

  private updateDelivery(): void {
    const edit = this.edit();
    const note = this.editingDelivery();
    const progress = this.deliveryProgress();
    if (!edit || edit.kind !== 'delivery' || !edit.orderId || !note || note.status !== 'DRAFT' || !progress) {
      this.error.set('Le brouillon du bon de livraison ne peut plus être modifié.');
      return;
    }
    try {
      const input = deliveryUpdateInput(progress, this.deliveryValues(), note);
      this.busy.set(true);
      this.deliveries
        .update(edit.orderId, edit.id, input)
        .pipe(
          takeUntilDestroyed(this.destroy),
          finalize(() => this.busy.set(false)),
        )
        .subscribe({
          next: (updated) => {
            this.savedAction.set('updated');
            this.created.set({ kind: 'delivery', number: updated.number, id: updated.id });
          },
          error: (error: unknown) => this.error.set(errorMessage(error)),
        });
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Vérifiez les quantités saisies.');
    }
  }

  setInvoiceLine(id: string, field: 'unitPrice' | 'discount' | 'taxRate', value: string): void {
    if (this.busy()) return;
    this.invoiceEdits.update((edits) => ({
      ...edits,
      [id]: { ...(edits[id] ?? { unitPrice: '', discount: '', taxRate: '' }), [field]: value },
    }));
  }

  invoiceLineValue(line: Invoice['lines'][number], field: 'unitPrice' | 'discount' | 'taxRate'): string {
    return this.invoiceEdits()[line.id]?.[field] ?? line[field];
  }

  invoiceProductName(productId: string): string {
    return this.order()?.lines.find((line) => line.productId === productId)?.product ?? productId;
  }

  private createProforma(): void {
    const stored = this.pendingProforma();
    if (stored) {
      this.sendProforma(stored);
      return;
    }
    if (this.step() !== 2 || !this.productsReady()) {
      this.error.set('Complétez d’abord les produits et leurs détails.');
      return;
    }
    try {
      if (this.customerMode() === 'existing') {
        const customer = this.selectedCustomer();
        if (!customer)
          throw new Error('Choisissez un client dans les résultats ou saisissez ses coordonnées.');
        this.createProformaForCustomer(customer.id);
        return;
      }
      this.manualCustomerForm.markAllAsTouched();
      if (this.manualCustomerForm.invalid) throw new Error('Vérifiez les coordonnées du nouveau client.');
      this.createCustomerForProforma();
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Vérifiez les informations saisies.');
    }
  }

  private createCustomerForProforma(): void {
    const actor = this.session.user()?.id;
    if (!actor) {
      this.error.set('Session utilisateur indisponible.');
      return;
    }
    const key = this.customerOperationStorageKey || 'dsolar.proforma.pending-customer.v1:' + storeId(actor);
    let pending = this.pendingCustomer();
    try {
      if (!pending) {
        pending = {
          input: customerInput(this.manualCustomerForm.getRawValue()),
          operationKey: crypto.randomUUID(),
        };
        sessionStorage.setItem(key, JSON.stringify(pending));
        this.pendingCustomer.set(pending);
      }
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Coordonnées client invalides.');
      return;
    }
    this.customerOperationStorageKey = key;
    this.busy.set(true);
    this.customersApi
      .create(pending.input, pending.operationKey)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (customer) => {
          this.busy.set(false);
          sessionStorage.removeItem(key);
          this.pendingCustomer.set(null);
          this.selectCustomer(customer);
          this.createProformaForCustomer(customer.id);
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.error.set(errorMessage(error) + ' Réessayez avec les mêmes coordonnées.');
        },
      });
  }

  private createProformaForCustomer(customerId: string): void {
    const actor = this.session.user()?.id;
    if (!actor) {
      this.error.set('Session utilisateur indisponible.');
      return;
    }
    try {
      const value = this.form.getRawValue();
      const input = proformaInput(customerId, value.lines);
      const expiresAt = expiryInput(value.expiry);
      const pending: PendingProforma = {
        ...input,
        number: this.proformaReference(),
        ...(expiresAt ? { expiresAt } : {}),
      };
      sessionStorage.setItem(proformaStorageKey(actor), JSON.stringify(pending));
      this.pendingProforma.set(pending);
      this.sendProforma(parsePendingProforma(pending));
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Vérifiez les informations saisies.');
    }
  }

  private sendProforma(pending: PendingProforma): void {
    const actor = this.session.user()?.id;
    if (!actor) {
      this.error.set('Session utilisateur indisponible.');
      return;
    }
    this.busy.set(true);
    this.proformas
      .create(pending)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (item: Proforma) => {
          sessionStorage.removeItem(proformaStorageKey(actor));
          this.pendingProforma.set(null);
          this.created.set({ kind: 'proforma', number: item.number, id: item.id });
        },
        error: (error: unknown) =>
          this.error.set(errorMessage(error) + ' Vous pouvez réessayer sans perdre la référence.'),
      });
  }

  private createInvoice(): void {
    const order = this.order();
    if (!order || !canInvoice(order) || this.existingInvoice()) {
      this.error.set(
        this.existingInvoice()
          ? 'Cette commande possède déjà une facture.'
          : 'Sélectionnez une commande admissible.',
      );
      return;
    }
    this.busy.set(true);
    this.invoices
      .create(order)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (invoice) => this.created.set({ kind: 'invoice', number: invoice.number, id: invoice.id }),
        error: (error: unknown) =>
          this.error.set(errorMessage(error) + ' Vérifiez les factures de la commande avant de réessayer.'),
      });
  }

  private createDelivery(): void {
    const order = this.order();
    const progress = this.deliveryProgress();
    if (!order || !progress || !['CONFIRMED', 'PARTIALLY_DELIVERED'].includes(progress.status)) {
      this.error.set('Sélectionnez une commande confirmée avec un reliquat à livrer.');
      return;
    }
    try {
      const actor = this.session.user()?.id;
      if (!actor) throw new Error('Session utilisateur indisponible.');
      const storageKey = deliveryStorageKey(actor, order.id);
      const saved = sessionStorage.getItem(storageKey);
      const pending: DeliveryInput = saved
        ? parseDeliveryInput(JSON.parse(saved))
        : deliveryInput(progress, this.deliveryValues(), crypto.randomUUID());
      if (!saved) sessionStorage.setItem(storageKey, JSON.stringify(pending));
      this.pendingDelivery.set(true);
      this.busy.set(true);
      this.deliveries
        .create(order.id, pending)
        .pipe(
          takeUntilDestroyed(this.destroy),
          finalize(() => this.busy.set(false)),
        )
        .subscribe({
          next: (note) => {
            sessionStorage.removeItem(storageKey);
            this.pendingDelivery.set(false);
            this.created.set({ kind: 'delivery', number: note.number, id: note.id });
          },
          error: (error: unknown) =>
            this.error.set(errorMessage(error) + ' Reprenez la même création avant d’en lancer une autre.'),
        });
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Vérifiez les quantités saisies.');
    }
  }

  previewMoney(value: number | string): string {
    return formatMoney(typeof value === 'number' ? value.toFixed(2) : value);
  }
  statusLabel(status: string): string {
    return (
      (
        {
          DRAFT: 'Brouillon',
          CONFIRMED: 'Confirmée',
          PARTIALLY_DELIVERED: 'Partiellement livrée',
          DELIVERED: 'Livrée',
          CANCELLED: 'Annulée',
        } as Record<string, string>
      )[status] ?? status
    );
  }
}
