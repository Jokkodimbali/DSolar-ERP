import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { finalize, type Observable } from 'rxjs';
import { AutoFilterSubmitDirective } from '../../../shared/ui/auto-filter-submit.directive';
import { DebouncedSearchDirective } from '../../../shared/ui/debounced-search.directive';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { PaginationComponent } from '../../../shared/ui/pagination.component';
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

@Component({
  selector: 'app-stock-workflows-page',
  imports: [
    AutoFilterSubmitDirective,
    DebouncedSearchDirective,
    FeedbackComponent,
    PaginationComponent,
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
  readonly transferEventPages = computed(() =>
    Math.max(1, Math.ceil((this.transfer()?.events.length ?? 0) / 20)),
  );
  readonly visibleTransferEvents = computed(() => {
    const events = this.transfer()?.events ?? [];
    const start = (this.transferEventPage() - 1) * 20;
    return events.slice(start, start + 20);
  });
  readonly countPage = signal(1);
  readonly countPages = computed(() => this.count()?.linePages ?? 1);
  readonly visibleCountLines = computed(() => this.count()?.lines ?? []);
  readonly countLinesLoading = signal(false);
  readonly editing = signal(false);
  readonly productSearch = signal('');
  readonly productSearchResults = signal<StockItem[]>([]);
  readonly productSearchLoading = signal(false);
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
  readonly selectedStoreName = computed(
    () => this.stores().find((store) => store.id === this.store())?.name ?? 'Magasin source',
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
          error: (error: unknown) => {
            this.transfers.set([]);
            this.error.set(errorMessage(error));
          },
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
          error: (error: unknown) => {
            this.counts.set([]);
            this.error.set(errorMessage(error));
          },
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
    this.productSearch.set('');
    this.productSearchResults.set([]);
  }
  open(id: string, message = '', reload = false): void {
    if (this.busy()) return;
    this.close();
    if (this.mode === 'transfers')
      this.run(this.api.transferDetail(id), message, (value) => {
        this.transfer.set(value);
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
  create(): void {
    if (this.busy() || this.loading() || !this.manageable() || !this.selectedActive()) return;
    this.close();
    if (this.mode === 'counts') {
      this.confirmation.set('start');
      return;
    }
    this.number.set('TR-' + crypto.randomUUID().toUpperCase());
    this.destination.set('');
    this.destinationError.set('');
    this.productError.set('');
    this.lineErrors.set({});
    this.lines.set([]);
    this.productSearch.set('');
    this.productSearchResults.set([]);
    this.editing.set(true);
  }

  searchAvailableProducts(search: string): void {
    const term = search.trim();
    this.productSearch.set(term);
    if (!term) {
      this.productSearchResults.set([]);
      return;
    }
    if (this.productSearchLoading() || !this.editing() || this.draft()) return;
    this.productSearchLoading.set(true);
    this.productSearchResults.set([]);
    this.error.set('');
    this.inventory
      .search(this.store(), 1, term, 'AVAILABLE')
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.productSearchLoading.set(false)),
      )
      .subscribe({
        next: (result) => {
          if (this.editing() && this.productSearch() === term) {
            const selected = new Set(this.lines().map((line) => line.productId));
            this.productSearchResults.set(result.items.filter((item) => !selected.has(item.productId)));
          }
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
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
    this.productSearch.set('');
    this.productSearchResults.set([]);
    this.productError.set('');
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
      if (productId)
        this.lineErrors.update((errors) => ({ ...errors, [productId]: '' }));
    }
  }
  saveTransfer(): void {
    if (this.busy() || !this.manageable()) return;
    try {
      if (!this.draft()) {
        const destinationId = this.destination();
        const destinationValid =
          !!destinationId &&
          destinationId !== this.store() &&
          this.activeStores().some((store) => store.id === destinationId);
        this.destinationError.set(
          destinationValid ? '' : 'Choisissez un magasin destinataire actif, différent du magasin source.',
        );
        this.productError.set(this.lines().length ? '' : 'Ajoutez au moins un produit à transférer.');
        const errors: Record<string, string> = {};
        const lines = this.lines().flatMap((line) => {
          try {
            const quantity = quantityInput(line.quantity, true);
            if (quantityExceedsAvailable(quantity, line.available)) {
              errors[line.productId] = `La quantité dépasse le stock disponible (${line.available} ${line.unit}).`;
              return [];
            }
            return [{ productId: line.productId, quantity }];
          } catch {
            errors[line.productId] = 'Saisissez une quantité positive, avec trois décimales maximum.';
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
          originId: this.store(),
          destinationId: this.destination(),
          lines,
        });
      }
      const input = this.draft();
      if (input)
        this.run(this.api.createTransfer(input), 'Transfert créé.', (id) => {
          this.open(id, 'Transfert créé.', true);
        }, (error) => {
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
        });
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
      this.success.set('Une réception précédente est à vérifier. Réessayez avec la même clé.');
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
              received: quantityInput(field.received || '0'),
              damaged: quantityInput(field.damaged || '0'),
              missing: quantityInput(field.missing || '0'),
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
        counted: quantityInput(value.counted),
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
        this.open(id, 'Inventaire ouvert.', true);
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
