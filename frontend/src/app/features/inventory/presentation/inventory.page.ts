import { TrimZerosPipe } from '../../../shared/ui/trim-zeros.pipe';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { finalize } from 'rxjs';
import { AutoFilterSubmitDirective } from '../../../shared/ui/auto-filter-submit.directive';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { PaginationComponent } from '../../../shared/ui/pagination.component';
import { ProductThumbnailComponent } from '../../../shared/ui/product-thumbnail.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { SessionService } from '../../auth/application/session.service';
import { StoresApi } from '../../stores/infrastructure/stores.api';
import type { Store } from '../../stores/domain/store.contract';
import { ProductsApi } from '../../products/infrastructure/products.api';
import { emptyFilters, type Product } from '../../products/domain/product.contract';
import {
  adjustmentInput,
  parsePendingAdjustment,
  wholeStockInput,
  unavailable,
  type parseMovements,
  type StockAdjustment,
  type StockItem,
  type StockBalance,
  type parseStockSummary,
} from '../domain/stock.contract';
import {
  clearPending,
  pendingKey,
  readPending,
  savePending,
} from '../infrastructure/pending-stock-operation';
import { InventoryApi } from '../infrastructure/inventory.api';
import { ApplicationPreferencesService } from '../../settings/application/application-preferences.service';
import { PluralPipe } from '../../../shared/ui/plural.pipe';
import { UnitLabelPipe } from '../../../shared/ui/unit-label.pipe';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';

