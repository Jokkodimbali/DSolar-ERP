import { DOCUMENT } from '@angular/common';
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
import {
  catchError,
  filter,
  finalize,
  forkJoin,
  map,
  of,
  shareReplay,
  switchMap,
  type Observable,
  type Subscription,
} from 'rxjs';
import { AutoFilterSubmitDirective } from '../../../shared/ui/auto-filter-submit.directive';
import { isRecord } from '../../../core/api/api-contract';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { PaginationComponent } from '../../../shared/ui/pagination.component';
import { NumericInputDirective } from '../../../shared/ui/numeric-input.directive';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import { ApplicationPreferencesService } from '../../settings/application/application-preferences.service';
import { CompanySettingsApi } from '../../settings/infrastructure/company-settings.api';
import {
  customerInput,
  parseCustomer,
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
import {
  parseSalesDocumentDraft,
  salesDocumentActiveKindKey,
  salesDocumentDraftKey,
  type SalesDocumentDraft,
  type SalesDocumentKind,
} from '../domain/sales-document-draft.contract';
import { type OrderDetail, type parseOrderPage } from '../domain/order-view.contract';
import type { DeliveryProgress } from '../domain/delivery.contract';
import type { Invoice } from '../domain/invoice.contract';
import { parseProforma, type Proforma } from '../domain/proforma-view.contract';
import type { SalesDocument } from '../domain/sales-document.contract';
import { DeliveriesApi } from '../infrastructure/deliveries.api';
import { InvoicesApi } from '../infrastructure/invoices.api';
import { OrderViewApi } from '../infrastructure/order-view.api';
import { ProformaApi } from '../infrastructure/proforma.api';
import { CustomersApi } from '../infrastructure/customers.api';
import { ProductsApi } from '../../products/infrastructure/products.api';
import { SalesWhatsAppShareButtonComponent } from './sales-whatsapp-share-button.component';

type DocumentKind = SalesDocumentKind;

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

function formatTaxRate(value: string): string {
  const [whole = '0', fraction = ''] = value.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed ? `${whole},${trimmed}` : whole;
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
    quantity: new FormControl(line?.quantity ?? '1', {
      nonNullable: true,
      validators: [
        Validators.required,
        (control) => {
          if (typeof control.value !== 'string') return { positiveQuantity: true };
          const quantity = scaled(control.value, 3, 15);
          return quantity !== null && quantity > 0n ? null : { positiveQuantity: true };
        },
      ],
    }),
    unitPrice: field(line?.unitPrice),
    discount: field(line?.discount ?? '0'),
    taxRate: field(line?.taxRate),
  });
}

