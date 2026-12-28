import { TrimZerosPipe, trimZeros } from '../../../shared/ui/trim-zeros.pipe';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { finalize, type Observable } from 'rxjs';
import { AutoFilterSubmitDirective } from '../../../shared/ui/auto-filter-submit.directive';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { PaginationComponent } from '../../../shared/ui/pagination.component';
import { StatusBadgeComponent } from '../../../shared/ui/status-badge.component';
import { ConfirmComponent } from '../../../shared/ui/confirm.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import { StoresApi } from '../../stores/infrastructure/stores.api';
import type { Store } from '../../stores/domain/store.contract';
import { InventoryApi } from '../infrastructure/inventory.api';
import {
  clearPending,
  pendingKey,
  readPending,
  savePending,
} from '../infrastructure/pending-stock-operation';
import { StockWorkflowsApi } from '../infrastructure/stock-workflows.api';
import { ApplicationPreferencesService } from '../../settings/application/application-preferences.service';
import {
  isZero,
  quantityExceedsAvailable,
  quantityInput,
  wholeQuantityInput,
  type StockItem,
} from '../domain/stock.contract';
import {
  labels,
  parsePendingReceipt,
  type Transfer,
  type CountSession,
  type TransferInput,
  type ReceiptInput,
  type CountInput,
  type parseTransfer,
  type parseCount,
} from '../domain/workflow.contract';
import { PluralPipe } from '../../../shared/ui/plural.pipe';
import { UnitLabelPipe } from '../../../shared/ui/unit-label.pipe';
import { unitLabel } from '../../../shared/ui/unit-label.pipe';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';