@Component({
  selector: 'app-inventory-page',
  imports: [
    PageHeaderComponent,
    UnitLabelPipe,
    PluralPipe,
    TrimZerosPipe,
    AutoFilterSubmitDirective,
    ReactiveFormsModule,
    FeedbackComponent,
    EmptyStateComponent,
    PaginationComponent,
    ProductThumbnailComponent,
    UiIconComponent,
    ModalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './inventory.page.html',
})
export class InventoryPage {
  private readonly api = inject(InventoryApi);
  private readonly preferences = inject(ApplicationPreferencesService);
  private readonly storesApi = inject(StoresApi);
  private readonly productsApi = inject(ProductsApi);
  private readonly destroy = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly session = inject(SessionService);
  readonly stores = signal<Store[]>([]);
  readonly selectedStore = signal('');
  readonly items = signal<StockItem[] | null>(null);
  readonly loading = signal(false);
  readonly summaryLoading = signal(false);
  readonly loadingStores = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly query = signal('');
  readonly filter = signal('ALL');
  readonly page = signal(1);
  readonly unavailable = unavailable;
  readonly formatStockQuantity = (value: string): string =>
    value.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
  readonly history = signal<ReturnType<typeof parseMovements> | null>(null);
  readonly historyOpen = signal(false);
  readonly historyLoading = signal(false);
  readonly historyError = signal('');
  readonly historyQuery = signal('');
  readonly historyDate = (value: string) =>
    new Intl.DateTimeFormat('fr-SN', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: this.preferences.timeZone(),
    }).format(new Date(value));
  readonly counters = signal<ReturnType<typeof parseStockSummary> | null>(null);
  readonly total = signal(0);
  readonly pages = signal(1);
  readonly detail = signal<{ item: StockItem; balance: StockBalance } | null>(null);
  private summaryRequest = 0;
  private summaryStoreId: string | null = null;

  applyFilters(search: string, availability: string): void {
    if (this.loading() || this.busy()) return;
    this.query.set(search.trim());
    this.filter.set(availability);
    this.load(1);
  }

  showBalance(item: StockItem): void {
    if (this.busy() || this.loading() || this.editing()) return;
    this.busy.set(true);
    this.error.set('');
    this.api
      .balance(item.storeId, item.productId)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (balance) => this.detail.set({ item, balance }),
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
  readonly editing = signal(false);
  readonly pending = signal<StockAdjustment | null>(null);
  readonly productResults = signal<Product[]>([]);
  readonly productLoading = signal(false);
  readonly chosen = signal<{ id: string; name: string; sku: string } | null>(null);
  readonly formErrors = signal({ product: '', direction: '', quantity: '', reason: '' });
  readonly form = new FormGroup({
    direction: new FormControl<'IN' | 'OUT'>('IN', { nonNullable: true }),
    quantity: new FormControl('', { nonNullable: true }),
    reason: new FormControl('', { nonNullable: true }),
  });

  constructor() {
    this.loadStores();
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      const requested = params.get('storeId');
      if (requested && requested !== this.selectedStore() && this.stores().length)
        this.selectStore(requested);
    });
  }

  loadStores(): void {
    if (this.loadingStores()) return;
    this.loadingStores.set(true);
    this.error.set('');
    this.storesApi
      .list()
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loadingStores.set(false)),
      )
      .subscribe({
        next: (stores) => {
          this.stores.set(stores.filter((store) => store.status === 'ACTIVE'));
          this.restoreAdjustment();
          if (!this.editing()) {
            const requestedStore = this.route.snapshot.queryParamMap.get('storeId') ?? '';
            const selected = this.stores().some((store) => store.id === requestedStore)
              ? requestedStore
              : (this.stores()[0]?.id ?? '');
            this.selectStore(selected);
          }
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  private adjustmentKey(): string {
    const actor = this.session.user()?.id;
    if (!actor) throw new Error('Session indisponible.');
    return pendingKey(actor, 'adjustment');
  }

  private restoreAdjustment(): void {
    if (!this.session.can('inventory.manage')) return;
    try {
      const command = readPending(this.adjustmentKey(), parsePendingAdjustment);
      if (!command) return;
      if (!this.stores().some((store) => store.id === command.storeId)) {
        this.error.set(
          'Un ajustement est en attente dans un magasin désormais inaccessible. Contactez un administrateur.',
        );
        return;
      }
      this.selectedStore.set(command.storeId);
      this.load(1);
      this.chosen.set({ id: command.productId, name: 'Ajustement à reprendre', sku: command.productId });
      this.form.reset({ direction: command.direction, quantity: command.quantity, reason: command.reason });
      this.form.disable();
      this.pending.set(command);
      this.attempted.set(true);
      this.editing.set(true);
      this.success.set(
        'Opération précédente retrouvée. Vérifiez-la ou réessayez : elle ne sera pas enregistrée deux fois.',
      );
      this.productsApi
        .get(command.productId)
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe({
          next: (product) => {
            if (this.pending()?.operationKey === command.operationKey) this.chosen.set(product);
          },
          error: () => undefined,
        });
    } catch {
      this.error.set(
        'Impossible de restaurer l’ajustement conservé. Vérifiez le journal avant une nouvelle écriture.',
      );
    }
  }

  selectStore(id: string): void {
    if (this.loading() || this.busy() || this.editing() || this.historyLoading()) return;
    if (id && !this.stores().some((store) => store.id === id)) return;
    this.selectedStore.set(id);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { storeId: id || null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    this.items.set(null);
    this.counters.set(null);
    this.total.set(0);
    this.pages.set(1);
    this.detail.set(null);
    this.historyOpen.set(false);
    this.history.set(null);
    this.page.set(1);
    this.load(1, true);
  }

  load(page = this.page(), refreshSummary = false): void {
    if (this.loading() || this.busy()) return;
    const id = this.selectedStore();
    if (!id) {
      this.items.set(null);
      this.counters.set(null);
      return;
    }
    this.loading.set(true);
    this.error.set('');
    const currentSummary = this.counters();
    this.api
      .search(id, page, this.query(), this.filter())
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (result) => {
          if (this.selectedStore() !== id) return;
          this.items.set(result.items);
          this.total.set(result.total);
          this.pages.set(result.pages || 1);
          this.page.set(result.page);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });

    if (refreshSummary || currentSummary === null) {
      if (!refreshSummary && this.summaryLoading() && this.summaryStoreId === id) return;
      const request = ++this.summaryRequest;
      this.summaryStoreId = id;
      this.summaryLoading.set(true);
      this.api
        .summary(id)
        .pipe(
          takeUntilDestroyed(this.destroy),
          finalize(() => {
            if (request === this.summaryRequest) {
              this.summaryLoading.set(false);
              this.summaryStoreId = null;
            }
          }),
        )
        .subscribe({
          next: (summary) => {
            if (request === this.summaryRequest && this.selectedStore() === id) this.counters.set(summary);
          },
          error: (error: unknown) => {
            if (request === this.summaryRequest && this.selectedStore() === id)
              this.error.set(errorMessage(error));
          },
        });
    }
  }

  toggleHistory(): void {
    this.historyOpen.update((open) => !open);
    if (this.historyOpen()) this.loadHistory(1);
  }

  searchHistory(search: string): void {
    this.historyQuery.set(search.trim());
    this.loadHistory(1);
  }

  loadHistory(page: number): void {
    const id = this.selectedStore();
    if (!id || this.historyLoading() || page < 1) return;
    this.historyLoading.set(true);
    this.historyError.set('');
    this.api
      .movements(id, page, this.historyQuery())
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.historyLoading.set(false)),
      )
      .subscribe({
        next: (result) => {
          if (this.selectedStore() === id) this.history.set(result);
        },
        error: (error: unknown) => this.historyError.set(errorMessage(error)),
      });
  }

  openAdjustment(row?: StockItem): void {
    if (
      this.busy() ||
      this.editing() ||
      !this.selectedStore() ||
      !this.session.can('inventory.manage') ||
      (!row && !this.session.can('products.read'))
    )
      return;
    this.error.set('');
    this.success.set('');
    this.detail.set(null);
    this.form.reset();
    this.form.enable();
    this.formErrors.set({ product: '', direction: '', quantity: '', reason: '' });
    this.pending.set(null);
    this.chosen.set(row ? { id: row.productId, name: row.name, sku: row.sku } : null);
    this.productResults.set([]);
    this.editing.set(true);
  }

  searchProducts(term: string): void {
    if (this.productLoading() || this.pending() || !this.editing()) return;
    this.productLoading.set(true);
    this.productsApi
      .search(1, { ...emptyFilters, active: 'true', search: term.trim() })
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.productLoading.set(false)),
      )
      .subscribe({
        next: (result) => {
          if (this.editing() && !this.pending()) this.productResults.set(result.items);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  choose(product: Product): void {
    if (!this.pending()) {
      this.chosen.set(product);
      this.formErrors.update((errors) => ({ ...errors, product: '' }));
    }
  }

  prepare(): void {
    if (this.pending() || this.busy() || !this.editing() || !this.session.can('inventory.manage')) return;
    const product = this.chosen();
    const values = this.form.getRawValue();
    const errors = { product: '', direction: '', quantity: '', reason: '' };
    if (!product) {
      errors.product = 'Sélectionnez un produit avant de poursuivre.';
    }
    if (values.direction !== 'IN' && values.direction !== 'OUT')
      errors.direction = 'Choisissez une entrée ou une sortie de stock.';
    try {
      wholeStockInput(values.quantity);
    } catch {
      errors.quantity = 'Saisissez une quantité entière strictement positive.';
    }
    const reason = values.reason.trim();
    if (reason.length < 5 || reason.length > 500)
      errors.reason = 'La justification doit contenir entre 5 et 500 caractères.';
    this.formErrors.set(errors);
    if (!product || Object.values(errors).some(Boolean)) return;
    try {
      this.pending.set(
        adjustmentInput({
          ...values,
          storeId: this.selectedStore(),
          productId: product.id,
          operationKey: crypto.randomUUID(),
        }),
      );
      this.form.disable();
      this.error.set('');
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Ajustement invalide.');
    }
  }

  readonly attempted = signal(false);

  cancel(): void {
    if (this.busy()) return;
    if (
      this.attempted() &&
      !window.confirm(
        'Le résultat de cette opération doit être vérifié avant de créer un nouvel ajustement. Abandonner cette tentative ?',
      )
    )
      return;
    if (this.attempted()) {
      try {
        clearPending(this.adjustmentKey());
      } catch {
        this.error.set('Impossible de supprimer la tentative conservée.');
        return;
      }
    }
    this.resetAdjustment();
    this.load(this.page(), true);
  }

  private resetAdjustment(): void {
    this.pending.set(null);
    this.attempted.set(false);
    this.editing.set(false);
    this.chosen.set(null);
    this.form.reset();
    this.form.enable();
    this.formErrors.set({ product: '', direction: '', quantity: '', reason: '' });
    this.productResults.set([]);
  }

  submit(): void {
    const pending = this.pending();
    if (!pending || this.busy() || !this.session.can('inventory.manage')) return;
    let key: string;
    try {
      key = this.adjustmentKey();
      savePending(key, pending);
    } catch {
      this.error.set('Impossible de préparer l’ajustement sur cet appareil. Rien n’a été envoyé.');
      return;
    }
    this.attempted.set(true);
    this.busy.set(true);
    this.error.set('');
    this.api
      .adjust(pending)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: () => {
          this.busy.set(false);
          try {
            clearPending(key);
          } catch {
            this.error.set('Ajustement enregistré. Rechargez la page avant d’en saisir un autre.');
            return;
          }
          this.resetAdjustment();
          this.success.set('Ajustement de stock enregistré.');
          this.load(this.page(), true);
          if (this.historyOpen()) this.loadHistory(1);
        },
        error: (error: unknown) => {
          const message = errorMessage(error);
          if (
            error instanceof HttpErrorResponse &&
            error.status === 409 &&
            /stock|quantit|réservation/i.test(message)
          ) {
            try {
              clearPending(key);
              this.pending.set(null);
              this.attempted.set(false);
              this.form.enable();
              this.formErrors.update((errors) => ({ ...errors, quantity: message }));
              this.error.set('');
              return;
            } catch {
              this.error.set('La quantité a été refusée. Rechargez la page avant de la corriger.');
              return;
            }
          }
          this.error.set(message);
        },
      });
  }
}