@Component({
  selector: 'app-sales-document-builder',
  host: { class: 'sales-page sales-page--builder' },
  imports: [
    AutoFilterSubmitDirective,
    ApplicationDatePipe,
    ReactiveFormsModule,
    RouterLink,
    FeedbackComponent,
    PaginationComponent,
    NumericInputDirective,
    UiIconComponent,
    SalesWhatsAppShareButtonComponent,
  ],
  templateUrl: './sales-document-builder.page.html',
  styleUrl: './sales-document-builder.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SalesDocumentBuilderPage {
  private readonly documentRef = inject(DOCUMENT);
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
  readonly productQuery = signal('');
  private productSearchTimer: ReturnType<typeof setTimeout> | null = null;
  private productSearchSubscription?: Subscription;
  readonly visibleProducts = computed(() => {
    const normalize = (value: string) =>
      value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    const query = normalize(this.productQuery().trim());
    return this.products().filter(
      (product) => !query || normalize(`${product.name} ${product.sku}`).includes(query),
    );
  });
  readonly commercialProducts = signal<SaleOption[]>([]);
  readonly stores = signal<Store[]>([]);
  readonly company = this.preferences.companyBrand;
  companyContactLine(): string {
    const company = this.company();
    return [company.phone, ...(company.additionalPhones ?? []), company.email]
      .filter((value) => Boolean(value))
      .join(' · ');
  }
  readonly companyLogo = signal('');
  readonly companyStamp = signal('');
  readonly companySignature = signal('');
  readonly companyBrandLoading = signal(false);
  readonly companyBrandError = signal(false);
  readonly ordersPage = signal<ReturnType<typeof parseOrderPage> | null>(null);
  readonly order = signal<OrderDetail | null>(null);
  readonly deliveryProgress = signal<DeliveryProgress | null>(null);
  readonly existingInvoice = signal<Invoice | null>(null);
  readonly checkingInvoice = signal(false);
  readonly loading = signal(false);
  readonly referencesLoading = signal(false);
  readonly productPricingLoading = signal(0);
  readonly cataloguePrefillLoading = signal(false);
  readonly prefilledFromCatalogue = signal(false);
  readonly busy = signal(false);
  readonly previewPdfBusy = signal(false);
  readonly draftStatus = signal('');
  readonly draftRestored = signal(false);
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
  readonly orderQuery = signal('');
  readonly customerPage = signal({ page: 1, pages: 1 });
  readonly productPage = signal({ page: 1, pages: 1 });
  readonly selectedOrderId = signal('');
  readonly deliveryValues = signal<Record<string, string>>({});
  readonly pendingDelivery = signal(false);
  readonly proformaReference = signal(newProformaReference());
  readonly previewReference = computed(() => {
    if (this.kind() === 'proforma') return this.proformaReference();
    if (this.kind() === 'invoice') return this.editingInvoice()?.number ?? 'Numéro après création';
    return this.editingDelivery()?.number ?? 'Numéro après création';
  });
  readonly draft = signal({ customerId: '', lines: [] as LineDraft[] });
  readonly today = new Date();
  private readonly companyAssetPreviews = {
    logo: this.companyLogo,
    stamp: this.companyStamp,
    signature: this.companySignature,
  };
  private readonly companyAssetObjectUrls: Record<'logo' | 'stamp' | 'signature', string> = {
    logo: '',
    stamp: '',
    signature: '',
  };
  private readonly companyAssetPaths: Record<'logo' | 'stamp' | 'signature', string> = {
    logo: '',
    stamp: '',
    signature: '',
  };
  private companyBrandLoaded = false;
  private companyBrandRequest = false;
  private customerSearchTimer: ReturnType<typeof setTimeout> | null = null;
  private customerSearchRequest = 0;
  private catalogueProductSelection: string[] = [];
  private customerOperationStorageKey = '';
  private readonly commercialOptionsInFlight = new Map<string, Observable<SaleOption | null>>();
  private restoredDraft: SalesDocumentDraft | null = null;
  private restoreOrderAfterOptions = false;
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
    lines: new FormArray<ReturnType<typeof lineForm>>([]),
  });

  readonly proformaPreview = computed(() => {
    const snapshot = this.draft();
    let totalHt = 0n;
    let totalTax = 0n;
    let totalTtc = 0n;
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
      totalHt += htCents;
      totalTax += taxCents;
      totalTtc += htCents + taxCents;
      const product = this.products().find((item) => item.id === line.productId);
      const option = this.commercialProducts().find((item) => item.id === line.productId);
      return {
        name: product?.name || option?.name || 'Article à sélectionner',
        quantity: line.quantity,
        unitPrice: unitPrice !== null ? amount(unitPrice) : null,
        taxRate: taxRate !== null ? formatTaxRate(line.taxRate) : null,
        ht: amount(htCents),
        tax: amount(taxCents),
        total: amount(htCents + taxCents),
        priced: quantity !== null && quantity > 0n && unitPrice !== null && taxRate !== null,
      };
    });
    return {
      lines,
      ht: amount(totalHt),
      tax: amount(totalTax),
      total: amount(totalTtc),
      pricingReady: lines.every((line) => line.priced),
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
    if (kind === 'proforma' && id && this.edit()?.id === id) this.hydrateCachedProforma(navigationState, id);
    this.destroy.onDestroy(() => {
      if (this.productSearchTimer) clearTimeout(this.productSearchTimer);
      this.productSearchSubscription?.unsubscribe();
      Object.values(this.companyAssetObjectUrls).forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
      if (this.customerSearchTimer) clearTimeout(this.customerSearchTimer);
    });
    effect((onCleanup) => {
      const subscriptions = [
        this.syncCompanyAsset('logo', this.company().logoUrl),
        this.syncCompanyAsset('stamp', this.company().stampUrl),
        this.syncCompanyAsset('signature', this.company().signatureUrl),
      ];
      onCleanup(() => subscriptions.forEach((subscription) => subscription?.unsubscribe()));
    });
    this.loadCompanyBrand();
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        filter((event) => /^\/ventes\/nouvelle(?:\/|$)/.test(event.urlAfterRedirects.split('?')[0] ?? '')),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe(() => this.loadCompanyBrand());
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => {
      this.draft.set(this.formSnapshot());
      this.persistSalesDocumentDraft();
    });
    this.manualCustomerForm.valueChanges.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => {
      this.draft.update((draft) => ({ ...draft }));
      this.persistSalesDocumentDraft();
    });
    if (!this.edit()) this.restoreActiveDocumentDraft();
    this.loadReferences();
    if (!this.edit() && this.kind() === 'proforma') this.restorePendingCustomer();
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

  private syncCompanyAsset(asset: 'logo' | 'stamp' | 'signature', path: string) {
    if (path === this.companyAssetPaths[asset]) return null;
    this.companyAssetPaths[asset] = path;
    const oldUrl = this.companyAssetObjectUrls[asset];
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    this.companyAssetObjectUrls[asset] = '';
    this.companyAssetPreviews[asset].set('');
    if (!path) return null;
    return this.companyApi
      .image(path)
      .pipe(catchError(() => of(null)))
      .subscribe((blob) => {
        if (this.companyAssetPaths[asset] !== path) return;
        if (!blob || !['image/png', 'image/jpeg'].includes(blob.type)) return;
        const url = URL.createObjectURL(blob);
        this.companyAssetObjectUrls[asset] = url;
        this.companyAssetPreviews[asset].set(url);
      });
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
    if (this.companyBrandLoaded || this.companyBrandRequest) return;
    this.companyBrandRequest = true;
    this.companyBrandLoading.set(true);
    this.companyBrandError.set(false);
    this.companyApi
      .documentBrand()
      .pipe(
        takeUntilDestroyed(this.destroy),
        catchError(() => {
          this.companyBrandError.set(true);
          return of(null);
        }),
        finalize(() => {
          this.companyBrandRequest = false;
          this.companyBrandLoading.set(false);
        }),
      )
      .subscribe((brand) => {
        if (!brand) return;
        this.preferences.updateBrand(brand);
        this.companyBrandLoaded = true;
      });
  }

  private formSnapshot() {
    const value = this.form.getRawValue();
    return { customerId: value.customerId, lines: value.lines };
  }

  private restoreActiveDocumentDraft(): void {
    const actor = this.session.user()?.id;
    if (!actor) return;
    try {
      if (!this.prefilledFromCatalogue()) {
        const activeKind = sessionStorage.getItem(salesDocumentActiveKindKey(actor));
        if (activeKind && this.isDocumentKind(activeKind)) this.kind.set(activeKind);
      }
      if (this.prefilledFromCatalogue()) return;
      const restored = this.restoreDocumentDraft(this.kind());
      if (this.kind() !== 'proforma') {
        this.restoreOrderAfterOptions = !!restored?.selectedOrderId;
        this.orderQuery.set(restored?.orderQuery ?? '');
        this.loadOrders(restored?.orderPage ?? 1);
      }
    } catch {
      this.draftStatus.set('Le brouillon local est illisible. Une nouvelle saisie sera sauvegardée.');
      try {
        sessionStorage.removeItem(salesDocumentDraftKey(actor, this.kind()));
      } catch {
        // La page reste utilisable si le stockage du navigateur est indisponible.
      }
    }
  }

  private restoreDocumentDraft(kind: DocumentKind): SalesDocumentDraft | null {
    const actor = this.session.user()?.id;
    if (!actor) return null;
    const raw = sessionStorage.getItem(salesDocumentDraftKey(actor, kind));
    this.restoredDraft = null;
    this.draftRestored.set(false);
    this.resetDocumentDraftControls();
    if (!raw) return null;
    const restored = parseSalesDocumentDraft(JSON.parse(raw));
    if (restored.kind !== kind) throw new Error('Type de brouillon incohérent.');

    this.restoredDraft = restored;
    this.form.controls.customerId.setValue(restored.customerId, { emitEvent: false });
    this.form.controls.expiry.setValue(restored.expiry, { emitEvent: false });
    this.form.controls.lines.clear({ emitEvent: false });
    restored.lines.forEach((line) => this.form.controls.lines.push(lineForm(line), { emitEvent: false }));
    this.form.markAsPristine();
    this.form.markAsUntouched();
    this.manualCustomerForm.reset(restored.manualCustomer, { emitEvent: false });
    this.customerMode.set(restored.customerMode);
    this.customerQuery.set(restored.customerQuery);
    this.selectedCustomer.set(null);
    this.step.set(restored.step);
    this.selectedOrderId.set(restored.selectedOrderId);
    this.orderQuery.set(restored.orderQuery);
    this.deliveryValues.set({ ...restored.deliveryValues });
    this.draft.set(this.formSnapshot());
    this.draftRestored.set(true);
    this.draftStatus.set('Brouillon restauré après rechargement.');

    if (restored.customerId && restored.customerMode === 'existing') {
      this.customersApi
        .get(restored.customerId)
        .pipe(
          takeUntilDestroyed(this.destroy),
          catchError(() => of(null)),
        )
        .subscribe((customer) => {
          if (!customer || this.kind() !== kind || this.form.controls.customerId.value !== customer.id)
            return;
          this.selectedCustomer.set(customer);
          this.customerQuery.set(customer.name);
        });
    }
    return restored;
  }

  private resetDocumentDraftControls(): void {
    this.form.controls.customerId.setValue('', { emitEvent: false });
    this.form.controls.expiry.setValue('', { emitEvent: false });
    this.form.controls.lines.clear({ emitEvent: false });
    this.form.markAsPristine();
    this.form.markAsUntouched();
    this.manualCustomerForm.reset(
      { name: '', taxId: '', phone: '', email: '', address: '' },
      { emitEvent: false },
    );
    this.customerMode.set('existing');
    this.customerQuery.set('');
    this.selectedCustomer.set(null);
    this.step.set(1);
    this.selectedOrderId.set('');
    this.orderQuery.set('');
    this.deliveryValues.set({});
    this.pendingDelivery.set(false);
    this.draft.set(this.formSnapshot());
  }

  private persistSalesDocumentDraft(): void {
    if (this.edit()) return;
    const actor = this.session.user()?.id;
    if (!actor) return;
    try {
      const kind = this.kind();
      const snapshot: SalesDocumentDraft & { version: 1 } = {
        version: 1,
        kind,
        savedAt: Date.now(),
        step: this.step(),
        customerId: this.form.controls.customerId.value,
        customerMode: this.customerMode(),
        customerQuery: this.customerQuery(),
        manualCustomer: this.manualCustomerForm.getRawValue(),
        lines: this.form.controls.lines.getRawValue(),
        expiry: this.form.controls.expiry.value,
        selectedOrderId: this.selectedOrderId(),
        orderQuery: this.orderQuery(),
        orderPage: this.ordersPage()?.page ?? 1,
        deliveryValues: this.deliveryValues(),
      };
      sessionStorage.setItem(salesDocumentDraftKey(actor, kind), JSON.stringify(snapshot));
      sessionStorage.setItem(salesDocumentActiveKindKey(actor), kind);
      this.draftStatus.set('Brouillon sauvegardé automatiquement dans cet onglet.');
    } catch {
      this.draftStatus.set('La sauvegarde locale est indisponible dans ce navigateur.');
    }
  }

  private clearSalesDocumentDraft(kind: DocumentKind): void {
    const actor = this.session.user()?.id;
    if (!actor) return;
    try {
      sessionStorage.removeItem(salesDocumentDraftKey(actor, kind));
      if (sessionStorage.getItem(salesDocumentActiveKindKey(actor)) === kind)
        sessionStorage.removeItem(salesDocumentActiveKindKey(actor));
      this.restoredDraft = null;
      this.draftRestored.set(false);
      this.draftStatus.set('');
    } catch {
      this.draftStatus.set(
        'Le document est enregistré. Le brouillon local sera remplacé à la prochaine saisie.',
      );
    }
  }

  private isDocumentKind(value: string): value is DocumentKind {
    return value === 'proforma' || value === 'invoice' || value === 'delivery';
  }

  private loadReferences(): void {
    if (this.edit()?.kind === 'proforma') {
      this.loadEditingDocument();
      return;
    }
    if (this.kind() !== 'proforma' && this.edit()?.kind !== 'proforma') {
      if (this.edit()) this.loadEditingDocument();
      return;
    }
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
      .options()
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
          if (!this.edit() && this.kind() === 'proforma' && !this.catalogueProductSelection.length) {
            const selectedIds = this.form.controls.lines
              .getRawValue()
              .map((line) => line.productId)
              .filter(Boolean);
            this.loadCommercialOptions([...products.items.map((product) => product.id), ...selectedIds]);
          }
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
              taxRate: option.taxRate ?? '',
            });
          });
          this.form.controls.lines.clear({ emitEvent: false });
          if (lines.length)
            lines.forEach((line) => this.form.controls.lines.push(line, { emitEvent: false }));
          this.refreshDraft();

          const warnings: string[] = [];
          if (options.length < ids.length)
            warnings.push('Certains produits ne sont plus actifs ou ne sont pas disponibles.');
          if (options.some((option) => !option.salePrice))
            warnings.push('Un prix de vente manque pour certains produits.');
          if (options.some((option) => option.taxRate === null || option.taxRate === undefined))
            warnings.push('Définissez un régime fiscal valide sur chaque produit avant de créer le devis.');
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
      this.loadEditingCatalog();
      this.proformas
        .get(edit.id)
        .pipe(
          switchMap((item) => {
            if (item.status !== 'DRAFT') {
              this.editingProforma.set(null);
              throw new Error('Seul un brouillon de devis peut être modifié.');
            }
            return this.proformas.editingDocumentOptions(item).pipe(map((options) => ({ item, options })));
          }),
          takeUntilDestroyed(this.destroy),
          finalize(() => this.loading.set(false)),
        )
        .subscribe({
          next: ({ item, options }) => {
            if (this.edit()?.id !== edit.id) return;
            const selectedProducts = options.selectedProducts.map(({ id, name, sku }) => ({ id, name, sku }));
            this.commercialProducts.set(
              options.selectedProducts.filter((product) => product.stocks !== undefined),
            );
            this.products.set(
              keepSelected(
                this.products(),
                selectedProducts,
                selectedProducts.map((p) => p.id),
              ),
            );
            if (!this.form.dirty) this.hydrateProforma(item, options.customer);
            else this.selectedCustomer.set(options.customer);
            const missingCommercialIds = options.selectedProducts
              .filter((product) => product.stocks === undefined)
              .map((product) => product.id);
            if (missingCommercialIds.length)
              this.loadCommercialOptions(missingCommercialIds, false, [
                ...new Set(item.lines.map((line) => line.storeId)),
              ]);
          },
          error: (error: unknown) => {
            if (!this.editingProforma()) this.error.set(errorMessage(error));
            else this.error.set('Le devis est affiché. La vérification des dernières données a échoué.');
          },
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
            return forkJoin({
              invoice: of(invoice),
              order: this.ordersApi.detail(invoice.orderId),
              customer: this.customersApi.get(invoice.customerId).pipe(catchError(() => of(null))),
            });
          }),
          takeUntilDestroyed(this.destroy),
          finalize(() => this.loading.set(false)),
        )
        .subscribe({
          next: ({ invoice, order, customer }) => {
            this.editingInvoice.set(invoice);
            this.existingInvoice.set(invoice);
            this.order.set(order);
            this.selectedCustomer.set(customer);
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

  private hydrateCachedProforma(state: unknown, id: string): void {
    if (!isRecord(state)) return;
    try {
      const item = parseProforma(state['proforma']);
      if (item.id !== id || item.status !== 'DRAFT') return;
      let customer: Customer | null = null;
      if (state['customer']) {
        try {
          const candidate = parseCustomer(state['customer']);
          if (candidate.id === item.customerId) customer = candidate;
        } catch {
          // A cached customer is only a display hint; the server refresh remains authoritative.
        }
      }
      const names = isRecord(state['productNames']) ? state['productNames'] : {};
      const selectedProducts = [...new Set(item.lines.map((line) => line.productId))].map((productId) => {
        const label = names[productId];
        if (typeof label !== 'string' || !label.trim())
          return { id: productId, name: 'Chargement du produit…' };
        const separator = label.lastIndexOf(' · ');
        return separator < 0
          ? { id: productId, name: label }
          : { id: productId, name: label.slice(0, separator), sku: label.slice(separator + 3) };
      });
      this.products.set(
        keepSelected(
          this.products(),
          selectedProducts,
          selectedProducts.map(({ id }) => id),
        ),
      );
      this.hydrateProforma(item, customer, state['customerName']);
    } catch {
      // Direct links and reloads without valid router state use the normal server load.
    }
  }

  private hydrateProforma(item: Proforma, customer: Customer | null, customerName?: unknown): void {
    const fallbackName =
      (typeof customerName === 'string' && customerName.trim()) || item.customerName || 'Client';
    const selectedCustomer =
      customer?.id === item.customerId
        ? customer
        : {
            id: item.customerId,
            name: fallbackName,
            taxId: null,
            phone: null,
            email: null,
            address: null,
            createdAt: item.createdAt,
          };
    this.editingProforma.set(item);
    this.proformaReference.set(item.number);
    this.selectedCustomer.set(selectedCustomer);
    this.customerMode.set('existing');
    this.customerQuery.set(selectedCustomer.name);
    this.form.controls.customerId.setValue(item.customerId, { emitEvent: false });
    this.form.controls.expiry.setValue(this.toDateTimeLocal(item.expiresAt), { emitEvent: false });
    this.form.controls.lines.clear({ emitEvent: false });
    for (const line of item.lines)
      this.form.controls.lines.push(
        lineForm({
          productId: line.productId,
          storeId: line.storeId,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          discount: line.discount,
          taxRate: line.taxRate,
        }),
        { emitEvent: false },
      );
    this.form.markAsPristine();
    this.form.markAsUntouched();
    this.draft.set(this.formSnapshot());
    this.step.set(1);
  }

  private loadEditingCatalog(): void {
    this.referencesLoading.set(true);
    this.proformas
      .editingCatalogOptions()
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.referencesLoading.set(false)),
      )
      .subscribe({
        next: ({ products, stores }) => {
          const selectedIds = this.form.controls.lines
            .getRawValue()
            .map((line) => line.productId)
            .filter(Boolean);
          const selectedProducts = this.products().filter((product) => selectedIds.includes(product.id));
          this.productPage.set({ page: products.page, pages: products.pages });
          this.products.set(keepSelected(products.items, selectedProducts, selectedIds));
          this.stores.set(stores.filter((store) => store.status === 'ACTIVE'));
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

  private loadCommercialOptions(
    productIds: string[],
    reportError = false,
    requestedStoreIds?: string[],
    forceRefresh = false,
  ): void {
    const stores = this.stores();
    const storeIds = requestedStoreIds?.length
      ? [...new Set(requestedStoreIds)]
      : stores.map((store) => store.id);
    if (!productIds.length || !storeIds.length) return;
    const cachedIds = new Set(this.commercialProducts().map((option) => option.id));
    const pendingIds = [...new Set(productIds)].filter(
      (id) => id && (forceRefresh || !cachedIds.has(id)) && !this.commercialOptionsInFlight.has(id),
    );
    if (!pendingIds.length) return;
    for (let start = 0; start < pendingIds.length; start += 100)
      this.requestCommercialOptionBatch(pendingIds.slice(start, start + 100), storeIds, reportError);
  }

  private requestCommercialOptionBatch(pendingIds: string[], storeIds: string[], reportError: boolean): void {
    const request = this.proformas.commercialOptions(pendingIds, storeIds).pipe(
      map((options) => {
        this.acceptCommercialOptions(options);
        return options;
      }),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
    for (const id of pendingIds)
      this.commercialOptionsInFlight.set(
        id,
        request.pipe(map((options) => options.find((option) => option.id === id) ?? null)),
      );
    request
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => pendingIds.forEach((id) => this.commercialOptionsInFlight.delete(id))),
      )
      .subscribe({
        error: (error: unknown) => {
          if (reportError) this.error.set(errorMessage(error));
        },
      });
  }

  private acceptCommercialOptions(options: SaleOption[]): void {
    const incomingIds = new Set(options.map((option) => option.id));
    const selectedIds = this.form.controls.lines
      .getRawValue()
      .map((line) => line.productId)
      .filter(Boolean);
    const retainedIds = new Set([...selectedIds, ...incomingIds]);
    this.commercialProducts.update((current) => [
      ...current.filter((item) => retainedIds.has(item.id) && !incomingIds.has(item.id)),
      ...options,
    ]);

    if (!this.draftRestored()) return;
    let changed = false;
    for (const line of this.form.controls.lines.controls) {
      const productId = line.controls.productId.value;
      const option = options.find((item) => item.id === productId);
      if (option) {
        if (
          !line.controls.storeId.value ||
          !line.controls.unitPrice.value ||
          !line.controls.taxRate.value ||
          option.taxRate === null ||
          option.taxRate === undefined
        )
          changed = this.applyCommercialOptionToLine(line, option, false) || changed;
        const currentRate = option.taxRate ?? '';
        if (line.controls.taxRate.value !== currentRate) {
          line.controls.taxRate.setValue(currentRate, { emitEvent: false });
          changed = true;
        }
      }
    }
    if (changed) this.refreshDraft();
  }

  private applyCommercialOptionToLine(
    line: ReturnType<typeof lineForm>,
    option: SaleOption,
    replaceValues: boolean,
  ): boolean {
    if (line.controls.productId.value !== option.id) return false;
    const stocks = option.stocks ?? [];
    const available = stocks.filter((stock) => Number(stock.available) > 0);
    const currentStore = stocks.find((stock) => stock.storeId === line.controls.storeId.value);
    const selectedStore =
      available.find((stock) => stock.storeId === line.controls.storeId.value) ??
      available[0] ??
      currentStore ??
      stocks[0];
    const nextStoreId =
      replaceValues || !line.controls.storeId.value
        ? (selectedStore?.storeId ?? '')
        : line.controls.storeId.value;
    const nextUnitPrice =
      replaceValues || !line.controls.unitPrice.value
        ? (option.salePrice ?? '')
        : line.controls.unitPrice.value;
    const nextTaxRate =
      option.taxRate === null || option.taxRate === undefined
        ? ''
        : replaceValues || !line.controls.taxRate.value
          ? option.taxRate
          : line.controls.taxRate.value;
    const changed =
      nextStoreId !== line.controls.storeId.value ||
      nextUnitPrice !== line.controls.unitPrice.value ||
      nextTaxRate !== line.controls.taxRate.value;
    if (changed)
      line.patchValue(
        { storeId: nextStoreId, unitPrice: nextUnitPrice, taxRate: nextTaxRate },
        { emitEvent: false },
      );
    return changed;
  }

  private refreshDraft(): void {
    this.draft.set(this.formSnapshot());
    this.persistSalesDocumentDraft();
  }

  productChanged(index: number, productId: string): void {
    if (this.cataloguePrefillLoading()) return;
    const line = this.form.controls.lines.at(index);
    const productChanged = line.controls.productId.value !== productId;
    line.patchValue(
      {
        productId,
        ...(productChanged ? { storeId: '', unitPrice: '', taxRate: '' } : {}),
      },
      { emitEvent: false },
    );
    if (!productId) {
      this.refreshDraft();
      return;
    }
    const applyOption = (option: SaleOption): void => {
      this.applyCommercialOptionToLine(line, option, true);
      this.refreshDraft();
      const selectedStore = option.stocks?.find((stock) => stock.storeId === line.controls.storeId.value);
      this.error.set(
        !option.taxRate
          ? `Le régime fiscal de « ${option.name} » n’est pas défini ou n’est plus valide. Configurez-le dans la fiche produit.`
          : selectedStore && Number(selectedStore.available) > 0
            ? ''
            : 'Ce produit est en rupture dans les magasins accessibles.',
      );
    };
    const option = this.commercialProducts().find((item) => item.id === productId);
    const refreshStoreCoverage =
      !!option && !!this.edit() && (option.stocks?.length ?? 0) < this.stores().length;
    if (option && !refreshStoreCoverage) {
      applyOption(option);
      return;
    }
    this.loadCommercialOptions([productId], true, undefined, refreshStoreCoverage);
    const optionRequest = this.commercialOptionsInFlight.get(productId);
    if (!optionRequest) {
      this.error.set('Les informations commerciales de cet article sont indisponibles.');
      return;
    }
    this.productPricingLoading.update((count) => count + 1);
    optionRequest
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.productPricingLoading.update((count) => Math.max(0, count - 1))),
      )
      .subscribe({
        next: (selected) => {
          if (line.controls.productId.value !== productId) return;
          if (selected) applyOption(selected);
          else this.error.set('Aucun tarif actif n’est disponible pour cet article.');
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
    this.persistSalesDocumentDraft();
    const nextKind = value as DocumentKind;
    this.kind.set(nextKind);
    this.error.set('');
    this.created.set(null);
    this.order.set(null);
    this.deliveryProgress.set(null);
    this.existingInvoice.set(null);
    this.checkingInvoice.set(false);
    this.pendingDelivery.set(false);
    let restored: SalesDocumentDraft | null = null;
    try {
      restored = this.restoreDocumentDraft(nextKind);
    } catch {
      this.draftStatus.set('Le brouillon local est illisible. Une nouvelle saisie sera sauvegardée.');
    }
    this.restoreOrderAfterOptions = !!restored?.selectedOrderId;
    if (nextKind !== 'proforma') {
      this.orderQuery.set(restored?.orderQuery ?? '');
      this.loadOrders(restored?.orderPage ?? 1);
    }
    this.persistSalesDocumentDraft();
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
      this.persistSalesDocumentDraft();
      return;
    }
    this.customerSearchTimer = setTimeout(() => this.searchCustomers(query), 150);
    this.persistSalesDocumentDraft();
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
    this.persistSalesDocumentDraft();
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
    this.persistSalesDocumentDraft();
  }

  updateProductQuery(query: string): void {
    this.productQuery.set(query);
    if (this.productSearchTimer) clearTimeout(this.productSearchTimer);
    this.productSearchSubscription?.unsubscribe();
    this.productSearchTimer = setTimeout(() => this.loadProducts(1), 200);
  }

  loadProducts(page = 1): void {
    if (this.cataloguePrefillLoading() || this.busy()) return;
    this.productSearchSubscription?.unsubscribe();
    this.referencesLoading.set(true);
    this.productSearchSubscription = this.proformas
      .productOptions(page, this.productQuery().trim())
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.referencesLoading.set(false)),
      )
      .subscribe({
        next: (result) => {
          this.productPage.set({ page: result.page, pages: result.pages });
          this.products.set(
            keepSelected(
              this.products(),
              result.items,
              this.form.controls.lines.getRawValue().map((line) => line.productId),
            ),
          );
          this.loadCommercialOptions([
            ...result.items.map((product) => product.id),
            ...this.form.controls.lines.getRawValue().map((line) => line.productId),
          ]);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  searchOrders(query: string, page = 1): void {
    if (this.loading() || this.busy()) return;
    this.orderQuery.set(query.trim());
    this.persistSalesDocumentDraft();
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
          this.persistSalesDocumentDraft();
          if (this.restoreOrderAfterOptions) {
            this.restoreOrderAfterOptions = false;
            const selectedOrderId = this.selectedOrderId();
            if (selectedOrderId) this.selectOrder(selectedOrderId);
          }
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  selectOrder(id: string): void {
    this.selectedOrderId.set(id);
    this.order.set(null);
    this.selectedCustomer.set(null);
    this.deliveryProgress.set(null);
    this.existingInvoice.set(null);
    this.checkingInvoice.set(false);
    this.deliveryValues.set({});
    this.pendingDelivery.set(false);
    this.error.set('');
    this.persistSalesDocumentDraft();
    if (!id) return;
    this.loading.set(true);
    const detailWithCustomer = this.ordersApi.detail(storeId(id)).pipe(
      switchMap((order) =>
        this.customersApi.get(order.customerId).pipe(
          catchError(() => of(null)),
          map((customer) => ({ order, customer })),
        ),
      ),
    );
    const progress = this.kind() === 'delivery' ? this.deliveries.progress(id) : null;
    forkJoin({ customerInfo: detailWithCustomer, ...(progress ? { progress } : {}) })
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (result) => {
          if (this.selectedOrderId() !== id) return;
          this.order.set(result.customerInfo.order);
          this.selectedCustomer.set(result.customerInfo.customer);
          if ('progress' in result && result.progress) {
            this.deliveryProgress.set(result.progress);
            this.restorePendingDelivery(result.customerInfo.order.id, result.progress);
            if (
              this.restoredDraft?.kind === 'delivery' &&
              this.restoredDraft.selectedOrderId === id &&
              !this.pendingDelivery()
            )
              this.deliveryValues.set({ ...this.restoredDraft.deliveryValues });
          }
          if (this.kind() === 'invoice') this.checkExistingInvoice(result.customerInfo.order);
          this.persistSalesDocumentDraft();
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

  toggleProductSelection(productId: string): void {
    if (this.cataloguePrefillLoading() || this.referencesLoading() || this.busy()) return;
    const existingIndex = this.form.controls.lines.controls.findIndex(
      (line) => line.controls.productId.value === productId,
    );
    if (existingIndex >= 0) {
      this.removeLine(existingIndex);
      return;
    }
    if (this.form.controls.lines.length >= 100) return;
    this.form.controls.lines.push(lineForm({ productId, quantity: '1', discount: '0' }), {
      emitEvent: false,
    });
    this.productChanged(this.form.controls.lines.length - 1, productId);
  }

  isProductSelected(productId: string): boolean {
    return this.form.controls.lines.controls.some((line) => line.controls.productId.value === productId);
  }

  productName(productId: string): string {
    return (
      this.products().find((product) => product.id === productId)?.name ??
      this.commercialProducts().find((product) => product.id === productId)?.name ??
      'Produit indisponible'
    );
  }

  productSku(productId: string): string {
    return (
      this.products().find((product) => product.id === productId)?.sku ??
      this.commercialProducts().find((product) => product.id === productId)?.sku ??
      'Référence inconnue'
    );
  }

  productUnit(productId: string): string {
    return this.commercialProducts().find((product) => product.id === productId)?.unit ?? 'unité';
  }

  removeLine(index: number): void {
    if (this.cataloguePrefillLoading() || this.busy()) return;
    this.form.controls.lines.removeAt(index, { emitEvent: false });
    const ids = this.form.controls.lines
      .getRawValue()
      .map((line) => line.productId)
      .filter(Boolean);
    this.commercialProducts.update((options) => options.filter((option) => ids.includes(option.id)));
    this.refreshDraft();
  }

  setDeliveryQuantity(key: string, value: string): void {
    if (this.pendingDelivery()) return;
    this.deliveryValues.update((items) => ({ ...items, [key]: value }));
    this.persistSalesDocumentDraft();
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
      this.productPricingLoading() > 0 ||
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
      this.error.set('Sélectionnez au moins un produit et vérifiez les quantités avant de continuer.');
      return;
    }
    this.step.set(2);
    this.persistSalesDocumentDraft();
  }

  backToProducts(): void {
    if (!this.busy()) {
      this.step.set(1);
      this.persistSalesDocumentDraft();
    }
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

  canRunPrimaryDocumentAction(): boolean {
    if (this.busy() || this.loading() || this.cataloguePrefillLoading() || !this.session.can('sales.manage'))
      return false;

    if (this.kind() === 'proforma') {
      if (this.edit()) return this.productsReady() && !!this.selectedCustomer();
      return this.step() === 1 ? this.productsReady() : this.canCreateProforma();
    }
    if (this.kind() === 'invoice') {
      if (this.edit()) return !!this.editingInvoice();
      const order = this.order();
      return !!order && canInvoice(order) && !this.existingInvoice() && !this.checkingInvoice();
    }
    if (this.edit()) return !!this.editingDelivery();
    return this.canCreateDelivery();
  }

  primaryDocumentActionLabel(): string {
    if (this.busy()) return 'Enregistrement…';
    if (this.edit()) return 'Enregistrer les modifications';
    if (this.kind() === 'proforma')
      return this.step() === 1 ? 'Continuer vers le client' : 'Enregistrer le devis';
    return this.kind() === 'invoice' ? 'Enregistrer la facture' : 'Enregistrer le bon de livraison';
  }

  runPrimaryDocumentAction(): void {
    if (!this.canRunPrimaryDocumentAction()) return;
    if (this.kind() === 'proforma' && !this.edit() && this.step() === 1) {
      this.continueToCustomer();
      return;
    }
    this.submit();
  }

  pdfDocument(): SalesDocument | null {
    const saved = this.created();
    if (saved) {
      if (saved.kind === 'delivery') {
        const order = this.order();
        return order ? { kind: 'delivery', id: saved.id, orderId: order.id } : null;
      }
      return { kind: saved.kind, id: saved.id };
    }

    const edit = this.edit();
    if (!edit) return null;
    if (edit.kind === 'delivery')
      return edit.orderId ? { kind: 'delivery', id: edit.id, orderId: edit.orderId } : null;
    return { kind: edit.kind, id: edit.id };
  }

  pdfDownloadLabel(): string {
    const kind = this.created()?.kind ?? this.edit()?.kind ?? this.kind();
    if (kind === 'invoice') return 'Télécharger la facture PDF';
    if (kind === 'proforma') return 'Télécharger le devis PDF';
    return 'Télécharger le bon PDF';
  }

  async downloadPreviewPdf(): Promise<void> {
    if (this.previewPdfBusy()) return;
    const paper = this.documentRef.querySelector<HTMLElement>('.sales-page--builder .document-paper');
    if (!paper) {
      this.error.set('L’aperçu du document est introuvable.');
      return;
    }
    this.error.set('');
    this.previewPdfBusy.set(true);
    try {
      await this.documentRef.fonts.ready;
      const images = Array.from(paper.querySelectorAll('img'));
      await Promise.all(
        images.map(async (image) => {
          if (!image.complete) await image.decode();
          if (!image.naturalWidth) throw new Error('Une image de l’aperçu n’a pas pu être chargée.');
        }),
      );
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas'),
        import('jspdf'),
      ]);
      const canvas = await html2canvas(paper, {
        backgroundColor: '#ffffff',
        scale: 3,
        useCORS: true,
        allowTaint: false,
        logging: false,
      });
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
      const imageScale = Math.min(210 / canvas.width, 297 / canvas.height);
      const imageWidth = canvas.width * imageScale;
      const imageHeight = canvas.height * imageScale;
      const left = (210 - imageWidth) / 2;
      const top = (297 - imageHeight) / 2;
      pdf.addImage(
        canvas.toDataURL('image/png'),
        'PNG',
        left,
        top,
        imageWidth,
        imageHeight,
        undefined,
        'FAST',
      );
      const kind = this.created()?.kind ?? this.edit()?.kind ?? this.kind();
      const prefix = kind === 'invoice' ? 'facture' : kind === 'proforma' ? 'devis' : 'bon-livraison';
      const reference = this.created()?.number ?? this.previewReference();
      const filename = `${prefix}-${reference}`
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\p{L}\p{N}-]+/gu, '-')
        .replace(/^-+|-+$/g, '');
      pdf.save(`${filename || prefix}.pdf`);
    } catch {
      this.error.set(
        'Impossible de télécharger le PDF fidèle à l’aperçu. Vérifiez le chargement du logo et réessayez.',
      );
    } finally {
      this.previewPdfBusy.set(false);
    }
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
            void this.router.navigateByUrl('/ventes/proformas/' + encodeURIComponent(updated.id));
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
      this.error.set('Sélectionnez au moins un produit et vérifiez les quantités avant de continuer.');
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
          this.clearSalesDocumentDraft('proforma');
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
        next: (invoice) => {
          this.clearSalesDocumentDraft('invoice');
          this.created.set({ kind: 'invoice', number: invoice.number, id: invoice.id });
        },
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
            this.clearSalesDocumentDraft('delivery');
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

  previewAmount(value: number | string): string {
    return this.previewMoney(value).replace(/ FCFA$/, '');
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
