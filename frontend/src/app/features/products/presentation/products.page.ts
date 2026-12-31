import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, finalize, forkJoin, map, of, switchMap, type Observable } from 'rxjs';
import { AutoFilterSubmitDirective } from '../../../shared/ui/auto-filter-submit.directive';
import { ApplicationDatePipe } from '../../../shared/ui/application-date.pipe';
import { isRecord, isStringArray } from '../../../core/api/api-contract';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { StatusBadgeComponent } from '../../../shared/ui/status-badge.component';
import { ConfirmComponent } from '../../../shared/ui/confirm.component';
import { PaginationComponent } from '../../../shared/ui/pagination.component';
import { ProductThumbnailComponent } from '../../../shared/ui/product-thumbnail.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import {
  decimalInput,
  emptyFilters,
  type Product,
  type ProductFilters,
  type ProductInput,
  type Reference,
  type ProductPrice,
  type parseProductPage,
} from '../domain/product.contract';
import { saveFile } from '../../../shared/ui/save-file';
import { ProductsApi } from '../infrastructure/products.api';
import { SaleSelection } from '../application/sale-selection';
import { formatMoney } from '../../dashboard/domain/dashboard.contract';
import { StoresApi } from '../../stores/infrastructure/stores.api';
import { type Store } from '../../stores/domain/store.contract';
import { InventoryApi } from '../../inventory/infrastructure/inventory.api';
import {
  PRODUCT_FAMILIES,
  PRODUCT_ATTRIBUTE_KEYS,
  PRODUCT_ATTRIBUTE_LABELS,
  PRODUCT_ATTRIBUTE_VALUE_LABELS,
  type ProductAttributeKey,
  type ProductAttributeField,
  type ProductAttributes,
  type ProductFamilyKey,
  allowsSolarPlant,
  productFamilyOf,
  unitsFor,
  defaultUnitFor,
  nameExample,
  priceLabels,
  vatNotice,
} from '../domain/product-family';
import { UnitLabelPipe } from '../../../shared/ui/unit-label.pipe';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';

const pricePattern = /^(0|[1-9]\d{0,14})([.,]\d{1,2})?$/;
const stockPattern = /^[1-9]\d{0,14}$/;
const initialStockReason = 'Stock initial à la création du produit';
const technicalTextControl = () =>
  new FormControl('', { nonNullable: true, validators: [Validators.maxLength(160)] });
type ProductAttributeControls = { [Key in ProductAttributeKey]: FormControl<string> };
const productAttributeControls = (): ProductAttributeControls =>
  Object.fromEntries(
    PRODUCT_ATTRIBUTE_KEYS.map((key) => [key, technicalTextControl()]),
  ) as ProductAttributeControls;
const isPhoto = (file: File) =>
  ['image/jpeg', 'image/png'].includes(file.type) && file.size > 0 && file.size <= 2 * 1024 * 1024;
const isSheet = (file: File) =>
  file.type === 'application/pdf' && file.size > 0 && file.size <= 4 * 1024 * 1024;
const sheetError = 'Sélectionnez un fichier PDF de 4 Mo maximum.';