@Component({
  selector: 'app-stock-workflows-page',
  imports: [
    PageHeaderComponent,
    UnitLabelPipe,
    PluralPipe,
    TrimZerosPipe,
    AutoFilterSubmitDirective,
    FeedbackComponent,
    PaginationComponent,
    StatusBadgeComponent,
    ConfirmComponent,
    ModalComponent,
    UiIconComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './stock-workflows.page.html',
})
export class StockWorkflowsPage {
  private readonly api = inject(StockWorkflowsApi);
  private readonly preferences = inject(ApplicationPreferencesService);
  private readonly storesApi = inject(StoresApi);
  private readonly inventory = inject(InventoryApi);
  private readonly destroy = inject(DestroyRef);
  readonly session = inject(SessionService);
  readonly mode = inject(ActivatedRoute).snapshot.data['mode'] === 'counts' ? 'counts' : 'transfers';
  readonly stores = signal<Store[]>([]);
  readonly store = signal('');
  readonly busy = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly search = signal('');
  readonly page = signal(1);
  readonly pages = signal(1);
  readonly total = signal(0);
  readonly transfers = signal<ReturnType<typeof parseTransfer>[]>([]);
  readonly counts = signal<ReturnType<typeof parseCount>[]>([]);
  readonly transfer = signal<Transfer | null>(null);
  readonly count = signal<CountSession | null>(null);
  readonly transferDetailTab = signal<'products' | 'history'>('products');
  readonly transferPage = signal(1);
  readonly transferPages = computed(() => Math.max(1, Math.ceil((this.transfer()?.lines.length ?? 0) / 20)));
  readonly visibleTransferLines = computed(() => {
    const lines = this.transfer()?.lines ?? [];
    const start = (this.transferPage() - 1) * 20;
    return lines.slice(start, start + 20);
  });
  readonly transferEventPage = signal(1);
  readonly transferEventPages = computed(() => Math.max(1, this.transfer()?.eventPagination.pages ?? 1));
  readonly visibleTransferEvents = computed(() => this.transfer()?.events ?? []);
  readonly countPage = signal(1);
  readonly countPages = computed(() => this.count()?.linePages ?? 1);
  readonly visibleCountLines = computed(() => this.count()?.lines ?? []);
  readonly countLinesLoading = signal(false);
  readonly exportingCount = signal<{ id: string; format: 'pdf' | 'xlsx' } | null>(null);
  readonly editing = signal(false);
  readonly availableProducts = signal<StockItem[]>([]);
  readonly availableProductsLoading = signal(false);
  readonly availableProductPage = signal(1);
  readonly availableProductPages = signal(1);
  readonly availableProductTotal = signal(0);
  readonly routeReversed = signal(false);
  readonly routeNotice = signal('');
  private availableProductRequest = 0;
  readonly origin = signal('');
  readonly destination = signal('');
  readonly destinationError = signal('');
  readonly productError = signal('');
  readonly lineErrors = signal<Record<string, string>>({});
  readonly lines = signal<
    { productId: string; name: string; sku: string; unit: string; available: string; quantity: string }[]
  >([]);
  readonly number = signal('');
  readonly draft = signal<TransferInput | null>(null);
  readonly receipt = signal<ReceiptInput | null>(null);
  readonly receiptFormOpen = signal(false);
  readonly receiptFields = signal<Record<string, { received: string; damaged: string; missing: string }>>({});
  readonly counted = signal<Record<string, { counted: string; reason: string }>>({});
  readonly confirmation = signal<'approve' | 'ship' | 'cancel' | 'validate' | 'start' | null>(null);
  readonly labels = labels;
  readonly date = (value: string) =>
    new Intl.DateTimeFormat('fr-SN', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: this.preferences.timeZone(),
    }).format(new Date(value));
  readonly costDate = (value: string) =>
    new Intl.DateTimeFormat('fr-SN', {
      dateStyle: 'short',
      timeZone: this.preferences.timeZone(),
    }).format(new Date(value));
  readonly money = (value: string | null, maximumFractionDigits = 2) => {
    if (value === null) return 'Non valorisé';
    const [whole = '0', rawFraction = ''] = value.split('.');
    const fraction = rawFraction.slice(0, maximumFractionDigits).replace(/0+$/, '').padEnd(2, '0');
    const groupedWhole = new Intl.NumberFormat('fr-SN', { maximumFractionDigits: 0 }).format(BigInt(whole));
    return `${groupedWhole}${fraction ? `,${fraction}` : ''} FCFA`;
  };
  readonly costSourceLabel = (source: string | null) =>
    ({
      PERIOD_CMP: 'Coût moyen de la période',
      CURRENT_CMP: 'Coût moyen actualisé',
      OPENING_IMPORT: 'Import initial',
    })[source ?? ''] ?? 'Non valorisé';
  readonly countReady = computed(() => {
    const target = this.count();
    const fields = this.counted();
    return (
      !!target?.totalLines &&
      target.countedLines === target.totalLines &&
      target.lines.every((line) => {
        const field = fields[line.productId];
        return (
          !!field &&
          line.counted !== null &&
          this.sameQuantity(field.counted, line.counted) &&
          field.reason.trim() === line.reason
        );
      })
    );
  });
  private sameQuantity(left: string, right: string): boolean {
    try {
      const normalized = (value: string) => {
        const quantity = quantityInput(value);
        return quantity.includes('.') ? quantity.replace(/0+$/, '').replace(/\.$/, '') : quantity;
      };
      return normalized(left) === normalized(right);
    } catch {
      return false;
    }
  }
  private countFields(lines: CountSession['lines']): Record<string, { counted: string; reason: string }> {
    return Object.fromEntries(
      lines.map((line) => [line.productId, { counted: line.counted ?? '', reason: line.reason }]),
    );
  }
  readonly manageable = computed(() => this.session.can('inventory.manage'));
  readonly activeStores = computed(() => this.stores().filter((store) => store.status === 'ACTIVE'));
  readonly selectedActive = computed(() => this.activeStores().some((store) => store.id === this.store()));
  readonly originStoreName = computed(
    () => this.stores().find((store) => store.id === this.origin())?.name ?? 'Magasin source',
  );
  readonly title = this.mode === 'counts' ? 'Inventaires physiques' : 'Transferts de stock';
  readonly canOrigin = computed(() =>
    this.stores().some((store) => store.id === this.transfer()?.originId && store.status === 'ACTIVE'),
  );
  readonly canDestination = computed(() =>
    this.stores().some((store) => store.id === this.transfer()?.destinationId && store.status === 'ACTIVE'),
  );

  constructor() {
    this.loading.set(true);
    this.storesApi
      .list()
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (stores) => {
          this.stores.set(
            this.mode === 'transfers' ? stores : stores.filter((store) => store.status === 'ACTIVE'),
          );
          this.store.set(this.stores()[0]?.id ?? '');
          this.loading.set(false);
          this.load(1);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  changeStore(id: string): void {
    if (this.busy() || this.loading() || !this.stores().some((store) => store.id === id)) return;
    this.close();
    this.store.set(id);
    this.load(1);
  }
  filter(search: string): void {
    this.search.set(search.trim());
    this.load(1);
  }
  load(page = this.page()): void {
    if (this.loading() || this.busy() || !this.store()) return;
    this.loading.set(true);
    this.error.set('');
    const done = (value: { page: number; pages: number; total: number }) => {
      this.page.set(value.page);
      this.pages.set(value.pages || 1);
      this.total.set(value.total);
    };
    if (this.mode === 'transfers') {
      this.api
        .transfers(this.store(), page, this.search())
        .pipe(
          takeUntilDestroyed(this.destroy),
          finalize(() => this.loading.set(false)),
        )
        .subscribe({
          next: (value) => {
            this.transfers.set(value.items);
            done(value);
          },
          error: (error: unknown) => this.error.set(errorMessage(error)),
        });
    } else {
      this.api
        .counts(this.store(), page, this.search())
        .pipe(
          takeUntilDestroyed(this.destroy),
          finalize(() => this.loading.set(false)),
        )
        .subscribe({
          next: (value) => {
            this.counts.set(value.items);
            done(value);
          },
          error: (error: unknown) => this.error.set(errorMessage(error)),
        });
    }
  }
  close(): void {
    if (this.busy()) return;
    this.transfer.set(null);
    this.count.set(null);
    this.editing.set(false);
    this.confirmation.set(null);
    this.draft.set(null);
    this.receipt.set(null);
    this.receiptFormOpen.set(false);
    this.receiptFields.set({});
    this.counted.set({});
    this.transferPage.set(1);
    this.transferEventPage.set(1);
    this.countPage.set(1);
    this.transferDetailTab.set('products');
    this.availableProductRequest++;
    this.availableProductsLoading.set(false);
    this.availableProducts.set([]);
    this.availableProductPage.set(1);
    this.availableProductPages.set(1);
    this.availableProductTotal.set(0);
    this.origin.set('');
    this.destination.set('');
    this.destinationError.set('');
    this.productError.set('');
    this.lineErrors.set({});
    this.routeReversed.set(false);
    this.routeNotice.set('');
  }
  open(id: string, message = '', reload = false): void {
    if (this.busy()) return;
    this.close();
    if (this.mode === 'transfers')
      this.run(this.api.transferDetail(id), message, (value) => {
        this.transfer.set(value);
        this.transferEventPage.set(value.eventPagination.page);
        this.restoreReceipt(value.id);
        if (reload) this.load(1);
      });
    else
      this.run(this.api.countDetail(id, 1), message, (value) => {
        this.count.set(value);
        this.countPage.set(value.linePage);
        this.counted.set(this.countFields(value.lines));
        if (reload) this.load(1);
      });
  }
  downloadCount(format: 'pdf' | 'xlsx', countId = this.count()?.id): void {
    if (!countId || this.busy() || this.exportingCount()) return;
    this.exportingCount.set({ id: countId, format });
    this.error.set('');
    this.api
      .exportCount(countId, format)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.exportingCount.set(null)),
      )
      .subscribe({
        next: (blob) => {
          if (!blob.size) {
            this.error.set('Le fichier reçu est vide. Réessayez le téléchargement.');
            return;
          }
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = `inventaire-${countId.slice(0, 8)}.${format}`;
          anchor.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
  loadTransferEventPage(page: number): void {
    const target = this.transfer();
    if (
      !target ||
      this.busy() ||
      page < 1 ||
      page > this.transferEventPages() ||
      page === this.transferEventPage()
    )
      return;
    this.run(this.api.transferDetail(target.id, page), '', (updated) => {
      if (this.transfer()?.id !== target.id) return;
      this.transfer.set(updated);
      this.transferEventPage.set(updated.eventPagination.page);
    });
  }
  create(): void {
    if (this.busy() || this.loading() || !this.manageable() || !this.selectedActive()) return;
    this.close();
    this.error.set('');
    this.success.set('');
    if (this.mode === 'counts') {
      this.confirmation.set('start');
      return;
    }
    this.number.set('TR-' + crypto.randomUUID().slice(0, 12).toUpperCase());
    this.origin.set(this.store());
    this.destination.set('');
    this.destinationError.set('');
    this.productError.set('');
    this.lineErrors.set({});
    this.routeReversed.set(false);
    this.routeNotice.set('');
    this.lines.set([]);
    this.editing.set(true);
    this.loadAvailableProducts(1);
  }

  loadAvailableProducts(page = 1): void {
    const originId = this.origin();
    if (!originId || !this.editing() || this.draft() || this.busy()) return;
    const request = ++this.availableProductRequest;
    this.availableProductsLoading.set(true);
    this.error.set('');
    this.inventory
      .search(originId, page, '', 'AVAILABLE')
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          if (request === this.availableProductRequest) this.availableProductsLoading.set(false);
        }),
      )
      .subscribe({
        next: (result) => {
          if (request === this.availableProductRequest && this.editing() && this.origin() === originId) {
            this.availableProducts.set(result.items);
            this.availableProductPage.set(result.page);
            this.availableProductPages.set(result.pages || 1);
            this.availableProductTotal.set(result.total);
          }
        },
        error: (error: unknown) => {
          if (request === this.availableProductRequest) this.error.set(errorMessage(error));
        },
      });
  }

  addStockProduct(item: StockItem): void {
    if (this.draft() || this.busy() || this.lines().length >= 100) return;
    if (this.lines().some((line) => line.productId === item.productId)) return;
    this.lines.update((lines) => [
      ...lines,
      {
        productId: item.productId,
        name: item.name,
        sku: item.sku,
        unit: item.unit,
        available: item.available,
        quantity: '',
      },
    ]);
    this.productError.set('');
    this.routeNotice.set('');
  }
  isProductSelected(productId: string): boolean {
    return this.lines().some((line) => line.productId === productId);
  }
  toggleStockProduct(item: StockItem, selected: boolean): void {
    if (selected) this.addStockProduct(item);
    else {
      const index = this.lines().findIndex((line) => line.productId === item.productId);
      if (index >= 0) this.removeLine(index);
    }
  }
  reverseRoute(): void {
    if (this.draft() || this.busy()) return;
    const destinationId = this.destination();
    if (!destinationId) {
      this.destinationError.set('Choisissez d’abord un magasin destinataire pour inverser le trajet.');
      return;
    }
    const previousOrigin = this.origin();
    this.origin.set(destinationId);
    this.destination.set(previousOrigin);
    this.routeReversed.update((reversed) => !reversed);
    this.destinationError.set('');
    const hadSelectedProducts = this.lines().length > 0;
    this.lines.set([]);
    this.lineErrors.set({});
    this.productError.set('');
    this.availableProducts.set([]);
    this.availableProductPage.set(1);
    this.availableProductPages.set(1);
    this.availableProductTotal.set(0);
    this.routeNotice.set(
      hadSelectedProducts
        ? 'Trajet inversé. La sélection a été réinitialisée : choisissez les produits disponibles dans le nouveau magasin source.'
        : 'Trajet inversé. La liste affiche maintenant les produits disponibles dans le nouveau magasin source.',
    );
    this.loadAvailableProducts(1);
  }
  changeDestination(id: string): void {
    this.destination.set(id);
    this.destinationError.set('');
  }
  removeLine(index: number): void {
    if (!this.draft() && !this.busy() && index >= 0 && index < this.lines().length) {
      const productId = this.lines()[index]?.productId;
      this.lines.update((lines) => lines.filter((_, i) => i !== index));
      if (productId)
        this.lineErrors.update((errors) => {
          const next = { ...errors };
          delete next[productId];
          return next;
        });
    }
  }
  changeLine(index: number, value: string): void {
    if (!this.draft()) {
      const productId = this.lines()[index]?.productId;
      this.lines.update((lines) =>
        lines.map((line, i) => (i === index ? { ...line, quantity: value } : line)),
      );
      if (productId) this.lineErrors.update((errors) => ({ ...errors, [productId]: '' }));
    }
  }
  saveTransfer(): void {
    if (this.busy() || !this.manageable()) return;
    try {
      if (!this.draft()) {
        const destinationId = this.destination();
        const destinationValid =
          !!destinationId &&
          destinationId !== this.origin() &&
          this.activeStores().some((store) => store.id === destinationId);
        this.destinationError.set(
          destinationValid ? '' : 'Choisissez un magasin destinataire actif, différent du magasin source.',
        );
        this.productError.set(this.lines().length ? '' : 'Ajoutez au moins un produit à transférer.');
        const errors: Record<string, string> = {};
        const lines = this.lines().flatMap((line) => {
          try {
            const quantity = wholeQuantityInput(line.quantity, true);
            if (quantityExceedsAvailable(quantity, line.available)) {
              errors[line.productId] =
                `La quantité dépasse le stock disponible (${trimZeros(line.available)} ${unitLabel(line.unit, line.available)}).`;
              return [];
            }
            return [{ productId: line.productId, quantity }];
          } catch {
            errors[line.productId] = 'Saisissez une quantité entière supérieure à zéro.';
            return [];
          }
        });
        this.lineErrors.set(errors);
        if (!destinationValid || !this.lines().length || Object.keys(errors).length) return;
        if (this.lines().length > 100) {
          this.productError.set('Un transfert est limité à 100 produits.');
          return;
        }
        if (new Set(lines.map((line) => line.productId)).size !== lines.length) {
          this.productError.set('Chaque produit ne peut apparaître qu’une seule fois.');
          return;
        }
        this.draft.set({
          number: this.number(),
          originId: this.origin(),
          destinationId: this.destination(),
          lines,
        });
      }
      const input = this.draft();
      if (input)
        this.run(
          this.api.createTransfer(input),
          'Transfert créé.',
          (id) => {
            this.open(id, 'Transfert créé.', true);
          },
          (error) => {
            const message = errorMessage(error);
            const line = this.lines().find((item) => message.includes(item.sku));
            if (
              error instanceof HttpErrorResponse &&
              error.status === 409 &&
              message.startsWith('Stock insuffisant') &&
              line
            ) {
              this.draft.set(null);
              this.lineErrors.update((errors) => ({ ...errors, [line.productId]: message }));
              this.error.set('');
              return;
            }
            this.error.set(message);
          },
        );
    } catch (error: unknown) {
      this.validationError(error);
    }
  }
  private receiptKey(id: string): string {
    const actor = this.session.user()?.id;
    if (!actor) throw new Error('Session indisponible.');
    return pendingKey(actor, 'receipt', id);
  }

  private restoreReceipt(id: string): void {
    if (!this.manageable() || !this.canDestination()) return;
    try {
      const pending = readPending(this.receiptKey(id), parsePendingReceipt);
      if (!pending) return;
      this.receipt.set(pending);
      this.receiptFields.set(
        Object.fromEntries(
          pending.lines.map((line) => [
            line.lineId,
            { received: line.received, damaged: line.damaged, missing: line.missing },
          ]),
        ),
      );
      this.success.set(
        'Une réception précédente est à vérifier. Réessayez : elle ne sera pas enregistrée deux fois.',
      );
    } catch {
      this.error.set('Réception conservée illisible. Vérifiez l’historique avant une nouvelle saisie.');
    }
  }

  discardReceipt(): void {
    const target = this.transfer();
    if (!target || this.busy() || !this.receipt()) return;
    if (
      !window.confirm(
        'Vérifiez que cette réception n’a pas déjà été enregistrée. Abandonner la tentative locale ?',
      )
    )
      return;
    try {
      clearPending(this.receiptKey(target.id));
      this.receipt.set(null);
      this.open(target.id);
    } catch {
      this.error.set('Impossible de supprimer la tentative conservée.');
    }
  }

  updateReceipt(id: string, key: 'received' | 'damaged' | 'missing', value: string): void {
    if (this.receipt()) return;
    this.receiptFields.update((fields) => ({
      ...fields,
      [id]: { ...(fields[id] ?? { received: '0', damaged: '0', missing: '0' }), [key]: value },
    }));
  }
  receive(finalizeReceipt: boolean): void {
    const target = this.transfer();
    if (
      !target ||
      this.busy() ||
      !this.manageable() ||
      !this.canDestination() ||
      (target.status !== 'SHIPPED' && !this.receipt())
    )
      return;
    try {
      if (!this.receipt()) {
        const lines = target.lines
          .map((line) => {
            const field = this.receiptFields()[line.id] ?? { received: '0', damaged: '0', missing: '0' };
            return {
              lineId: line.id,
              received: wholeQuantityInput(field.received || '0'),
              damaged: wholeQuantityInput(field.damaged || '0'),
              missing: wholeQuantityInput(field.missing || '0'),
            };
          })
          .filter((line) => ![line.received, line.damaged, line.missing].every(isZero));
        if (!lines.length) throw new Error('Saisissez au moins une quantité non nulle.');
        this.receipt.set({ operationKey: crypto.randomUUID(), finalize: finalizeReceipt, lines });
      }
      const input = this.receipt();
      if (input) {
        const key = this.receiptKey(target.id);
        savePending(key, input);
        this.receiptFormOpen.set(false);
        this.transferPage.set(1);
        this.run(this.api.receive(target.id, input), 'Réception enregistrée.', () => {
          try {
            clearPending(key);
          } catch {
            this.error.set('Réception enregistrée ; reprise locale non supprimée.');
            return;
          }
          this.open(target.id, 'Réception enregistrée.', true);
        });
      }
    } catch (error: unknown) {
      this.validationError(error);
    }
  }
  updateCount(id: string, key: 'counted' | 'reason', value: string): void {
    this.counted.update((fields) => ({
      ...fields,
      [id]: { ...(fields[id] ?? { counted: '', reason: '' }), [key]: value },
    }));
  }
  recordLine(id: string): void {
    const target = this.count();
    if (!target || this.busy() || !this.manageable() || target.status !== 'DRAFT') return;
    try {
      const value = this.counted()[id];
      if (!value) throw new Error('Saisissez la quantité comptée.');
      const line: CountInput = {
        productId: id,
        counted: wholeQuantityInput(value.counted),
        ...(value.reason.trim() ? { reason: value.reason.trim() } : {}),
      };
      this.run(this.api.record(target.id, [line]), 'Comptage enregistré.', () => {
        this.refreshCountPage(this.countPage(), id);
      });
    } catch (error: unknown) {
      this.validationError(error);
    }
  }
  changeCountPage(page: number): void {
    const target = this.count();
    if (!target || page < 1 || page > target.linePages || page === this.countPage()) return;
    const hasUnsavedChanges = target.lines.some((line) => {
      const field = this.counted()[line.productId];
      if (!field) return true;
      const quantityChanged =
        line.counted === null ? field.counted.trim() !== '' : !this.sameQuantity(field.counted, line.counted);
      return quantityChanged || field.reason.trim() !== line.reason;
    });
    if (hasUnsavedChanges) {
      this.error.set('Enregistrez les modifications de cette page avant de changer de page.');
      return;
    }
    this.refreshCountPage(page);
  }
  private refreshCountPage(page: number, savedProductId?: string): void {
    const target = this.count();
    if (!target || this.countLinesLoading() || this.busy()) return;
    const previousFields = this.counted();
    this.countLinesLoading.set(true);
    this.busy.set(true);
    this.error.set('');
    this.api
      .countDetail(target.id, page)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          this.countLinesLoading.set(false);
          this.busy.set(false);
        }),
      )
      .subscribe({
        next: (updated) => {
          this.count.set(updated);
          this.countPage.set(updated.linePage);
          const persisted = this.countFields(updated.lines);
          for (const line of updated.lines) {
            const previous = previousFields[line.productId];
            if (line.productId !== savedProductId && previous) persisted[line.productId] = previous;
          }
          this.counted.set(persisted);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
  confirm(): void {
    const action = this.confirmation();
    if (!action || this.busy() || !this.manageable()) return;
    this.confirmation.set(null);
    if (action === 'start') {
      this.run(this.api.startCount(this.store()), 'Inventaire ouvert.', (id) => {
        this.load(1);
        this.open(id, 'Inventaire ouvert.');
      });
      return;
    }
    const transfer = this.transfer(),
      count = this.count();
    if (transfer && this.canOrigin() && action !== 'validate') {
      this.run(this.api.transferAction(transfer.id, action), 'Transfert mis à jour.', () => {
        this.open(transfer.id, 'Transfert mis à jour.', true);
      });
    } else if (count && (action === 'validate' || action === 'cancel')) {
      if (action === 'validate' && !this.countReady()) {
        this.confirmation.set(null);
        this.error.set('Enregistrez toutes les quantités et justifications avant de valider.');
        return;
      }
      this.run(this.api.countAction(count.id, action), 'Inventaire mis à jour.', () => {
        this.open(count.id, 'Inventaire mis à jour.', true);
      });
    }
  }
  private validationError(error: unknown): void {
    this.error.set(error instanceof Error ? error.message : 'Données invalides.');
  }
  private run<T>(
    request: Observable<T>,
    message: string,
    done: (value: T) => void,
    onError?: (error: unknown) => void,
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
        if (onError) onError(error);
        else this.error.set(errorMessage(error));
      },
    });
  }
}
