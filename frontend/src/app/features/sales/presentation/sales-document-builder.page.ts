import { ShortRefPipe } from '../../../shared/ui/short-ref.pipe';
import { TrimZerosPipe } from '../../../shared/ui/trim-zeros.pipe';
import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ApplicationDatePipe } from '../../../shared/ui/application-date.pipe';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  catchError,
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
import { errorMessage, isConflict, isRefused } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { PaginationComponent } from '../../../shared/ui/pagination.component';
import { NumericInputDirective } from '../../../shared/ui/numeric-input.directive';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import { CompanyBrandPreview } from '../../settings/application/company-brand-preview.service';
import {
  customerInput,
  parseCustomer,
  type Customer,
  type CustomerInput,
  type PendingCustomer,
} from '../domain/customer.contract';
import { formatMoney } from '../../dashboard/domain/dashboard.contract';
import type { Store } from '../../stores/domain/store.contract';
import { storeId } from '../../stores/domain/store.contract';
import {
  deliveryInput,
  deliveryUpdateInput,
  type Delivery,
  type DeliveryInput,
} from '../domain/delivery.contract';
import { canInvoice } from '../domain/invoice.contract';
import {
  INSTALLATION_PRODUCT_ID,
  splitInstallation,
  withInstallation,
} from '../domain/installation.contract';
import { newProformaReference } from '../domain/proforma-reference';
import { parsePendingProforma, type PendingProforma } from '../domain/pending-proforma.contract';
import { expiryInput, keepSelected } from '../domain/proforma-form.contract';
import { groupBySection, inSection, sectionFilters, type Section } from '../domain/sale-sections';
import { proformaInput, type LineDraft, type SaleOption } from '../domain/proforma.contract';
import { type SalesDocumentDraft, type SalesDocumentKind } from '../domain/sales-document-draft.contract';
import {
  buildProformaPreview,
  catalogueWarnings,
  orderStatusLabel,
  salesDocumentPdfFilename,
} from '../domain/sales-document-pricing';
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
import { SalesDocumentSessionStorage } from '../infrastructure/sales-document-session.storage';
import { ProductsApi } from '../../products/infrastructure/products.api';
import { exportElementAsA4Pdf } from './document-preview-pdf';
import {
  applyCommercialOptionToLine,
  raiseToCataloguePrice,
  catalogueLine,
  catalogueProductIds,
  lineForm,
  toDateTimeLocal,
  type SalesLineForm,
} from './sales-document-line-form';
import { SalesWhatsAppShareButtonComponent } from './sales-whatsapp-share-button.component';
import { UnitLabelPipe } from '../../../shared/ui/unit-label.pipe';
import { PluralPipe } from '../../../shared/ui/plural.pipe';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';

type DocumentKind = SalesDocumentKind;

/**
 * Création et modification des documents de vente (devis, facture, bon de livraison) avec aperçu A4.
 *
 * Responsabilités déléguées :
 * - calculs des montants d'aperçu : domain/sales-document-pricing ;
 * - formulaire de ligne et application des tarifs : sales-document-line-form ;
 * - brouillons et opérations en attente : infrastructure/sales-document-session.storage ;
 * - coordonnées, logo, cachet et signature : settings/application/company-brand-preview.service ;
 * - export PDF de l'aperçu : document-preview-pdf.
 */