@Component({
  selector: 'app-products-page',
  imports: [
    PageHeaderComponent,
    UnitLabelPipe,
    AutoFilterSubmitDirective,
    ReactiveFormsModule,
    ApplicationDatePipe,
    FeedbackComponent,
    EmptyStateComponent,
    StatusBadgeComponent,
    ConfirmComponent,
    PaginationComponent,
    ProductThumbnailComponent,
    ModalComponent,
    UiIconComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './products.page.html',
  styleUrl: './products.page.css',
})
export class ProductsPage {
  private readonly api = inject(ProductsApi);
  private readonly inventoryApi = inject(InventoryApi);
  private readonly storesApi = inject(StoresApi);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroy = inject(DestroyRef);
  readonly session = inject(SessionService);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly result = signal<ReturnType<typeof parseProductPage> | null>(null);
  readonly viewMode = signal<'list' | 'cards'>('list');
  private readonly sharedSelection = inject(SaleSelection);
  readonly saleSelection = this.sharedSelection.items;
  readonly assignmentMode = signal(false);
  readonly assignmentSelection = signal<Product[]>([]);
  readonly assignmentOpen = signal(false);
  readonly assignmentStores = signal<Store[]>([]);
  readonly assignmentStoresLoading = signal(false);
  readonly filters = signal<ProductFilters>(emptyFilters);
  readonly family = signal(
    PRODUCT_FAMILIES[(this.route.snapshot.data['productFamily'] as ProductFamilyKey | undefined) ?? 'all'] ??
      PRODUCT_FAMILIES.all,
  );
  readonly categories = signal<Reference[]>([]);
  readonly brands = signal<Reference[]>([]);
  readonly taxes = signal<Reference[]>([]);
  readonly editing = signal<Product | 'new' | null>(null);
  readonly pending = signal<Product | null>(null);
  readonly selected = signal<Product | null>(null);
  readonly priceEditing = signal(false);
  readonly prices = signal<ProductPrice[]>([]);
  readonly photoVersion = signal(0);
  readonly newPhoto = signal<File | null>(null);
  readonly newSheet = signal<File | null>(null);
  readonly sheetId = signal<string | null>(null);
  readonly stockStores = signal<Store[]>([]);
  readonly stockStoresLoading = signal(false);
  readonly money = formatMoney;
  readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(200)],
    }),
    description: new FormControl('', { nonNullable: true }),
    attributes: new FormGroup(productAttributeControls()),
    initialSalePrice: new FormControl('', {
      nonNullable: true,
      validators: [Validators.pattern(pricePattern)],
    }),
    initialPurchasePrice: new FormControl('', {
      nonNullable: true,
      validators: [Validators.pattern(pricePattern)],
    }),
    unit: new FormControl('PIECE', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(40)],
    }),
    categoryId: new FormControl('', { nonNullable: true }),
    brandId: new FormControl('', { nonNullable: true }),
    isSolarPlant: new FormControl(false, { nonNullable: true }),
    storeId: new FormControl('', { nonNullable: true }),
    stockQuantity: new FormControl('', {
      nonNullable: true,
      validators: [Validators.pattern(stockPattern)],
    }),
  });
  readonly priceForm = new FormGroup({
    salePrice: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(pricePattern)],
    }),
    purchasePrice: new FormControl('', { nonNullable: true, validators: [Validators.pattern(pricePattern)] }),
  });
  readonly assignmentForm = new FormGroup({
    storeId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  constructor() {
    this.sharedSelection.ownedBy(this.session.user()?.id ?? '');
    const choices = Object.values(PRODUCT_FAMILIES)
      .flatMap(({ attributes }) => attributes)
      .filter(({ options }) => options?.length)
      .map(({ key }) => this.form.controls.attributes.controls[key]);
    for (const control of [this.form.controls.categoryId, ...choices]) {
      control.valueChanges
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe(() => this.syncAttributeValidators());
    }
    const attributes = this.form.controls.attributes.controls;
    for (const control of [
      attributes.solar_product_type,
      attributes.agri_product_type,
      attributes.plumbing_product_type,
      attributes.electricity_product_type,
    ]) {
      control.valueChanges
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe((type) => this.useUsualUnit(type));
    }
    this.loadReferences();
    this.load(1);
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      const id = params.get('produit');
      if (!id) return;
      this.detail({ id });
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { produit: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    });
  }

  loadReferences(): void {
    forkJoin({
      categories: this.api.references('categories'),
      brands: this.api.references('brands'),
      taxes: this.api.references('tax-regimes'),
    })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (value) => {
          this.categories.set(value.categories);
          this.brands.set(value.brands);
          this.taxes.set(value.taxes);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  applyFilters(filters: ProductFilters): void {
    if (this.loading() || this.busy()) return;
    this.filters.set({ ...filters, search: filters.search.trim() });
    this.load(1);
  }

  resetFilters(form: HTMLFormElement): void {
    if (this.loading() || this.busy()) return;
    form.reset();
    this.applyFilters(emptyFilters);
  }

  load(page = this.result()?.page ?? 1): void {
    if (this.loading() || this.busy() || page < 1) return;
    this.loading.set(true);
    this.error.set('');
    this.api
      .search(page, this.filters(), this.family().familyFilter)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (value) => this.result.set(value),
        error: (error: unknown) => {
          this.error.set(errorMessage(error));
        },
      });
  }

  nameOf(references: readonly Reference[], id: string | null): string {
    return references.find((ref) => ref.id === id)?.name ?? '—';
  }

  attributeEntries(product: Product): { key: string; label: string; value: string }[] {
    return Object.entries(product.attributes ?? {})
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && !!entry[1].trim())
      .map(([key, value]) => ({
        key,
        label: PRODUCT_ATTRIBUTE_LABELS[key as ProductAttributeKey] ?? key,
        value: PRODUCT_ATTRIBUTE_VALUE_LABELS[key as ProductAttributeKey]?.[value] ?? value,
      }));
  }

  attributePreview(product: Product): string {
    return this.attributeEntries(product)
      .slice(0, 2)
      .map(({ label, value }) => `${label} : ${value}`)
      .join(' · ');
  }

  private attributeFormValue(attributes: ProductAttributes = {}): Record<ProductAttributeKey, string> {
    return Object.fromEntries(PRODUCT_ATTRIBUTE_KEYS.map((key) => [key, attributes[key] ?? ''])) as Record<
      ProductAttributeKey,
      string
    >;
  }

  private matchesAttributeCondition(
    condition: NonNullable<ProductAttributeField['visibleWhen']>,
    values: Record<ProductAttributeKey, string>,
  ): boolean {
    return condition.values.includes(values[condition.key]);
  }

  // Section du formulaire ouvert : celle de la page, sinon celle du produit ou de sa catégorie.
  formFamily() {
    const page = this.family().familyFilter;
    if (page) return page;
    const target = this.editing();
    return productFamilyOf(
      this.categories(),
      this.form.controls.categoryId.value,
      target && target !== 'new' ? target.attributes : {},
    );
  }

  formPresentation() {
    return PRODUCT_FAMILIES[this.formFamily() ?? 'all'];
  }

  showSolarPlantOption(): boolean {
    const target = this.editing();
    return allowsSolarPlant(this.formFamily(), !!target && target !== 'new' && target.isSolarPlant);
  }

  showSolarPlantType(product: Product): boolean {
    const family = productFamilyOf(this.categories(), product.categoryId, product.attributes);
    return allowsSolarPlant(family, product.isSolarPlant);
  }

  formVatNotice(): string {
    return vatNotice(this.formFamily());
  }

  private selectedType(): string {
    const selector = this.formPresentation().attributes[0];
    return selector ? this.form.controls.attributes.controls[selector.key].value : '';
  }

  // Nouvelle référence : l’unité suit le type tant que l’utilisateur ne l’a pas choisie lui-même.
  private useUsualUnit(type: string): void {
    const family = this.formFamily();
    const unit = this.form.controls.unit;
    if (this.editing() === 'new' && family && type && unit.pristine)
      unit.setValue(defaultUnitFor(family, type));
  }

  namePlaceholder(): string {
    return nameExample(this.formFamily(), this.selectedType());
  }

  priceLabels() {
    return priceLabels(this.form.controls.unit.value);
  }

  visibleAttributeFields(): ProductAttributeField[] {
    const values = this.form.controls.attributes.getRawValue() as Record<ProductAttributeKey, string>;
    const target = this.editing();
    return this.formPresentation().attributes.filter((field) => {
      if (!field.visibleWhen || this.matchesAttributeCondition(field.visibleWhen, values)) return true;
      return (
        target !== 'new' &&
        target !== null &&
        !values[field.visibleWhen.key] &&
        Boolean(target.attributes[field.key] || values[field.key])
      );
    });
  }

  isAttributeRequired(field: ProductAttributeField): boolean {
    const values = this.form.controls.attributes.getRawValue() as Record<ProductAttributeKey, string>;
    if (field.required && field.options?.length) {
      const target = this.editing();
      if (target !== 'new' && target !== null && !values[field.key]) return false;
      return true;
    }
    return Boolean(field.requiredWhen && this.matchesAttributeCondition(field.requiredWhen, values));
  }

  private syncAttributeValidators(): void {
    const fields = this.formPresentation().attributes;
    for (const key of PRODUCT_ATTRIBUTE_KEYS) {
      const control = this.form.controls.attributes.controls[key];
      const validators = [Validators.maxLength(160)];
      const field = fields.find((candidate) => candidate.key === key);
      if (field && this.isAttributeRequired(field))
        validators.push(Validators.required, Validators.pattern(/\S/));
      control.setValidators(validators);
      control.updateValueAndValidity({ emitEvent: false });
    }
  }

  private attributesForSave(
    target: Product | 'new',
    values: Record<ProductAttributeKey, string>,
  ): ProductAttributes {
    const { familyFilter, attributes: fields } = this.formPresentation();
    if (!familyFilter) return target === 'new' ? {} : (target.attributes ?? {});
    const selector = fields.find(({ options }) => options?.length)?.key;
    if (target !== 'new' && selector && !values[selector]) {
      return Object.fromEntries(
        fields.map(({ key }) => [key, values[key].trim()] as const).filter(([, value]) => value),
      );
    }
    return Object.fromEntries(
      this.visibleAttributeFields()
        .map(({ key }) => [key, values[key].trim()] as const)
        .filter(([, value]) => value),
    );
  }

  categoryOptions(target: Product | 'new' | null = null): Reference[] {
    const categories = this.categories();
    const rootCode = this.family().rootCategoryCode;
    if (!rootCode) return categories;
    const root = categories.find((category) => category.code === rootCode);
    if (!root) {
      const selectedId = target && target !== 'new' ? target.categoryId : null;
      return selectedId ? categories.filter((category) => category.id === selectedId) : [];
    }
    const ids = new Set([root.id]);
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const category of categories) {
        if (category.parentId && ids.has(category.parentId) && !ids.has(category.id)) {
          ids.add(category.id);
          expanded = true;
        }
      }
    }
    const selectedId = target && target !== 'new' ? target.categoryId : null;
    return categories.filter((category) => ids.has(category.id) || category.id === selectedId);
  }

  private familyRootCategory(): Reference | undefined {
    const rootCode = this.family().rootCategoryCode;
    return rootCode ? this.categories().find((category) => category.code === rootCode) : undefined;
  }

  isSelectedForSale(productId: string): boolean {
    return this.saleSelection().some((product) => product.id === productId);
  }

  toggleSaleSelection(product: Product): void {
    if (!product.active || !this.session.can('sales.manage') || this.busy()) return;
    const current = this.saleSelection();
    if (current.some((item) => item.id === product.id)) {
      this.error.set('');
      this.saleSelection.set(current.filter((item) => item.id !== product.id));
      return;
    }
    if (current.length >= 100) {
      this.error.set('Une vente ne peut pas contenir plus de 100 produits.');
      return;
    }
    this.error.set('');
    this.saleSelection.set([...current, product]);
  }

  clearSaleSelection(): void {
    if (this.busy()) return;
    this.saleSelection.set([]);
  }

  toggleAssignmentMode(): void {
    if (!this.session.can('inventory.manage') || this.busy()) return;
    if (this.assignmentMode() || this.assignmentSelection().length) {
      this.assignmentMode.set(false);
      this.assignmentSelection.set([]);
      return;
    }
    this.error.set('');
    this.assignmentMode.set(true);
  }

  isSelectedForAssignment(productId: string): boolean {
    return this.assignmentSelection().some((product) => product.id === productId);
  }

  toggleAssignmentSelection(product: Product): void {
    if (!this.assignmentMode() || !product.active || !this.session.can('inventory.manage') || this.busy())
      return;
    const current = this.assignmentSelection();
    if (current.some((item) => item.id === product.id)) {
      this.assignmentSelection.set(current.filter((item) => item.id !== product.id));
      return;
    }
    if (current.length >= 100) {
      this.error.set('Vous pouvez affecter jusqu’à 100 produits à la fois.');
      return;
    }
    this.error.set('');
    this.assignmentSelection.set([...current, product]);
  }

  openAssignment(): void {
    if (!this.assignmentSelection().length || !this.session.can('inventory.manage') || this.busy()) return;
    this.assignmentOpen.set(true);
    this.assignmentStoresLoading.set(true);
    this.assignmentForm.reset({ storeId: '' });
    this.storesApi
      .list(true)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.assignmentStoresLoading.set(false)),
      )
      .subscribe({
        next: (stores) => {
          const activeStores = stores.filter((store) => store.status === 'ACTIVE');
          this.assignmentStores.set(activeStores);
          if (!activeStores.length) this.error.set('Aucun magasin actif ne vous est accessible.');
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  closeAssignment(): void {
    if (this.busy()) return;
    this.assignmentOpen.set(false);
  }

  assignSelectedProducts(): void {
    const storeIdValue = this.assignmentForm.controls.storeId.value;
    const products = this.assignmentSelection();
    if (this.busy() || !this.session.can('inventory.manage') || !products.length) return;
    this.assignmentForm.markAllAsTouched();
    if (this.assignmentForm.invalid) return;
    this.busy.set(true);
    this.error.set('');
    this.inventoryApi
      .assignProducts(
        storeIdValue,
        products.map((product) => product.id),
      )
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (response: unknown) => {
          const result = isRecord(response) ? response : {};
          const assigned = typeof result['assignedCount'] === 'number' ? result['assignedCount'] : 0;
          const alreadyAssigned =
            typeof result['alreadyAssignedCount'] === 'number' ? result['alreadyAssignedCount'] : 0;
          this.success.set(
            assigned
              ? `${assigned} produit${assigned > 1 ? 's ajoutés' : ' ajouté'} au magasin. ${alreadyAssigned ? `${alreadyAssigned} déjà affecté${alreadyAssigned > 1 ? 's.' : '.'}` : ''}`
              : 'Tous les produits sélectionnés étaient déjà affectés à ce magasin.',
          );
          this.assignmentOpen.set(false);
          this.assignmentMode.set(false);
          this.assignmentSelection.set([]);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  prepareSale(): void {
    const productIds = this.saleSelection().map((product) => product.id);
    if (!productIds.length || productIds.length > 100 || !this.session.can('sales.manage')) return;
    this.saleSelection.set([]);
    void this.router.navigate(['/ventes/nouvelle'], {
      state: { catalogueProductIds: productIds },
    });
  }

  close(): void {
    if (this.busy()) return;
    this.editing.set(null);
    this.pending.set(null);
    this.selected.set(null);
    this.newPhoto.set(null);
    this.newSheet.set(null);
    this.sheetId.set(null);
    this.priceEditing.set(false);
    this.prices.set([]);
  }

  edit(product: Product | 'new'): void {
    if (this.busy() || !this.session.can('products.manage')) return;
    if (product === 'new' && this.family().rootCategoryCode && !this.familyRootCategory()) {
      this.error.set(
        'La configuration des familles de matériel est absente. Appliquez la migration du catalogue puis réessayez.',
      );
      return;
    }
    this.close();
    this.editing.set(product);
    this.form.controls.initialSalePrice.setValidators([
      ...(product === 'new' ? [Validators.required] : []),
      Validators.pattern(pricePattern),
    ]);
    this.form.controls.initialSalePrice.updateValueAndValidity({ emitEvent: false });
    this.form.controls.initialPurchasePrice.setValidators([Validators.pattern(pricePattern)]);
    this.form.controls.initialPurchasePrice.updateValueAndValidity({ emitEvent: false });
    this.form.reset(
      product === 'new'
        ? {
            name: '',
            description: '',
            attributes: this.attributeFormValue(),
            initialSalePrice: '',
            initialPurchasePrice: '',
            unit: 'PIECE',
            categoryId: this.familyRootCategory()?.id ?? '',
            brandId: '',
            isSolarPlant: false,
            storeId: '',
            stockQuantity: '',
          }
        : {
            name: product.name,
            description: product.description ?? '',
            attributes: this.attributeFormValue(product.attributes),
            initialSalePrice: '',
            initialPurchasePrice: '',
            unit: product.unit,
            categoryId: product.categoryId ?? '',
            brandId: product.brandId ?? '',
            isSolarPlant: product.isSolarPlant,
            storeId: '',
            stockQuantity: '',
          },
    );
    this.syncAttributeValidators();
    if (product === 'new' && this.session.can('inventory.manage')) this.loadStockStores();
  }

  unitOptions(): { value: string; label: string }[] {
    const target = this.editing();
    const units = unitsFor(this.formFamily());
    const current = target ? this.form.controls.unit.value : '';
    return !current || units.some((unit) => unit.value === current)
      ? units
      : [...units, { value: current, label: current }];
  }

  selectPhoto(file: File | undefined): void {
    this.error.set('');
    if (file && !isPhoto(file)) {
      this.newPhoto.set(null);
      this.error.set('Sélectionnez une image JPEG ou PNG de 2 Mo maximum.');
      return;
    }
    this.newPhoto.set(file ?? null);
  }

  selectSheet(file: File | undefined): void {
    this.error.set('');
    if (file && !isSheet(file)) {
      this.newSheet.set(null);
      this.error.set(sheetError);
      return;
    }
    this.newSheet.set(file ?? null);
  }

  private loadStockStores(): void {
    this.stockStoresLoading.set(true);
    this.storesApi
      .list(true)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.stockStoresLoading.set(false)),
      )
      .subscribe({
        next: (stores) => this.stockStores.set(stores),
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  save(): void {
    const target = this.editing();
    if (!target || this.busy() || !this.session.can('products.manage')) return;
    this.syncAttributeValidators();
    this.form.markAllAsTouched();
    const value = this.form.getRawValue();
    if (this.form.invalid) {
      this.error.set('Corrigez les champs signalés avant d’enregistrer le produit.');
      return;
    }
    const input: ProductInput = {
      name: value.name.trim(),
      description: value.description.trim() || null,
      attributes: this.attributesForSave(target, value.attributes),
      unit: value.unit.trim(),
      categoryId: value.categoryId || null,
      brandId: value.brandId || null,
      taxRegimeId: null,
      isSolarPlant: this.showSolarPlantOption() && value.isSolarPlant,
      ...(target === 'new'
        ? {
            initialSalePrice: decimalInput(value.initialSalePrice),
            ...(value.initialPurchasePrice.trim()
              ? { initialPurchasePrice: decimalInput(value.initialPurchasePrice) }
              : {}),
          }
        : {}),
    };
    const stock =
      target === 'new' && this.session.can('inventory.manage')
        ? { storeId: value.storeId, quantity: value.stockQuantity.trim() }
        : { storeId: '', quantity: '' };
    if (!stock.storeId !== !stock.quantity) {
      this.error.set('Pour le stock initial, choisissez un magasin et saisissez une quantité.');
      return;
    }
    const photo = this.newPhoto();
    const sheet = this.newSheet();
    const saved = target === 'new' ? this.api.create(input) : this.api.update(target.id, input);
    this.mutate(
      saved.pipe(switchMap((product) => this.completeProduct(product, photo, stock, sheet))),
      this.family().key === 'all' ? 'Produit enregistré.' : 'Matériel enregistré.',
      (failures) => {
        this.close();
        if (photo) this.photoVersion.update((version) => version + 1);
        this.load(1);
        this.error.set(failures.filter(Boolean).join(' '));
      },
      'product',
    );
  }

  // Le produit existe déjà à ce stade : un échec de photo ou de stock est signalé
  // sans rouvrir le formulaire, pour ne pas créer le produit une seconde fois.
  private completeProduct(
    product: Product,
    photo: File | null,
    stock: { storeId: string; quantity: string },
    sheet: File | null,
  ): Observable<string[]> {
    const step = (request: Observable<unknown>, failure: string) =>
      request.pipe(
        map(() => ''),
        catchError((error: unknown) => of(`${failure} ${errorMessage(error)}`)),
      );
    const steps: Observable<string>[] = [];
    if (photo)
      steps.push(
        step(
          this.api.upload(product.id, photo),
          'Produit enregistré, mais la photo n’a pas été envoyée : ouvrez la fiche pour l’ajouter.',
        ),
      );
    if (sheet)
      steps.push(
        step(
          this.api.uploadSheet(product.id, sheet),
          'Produit enregistré, mais le PDF n’a pas été envoyé : ouvrez la fiche du produit pour l’ajouter.',
        ),
      );
    if (stock.storeId && stock.quantity)
      steps.push(
        step(
          this.inventoryApi.adjust({
            storeId: stock.storeId,
            productId: product.id,
            direction: 'IN',
            quantity: stock.quantity,
            reason: initialStockReason,
            operationKey: crypto.randomUUID(),
          }),
          'Produit enregistré, mais le stock initial n’est pas confirmé : vérifiez-le dans la page Stocks.',
        ),
      );
    return steps.length ? forkJoin(steps) : of([]);
  }

  askStatus(product: Product): void {
    if (this.busy() || !this.session.can('products.manage')) return;
    this.close();
    this.pending.set(product);
  }

  changeStatus(): void {
    const product = this.pending();
    if (!product || !this.session.can('products.manage')) return;
    this.mutate(this.api.status(product.id, !product.active), 'Statut du produit mis à jour.', () => {
      this.close();
      this.load();
    });
  }

  detail(product: Pick<Product, 'id'>, message = ''): void {
    if (this.busy()) return;
    this.close();
    this.priceForm.reset();
    this.mutate(
      forkJoin({
        product: this.api.get(product.id),
        prices: this.api.prices(product.id),
        // La fiche produit reste consultable même si le PDF ne répond pas.
        sheetId: this.api.sheet(product.id).pipe(catchError(() => of(null))),
      }),
      message,
      (value) => {
        this.selected.set(value.product);
        this.prices.set(value.prices);
        this.sheetId.set(value.sheetId);
      },
    );
  }

  savePrice(): void {
    const product = this.selected();
    if (!product || this.busy() || !this.session.can('products.manage')) return;
    this.priceForm.markAllAsTouched();
    if (this.priceForm.invalid) {
      this.error.set('Corrigez les champs tarifaires signalés avant de continuer.');
      return;
    }
    try {
      const { salePrice, purchasePrice } = this.priceForm.getRawValue();
      const sale = decimalInput(salePrice);
      const purchase = purchasePrice.trim() ? decimalInput(purchasePrice) : undefined;
      this.mutate(
        this.api.setPrice(product.id, sale, purchase),
        'Nouveau tarif enregistré.',
        () => {
          this.priceForm.reset();
          this.detail(product, 'Nouveau tarif enregistré.');
        },
        'price',
      );
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Tarif invalide.');
    }
  }

  openPriceEditor(): void {
    if (this.busy() || !this.selected() || !this.session.can('products.manage')) return;
    this.priceForm.reset();
    this.priceEditing.set(true);
  }

  upload(file: File | undefined): void {
    const product = this.selected();
    if (!product || !file || this.busy() || !this.session.can('products.manage')) return;
    if (!isPhoto(file)) {
      this.error.set('Sélectionnez une image JPEG ou PNG de 2 Mo maximum.');
      return;
    }
    this.mutate(this.api.upload(product.id, file), 'Photo enregistrée.', () =>
      this.photoVersion.update((value) => value + 1),
    );
  }

  replaceSheet(file: File | undefined): void {
    const product = this.selected();
    if (!product || !file || this.busy() || !this.session.can('products.manage')) return;
    if (!isSheet(file)) {
      this.error.set(sheetError);
      return;
    }
    this.mutate(this.api.uploadSheet(product.id, file), 'Document PDF enregistré.', (sheet) =>
      this.sheetId.set(sheet.id),
    );
  }

  downloadSheet(): void {
    const product = this.selected();
    const sheetId = this.sheetId();
    if (!product || !sheetId) return;
    this.mutate(this.api.sheetFile(sheetId), '', (file) => saveFile(file, `document-${product.sku}.pdf`));
  }

  private mutate<T>(
    request: Observable<T>,
    message: string,
    done: (value: T) => void,
    validationScope?: 'product' | 'price',
  ): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.success.set('');
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (value) => {
        this.busy.set(false);
        this.success.set(message);
        done(value);
      },
      error: (error: unknown) => {
        this.busy.set(false);
        if (!validationScope || !this.routeValidationError(error, validationScope))
          this.error.set(errorMessage(error));
      },
    });
  }

  private routeValidationError(error: unknown, scope: 'product' | 'price'): boolean {
    const body = error instanceof HttpErrorResponse && isRecord(error.error) ? error.error : null;
    const rawMessages = body?.['message'];
    const messages = isStringArray(rawMessages)
      ? rawMessages
      : typeof rawMessages === 'string'
        ? [rawMessages]
        : [errorMessage(error)];
    const unassigned: string[] = [];
    let assigned = false;

    for (const message of messages) {
      const normalized = message.toLocaleLowerCase('fr');
      if (scope === 'product' && /catégorie, marque ou régime fiscal invalide/.test(normalized)) {
        const references = [this.form.controls.categoryId, this.form.controls.brandId].filter((control) =>
          control.value.trim(),
        );
        references.forEach((control) => this.setFieldError(control, message));
        if (references.length) {
          assigned = true;
          continue;
        }
      }

      const fields =
        scope === 'product'
          ? [
              { pattern: /nom du produit|nom/, control: this.form.controls.name },
              { pattern: /unité/, control: this.form.controls.unit },
              { pattern: /catégorie/, control: this.form.controls.categoryId },
              { pattern: /marque/, control: this.form.controls.brandId },
            ]
          : [
              { pattern: /prix de vente|saleprice/, control: this.priceForm.controls.salePrice },
              {
                pattern: /prix d’achat|prix d'achat|purchaseprice/,
                control: this.priceForm.controls.purchasePrice,
              },
            ];
      const matches = fields.filter(({ pattern }) => pattern.test(normalized));
      if (!matches.length) {
        unassigned.push(message);
        continue;
      }
      matches.forEach(({ control }) => this.setFieldError(control, message));
      assigned = true;
    }

    if (!assigned) return false;
    this.error.set(unassigned.join(' '));
    return true;
  }

  private setFieldError(control: FormControl<string>, message: string): void {
    control.setErrors({ ...(control.errors ?? {}), server: message });
    control.markAsTouched();
  }
}