@Component({
  selector: 'app-sales-document-builder',
  host: { class: 'sales-page sales-page--builder' },
  imports: [
    ShortRefPipe,
    PageHeaderComponent,
    PluralPipe,
    TrimZerosPipe,
    UnitLabelPipe,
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
  providers: [CompanyBrandPreview],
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
  private readonly storage = inject(SalesDocumentSessionStorage);
  private readonly brandPreview = inject(CompanyBrandPreview);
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
  readonly sectionFilters = sectionFilters;
  readonly productSection = signal<Section | null>(null);
  readonly commercialProducts = signal<SaleOption[]>([]);
  private readonly productFamilies = computed(
    () => new Map(this.commercialProducts().map(({ id, family }) => [id, family])),
  );
  readonly visibleProducts = computed(() => {
    const normalize = (value: string) =>
      value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    const query = normalize(this.productQuery().trim());
    const matching = this.products().filter(
      (product) => !query || normalize(`${product.name} ${product.sku}`).includes(query),
    );
    return inSection(matching, this.productSection(), (id) => this.productFamilies().get(id));
  });
  readonly productSections = computed(() =>
    groupBySection(this.visibleProducts(), (id) => this.productFamilies().get(id)),
  );
  readonly stores = signal<Store[]>([]);
  readonly company = this.brandPreview.company;
  readonly companyLogo = this.brandPreview.logo;
  readonly companyStamp = this.brandPreview.stamp;
  readonly companySignature = this.brandPreview.signature;
  readonly companyBrandLoading = this.brandPreview.loading;
  readonly companyBrandError = this.brandPreview.error;
  companyContactLine(): string {
    return this.brandPreview.contactLine();
  }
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
  /** Seuls les devis et bons de livraison se modifient : une facture reprend toujours sa commande. */
  readonly edit = signal<{ kind: 'proforma' | 'delivery'; id: string; orderId?: string } | null>(null);
  readonly editingProforma = signal<Proforma | null>(null);
  readonly editingDelivery = signal<Delivery | null>(null);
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
    if (this.kind() === 'invoice') return 'Numéro après création';
    return this.editingDelivery()?.number ?? 'Numéro après création';
  });
  readonly draft = signal({ customerId: '', lines: [] as LineDraft[], installation: '' });
  readonly today = new Date();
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
    installation: new FormControl('', { nonNullable: true }),
    lines: new FormArray<SalesLineForm>([]),
  });

  readonly proformaPreview = computed(() => {
    const draft = this.draft();
    const lines = withInstallation(draft.lines, draft.installation);
    const totals = buildProformaPreview(lines, (productId) =>
      productId === INSTALLATION_PRODUCT_ID
        ? 'Installation'
        : this.products().find((item) => item.id === productId)?.name ||
          this.commercialProducts().find((item) => item.id === productId)?.name,
    );
    const customer = this.selectedCustomer();
    const manual = this.manualCustomerForm.controls;
    return {
      ...totals,
      customer: customer?.name || manual.name.value || 'Client à sélectionner',
      customerAddress: customer?.address || manual.address.value,
      customerTaxId: customer?.taxId || manual.taxId.value,
      customerPhone: customer?.phone || manual.phone.value,
      customerEmail: customer?.email || manual.email.value,
    };
  });

  constructor() {
    const browserState: unknown = typeof history === 'undefined' ? undefined : (history.state as unknown);
    const navigationState: unknown = this.router.getCurrentNavigation()?.extras.state ?? browserState;
    this.catalogueProductSelection = catalogueProductIds(navigationState);
    this.prefilledFromCatalogue.set(this.catalogueProductSelection.length > 0);
    const kind = this.route.snapshot.paramMap.get('kind');
    const id = this.route.snapshot.paramMap.get('id');
    const orderId = this.route.snapshot.paramMap.get('orderId');
    if (id && kind === 'invoice') {
      // Les prix d'une facture sont ceux de sa commande : elle ne se modifie pas.
      void this.router.navigateByUrl('/ventes/factures');
      return;
    }
    if (id && (kind === 'proforma' || kind === 'delivery')) {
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
      if (this.customerSearchTimer) clearTimeout(this.customerSearchTimer);
    });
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

  private restorePendingCustomer(): void {
    const actor = this.session.user()?.id;
    if (!actor) return;
    this.customerOperationStorageKey = this.storage.pendingCustomerKey(actor);
    try {
      const pending = this.storage.readPendingCustomer(this.customerOperationStorageKey);
      if (!pending) return;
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

  private formSnapshot() {
    const value = this.form.getRawValue();
    return { customerId: value.customerId, lines: value.lines, installation: value.installation };
  }

  private restoreActiveDocumentDraft(): void {
    const actor = this.session.user()?.id;
    if (!actor) return;
    try {
      if (!this.prefilledFromCatalogue()) {
        const activeKind = this.storage.activeKind(actor);
        if (activeKind) this.kind.set(activeKind);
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
        this.storage.removeDraft(actor, this.kind());
      } catch {
        // La page reste utilisable si le stockage du navigateur est indisponible.
      }
    }
  }

  private restoreDocumentDraft(kind: DocumentKind): SalesDocumentDraft | null {
    const actor = this.session.user()?.id;
    if (!actor) return null;
    const raw = this.storage.readDraftText(actor, kind);
    this.restoredDraft = null;
    this.draftRestored.set(false);
    this.resetDocumentDraftControls();
    if (!raw) return null;
    const restored = this.storage.parseDraft(raw, kind);

    this.restoredDraft = restored;
    this.form.controls.customerId.setValue(restored.customerId, { emitEvent: false });
    this.form.controls.expiry.setValue(restored.expiry, { emitEvent: false });
    this.form.controls.installation.setValue(restored.installation ?? '', { emitEvent: false });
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
    this.form.controls.installation.setValue('', { emitEvent: false });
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
        installation: this.form.controls.installation.value,
        selectedOrderId: this.selectedOrderId(),
        orderQuery: this.orderQuery(),
        orderPage: this.ordersPage()?.page ?? 1,
        deliveryValues: this.deliveryValues(),
      };
      this.storage.writeDraft(actor, snapshot);
      this.draftStatus.set('Brouillon sauvegardé automatiquement dans cet onglet.');
    } catch {
      this.draftStatus.set('La sauvegarde locale est indisponible dans ce navigateur.');
    }
  }

  private clearSalesDocumentDraft(kind: DocumentKind): void {
    const actor = this.session.user()?.id;
    if (!actor) return;
    try {
      this.storage.clearDraft(actor, kind);
      this.restoredDraft = null;
      this.draftRestored.set(false);
      this.draftStatus.set('');
    } catch {
      this.draftStatus.set(
        'Le document est enregistré. Le brouillon local sera remplacé à la prochaine saisie.',
      );
    }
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
        const pending = this.storage.readPendingProforma(actor);
        if (pending) {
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
          this.productSection.set(null);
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
          const lines = options.map(catalogueLine);
          this.form.controls.lines.clear({ emitEvent: false });
          if (lines.length)
            lines.forEach((line) => this.form.controls.lines.push(line, { emitEvent: false }));
          this.refreshDraft();
          this.error.set(catalogueWarnings(options, ids.length).join(' '));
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
            this.applyCataloguePriceFloor(options.selectedProducts);
            const missingCommercialIds = options.selectedProducts
              .filter((product) => product.stocks === undefined)
              .map((product) => product.id);
            if (missingCommercialIds.length)
              this.loadCommercialOptions(missingCommercialIds, false, [
                ...new Set(splitInstallation(item.lines).goods.map((line) => line.storeId)),
              ]);
          },
          error: (error: unknown) => {
            if (!this.editingProforma()) this.error.set(errorMessage(error));
            else this.error.set('Le devis est affiché. La vérification des dernières données a échoué.');
          },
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
      const { goods } = splitInstallation(item.lines);
      const selectedProducts = [...new Set(goods.map((line) => line.productId))].map((productId) => {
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
            commercial: null,
            createdAt: item.createdAt,
          };
    this.editingProforma.set(item);
    this.proformaReference.set(item.number);
    this.selectedCustomer.set(selectedCustomer);
    this.customerMode.set('existing');
    this.customerQuery.set(selectedCustomer.name);
    this.form.controls.customerId.setValue(item.customerId, { emitEvent: false });
    this.form.controls.expiry.setValue(toDateTimeLocal(item.expiresAt), { emitEvent: false });
    const { goods, installation } = splitInstallation(item.lines);
    this.form.controls.installation.setValue(installation, { emitEvent: false });
    this.form.controls.lines.clear({ emitEvent: false });
    for (const line of goods)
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
          this.productSection.set(null);
          this.productPage.set({ page: products.page, pages: products.pages });
          this.products.set(keepSelected(products.items, selectedProducts, selectedIds));
          this.stores.set(stores.filter((store) => store.status === 'ACTIVE'));
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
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

    let changed = this.raiseLinesToCataloguePrice(options);
    if (!this.draftRestored()) {
      if (changed) this.refreshDraft();
      return;
    }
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
          changed = applyCommercialOptionToLine(line, option, false) || changed;
        const currentRate = option.taxRate ?? '';
        if (line.controls.taxRate.value !== currentRate) {
          line.controls.taxRate.setValue(currentRate, { emitEvent: false });
          changed = true;
        }
      }
    }
    if (changed) this.refreshDraft();
  }

  /** Le vendeur ne vend jamais sous le prix catalogue : les lignes plus basses sont remontées. */
  private raiseLinesToCataloguePrice(options: readonly SaleOption[]): boolean {
    let raised = false;
    for (const line of this.form.controls.lines.controls) {
      const option = options.find((item) => item.id === line.controls.productId.value);
      if (option && raiseToCataloguePrice(line, option)) raised = true;
    }
    if (raised) this.error.set('Le prix de certains produits a été mis à jour au prix catalogue en vigueur.');
    return raised;
  }

  private applyCataloguePriceFloor(options: readonly SaleOption[]): void {
    if (this.raiseLinesToCataloguePrice(options)) this.refreshDraft();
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
      applyCommercialOptionToLine(line, option, true);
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

  /** Après un enregistrement : repartir d’un formulaire vide, sans quitter la page. */
  startAnotherDocument(): void {
    this.resetDocumentDraftControls();
    this.selectKind(this.kind());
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
    const name = this.customerQuery().trim();
    // Une saisie déjà commencée pour ce nom est conservée.
    if (mode === 'new' && !this.pendingCustomer() && name !== this.manualCustomerForm.value.name?.trim()) {
      this.manualCustomerForm.reset({
        name,
        taxId: '',
        phone: '',
        email: '',
        address: '',
      });
    }
    if (mode === 'new') this.customerResults.set([]);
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

  selectSection(section: Section | null): void {
    if (this.productSearchTimer) clearTimeout(this.productSearchTimer);
    this.productSection.set(section);
    this.loadProducts(1);
  }

  loadProducts(page = 1): void {
    if (this.cataloguePrefillLoading() || this.busy()) return;
    this.productSearchSubscription?.unsubscribe();
    this.referencesLoading.set(true);
    this.productSearchSubscription = this.proformas
      .productOptions(page, this.productQuery().trim(), this.productSection())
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
      const pending = this.storage.readPendingDelivery(actor, orderId);
      if (!pending) return;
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

  canEditInstallation(): boolean {
    return this.session.can('users.manage');
  }

  /** Les remises, comme l’installation, sont réservées à l’administrateur. */
  canDiscount(): boolean {
    return this.session.can('users.manage');
  }

  /** Seul l’administrateur envoie le montant ; sinon le serveur conserve celui du devis. */
  private installationToSend(): string | undefined {
    return this.canEditInstallation() ? this.form.controls.installation.value : undefined;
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
      proformaInput(
        '00000000-0000-4000-8000-000000000000',
        this.form.controls.lines.getRawValue(),
        this.installationToSend(),
      );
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
      const kind = this.created()?.kind ?? this.edit()?.kind ?? this.kind();
      const reference = this.created()?.number ?? this.previewReference();
      await exportElementAsA4Pdf(this.documentRef, paper, salesDocumentPdfFilename(kind, reference));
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
        ...proformaInput(customer.id, value.lines, this.installationToSend()),
        number: item.number,
        ...(expiry ? { expiresAt: expiry } : {}),
      };
      this.busy.set(true);
      this.proformas
        .update(item, input)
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
    const key = this.customerOperationStorageKey || this.storage.pendingCustomerKey(actor);
    let pending = this.pendingCustomer();
    try {
      if (!pending) {
        pending = {
          input: customerInput(this.manualCustomerForm.getRawValue()),
          operationKey: crypto.randomUUID(),
        };
        this.storage.writePendingCustomer(key, pending);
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
          this.storage.removePendingCustomer(key);
          this.pendingCustomer.set(null);
          this.selectCustomer(customer);
          this.createProformaForCustomer(customer.id);
        },
        error: (error: unknown) => {
          this.busy.set(false);
          if (isRefused(error)) {
            this.storage.removePendingCustomer(key);
            this.pendingCustomer.set(null);
            if (isConflict(error)) this.proposeRegisteredCustomers(pending.input);
            this.error.set(errorMessage(error));
          } else this.error.set(errorMessage(error) + ' Réessayez avec les mêmes coordonnées.');
        },
      });
  }

  /** Le client existe déjà : affiche sa fiche dans les résultats, à choisir en un clic. */
  private proposeRegisteredCustomers(input: CustomerInput): void {
    this.setCustomerMode('existing');
    this.customerQuery.set(input.name);
    const request = ++this.customerSearchRequest;
    this.customerLoading.set(true);
    this.customersApi
      .alreadyRegistered(input)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          if (request === this.customerSearchRequest) this.customerLoading.set(false);
        }),
      )
      .subscribe({
        next: (customers) => {
          if (request !== this.customerSearchRequest) return;
          this.customerPage.set({ page: 1, pages: 1 });
          this.customerResults.set(customers);
        },
        error: () => {
          // Le message de doublon reste affiché ; la recherche manuelle est disponible.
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
      const input = proformaInput(customerId, value.lines, this.installationToSend());
      const expiresAt = expiryInput(value.expiry);
      const pending: PendingProforma = {
        ...input,
        number: this.proformaReference(),
        ...(expiresAt ? { expiresAt } : {}),
      };
      this.storage.writePendingProforma(actor, pending);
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
          this.storage.removePendingProforma(actor);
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
      const saved = this.storage.readPendingDelivery(actor, order.id);
      const pending: DeliveryInput =
        saved ?? deliveryInput(progress, this.deliveryValues(), crypto.randomUUID());
      if (!saved) this.storage.writePendingDelivery(actor, order.id, pending);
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
            this.storage.removePendingDelivery(actor, order.id);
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
    return orderStatusLabel(status);
  }
}
