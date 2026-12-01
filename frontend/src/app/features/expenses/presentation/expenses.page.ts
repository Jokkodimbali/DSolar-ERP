import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime, finalize, forkJoin, Subject, type Subscription } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { ConfirmComponent } from '../../../shared/ui/confirm.component';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { PaginationComponent } from '../../../shared/ui/pagination.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import { formatMoney } from '../../dashboard/domain/dashboard.contract';
import { StoresApi } from '../../stores/infrastructure/stores.api';
import type { parseStores } from '../../stores/domain/store.contract';
import {
  expenseActions,
  expenseLabels,
  expenseMethods,
  expensePayment,
  expenseStorageKey,
  cents,
  parseNewExpense,
  type Expense,
  type ExpenseStatus,
  type ExpenseAction,
  type ExpensePayment,
  type ExpenseSummary,
  type NewExpense,
  type OpenCashSession,
  type parseCategories,
  type parseExpensePage,
} from '../domain/expense.contract';
import { ExpensesApi } from '../infrastructure/expenses.api';

type Action = {
  expense: Expense;
  kind: ExpenseAction;
  input: ExpensePayment | { reason: string } | Record<string, never>;
};
@Component({
  selector: 'app-expenses-page',
  imports: [
    DatePipe,
    ConfirmComponent,
    FeedbackComponent,
    PaginationComponent,
    ModalComponent,
    UiIconComponent,
  ],
  templateUrl: './expenses.page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExpensesPage {
  private readonly api = inject(ExpensesApi);
  private readonly storesApi = inject(StoresApi);
  private readonly session = inject(SessionService);
  private readonly destroy = inject(DestroyRef);
  readonly stores = signal<ReturnType<typeof parseStores>>([]);
  readonly categories = signal<ReturnType<typeof parseCategories>>([]);
  readonly result = signal<ReturnType<typeof parseExpensePage> | null>(null);
  readonly summary = signal<ExpenseSummary>([]);
  readonly sessions = signal<OpenCashSession[]>([]);
  readonly filterStore = signal('');
  readonly query = signal('');
  readonly filterStatus = signal('');
  readonly selected = signal<Expense | null>(null);
  readonly paymentFormOpen = signal(false);
  readonly endFormOpen = signal(false);
  readonly creationKind = signal<'expense' | 'category' | null>(null);
  readonly mode = signal('CASH');
  readonly pending = signal<NewExpense | null>(null);
  readonly confirmation = signal<Action | null>(null);
  readonly loading = signal(false);
  readonly supportLoading = signal(false);
  readonly busy = signal(false);
  readonly blocked = signal(false);
  readonly ready = signal(false);
  readonly listReady = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly labels = expenseLabels;
  readonly methods = expenseMethods;
  readonly statuses = Object.keys(expenseLabels) as ExpenseStatus[];
  readonly methodKeys = Object.keys(expenseMethods) as (keyof typeof expenseMethods)[];
  readonly money = formatMoney;
  readonly actions = expenseActions;
  readonly allowed = computed(() => this.session.can('users.manage', 'sales.manage'));
  readonly activeStores = computed(() => this.stores().filter((store) => store.status === 'ACTIVE'));
  private readonly searchInput = new Subject<void>();
  private resultsRequest?: Subscription;
  private summaryRequest?: Subscription;
  private resultsRequestId = 0;
  private summaryRequestId = 0;
  private summaryScope = '';
  private summaryLoaded = false;
  private summaryPending = false;

  summaryCount(...statuses: ExpenseStatus[]): number {
    return this.summary()
      .filter((item) => statuses.includes(item.status))
      .reduce((count, item) => count + item.count, 0);
  }

  summaryAmount(...statuses: ExpenseStatus[]): string {
    const total = this.summary()
      .filter((item) => statuses.includes(item.status))
      .reduce((sum, item) => sum + cents(item.amount), 0n);
    const whole = total / 100n;
    const fraction = String(total % 100n).padStart(2, '0');
    return `${whole}.${fraction}`;
  }

  private storage: string | null = null;

  constructor() {
    this.searchInput
      .pipe(debounceTime(250), takeUntilDestroyed(this.destroy))
      .subscribe(() => this.load(this.result()?.page ?? 1, false, false));
    const actor = this.session.user()?.id;
    if (actor && this.allowed()) {
      try {
        this.storage = expenseStorageKey(actor);
        const saved = sessionStorage.getItem(this.storage);
        if (saved !== null) this.pending.set(parseNewExpense(JSON.parse(saved)));
      } catch {
        this.blocked.set(true);
        this.error.set('Impossible de récupérer la dépense en attente.');
      }
    }
    this.load();
  }
  load(page = this.result()?.page ?? 1, refreshSummary = true, clearSelection = true): void {
    if (this.busy() || this.confirmation()) return;
    const requestId = ++this.resultsRequestId;
    this.resultsRequest?.unsubscribe();
    this.loading.set(true);
    this.error.set('');
    if (clearSelection) this.selected.set(null);
    const store = this.filterStore() || undefined;
    if (!this.ready() && !this.supportLoading()) this.loadSupportData();
    this.loadSummary(store, refreshSummary);
    this.resultsRequest = this.api
      .search(page, this.filterStore(), this.filterStatus(), this.query())
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          if (requestId === this.resultsRequestId) this.loading.set(false);
        }),
      )
      .subscribe({
        next: (result) => {
          this.result.set(result);
          this.listReady.set(true);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  private loadSummary(store: string | undefined, force: boolean): void {
    const scope = store ?? '';
    if (!force && scope === this.summaryScope && (this.summaryLoaded || this.summaryPending)) return;
    const requestId = ++this.summaryRequestId;
    this.summaryRequest?.unsubscribe();
    this.summaryScope = scope;
    this.summaryLoaded = false;
    this.summaryPending = true;
    this.summary.set([]);
    this.summaryRequest = this.api
      .summary(store)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          if (requestId === this.summaryRequestId) this.summaryPending = false;
        }),
      )
      .subscribe({
        next: (summary) => {
          if (requestId !== this.summaryRequestId) return;
          this.summary.set(summary);
          this.summaryLoaded = true;
        },
        error: (error: unknown) => {
          if (requestId === this.summaryRequestId) this.error.set(errorMessage(error));
        },
      });
  }

  private loadSupportData(): void {
    this.supportLoading.set(true);
    forkJoin({
      categories: this.api.categories(),
      stores: this.storesApi.list(),
      sessions: this.api.openSessions(),
    })
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.supportLoading.set(false)),
      )
      .subscribe({
        next: ({ categories, stores, sessions }) => {
          this.categories.set(categories);
          this.stores.set(stores);
          this.sessions.set(sessions);
          this.ready.set(true);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
  setStoreFilter(store: string): void {
    if (store === this.filterStore()) return;
    this.filterStore.set(store);
    this.load(this.result()?.page ?? 1, true, false);
  }
  setStatusFilter(status: string): void {
    if (status === this.filterStatus()) return;
    this.filterStatus.set(status);
    this.load(this.result()?.page ?? 1, false, false);
  }
  searchTextChanged(query: string): void {
    this.query.set(query);
    this.searchInput.next();
  }
  categoryName(id: string): string {
    return this.categories().find((item) => item.id === id)?.name ?? id;
  }
  storeName(id: string): string {
    return this.stores().find((item) => item.id === id)?.name ?? id;
  }
  cashSessions(expense: Expense) {
    return this.sessions().filter((item) => item.storeId === expense.storeId);
  }
  createCategory(name: string): void {
    if (!this.allowed() || !this.ready() || this.busy() || this.loading() || this.confirmation()) return;
    const value = name.trim();
    this.error.set('');
    this.success.set('');
    if (!value || value.length > 100) {
      this.error.set('Nom de catégorie invalide.');
      return;
    }
    if (this.categories().some((item) => item.name === value)) {
      this.error.set('Cette catégorie existe déjà.');
      return;
    }
    this.busy.set(true);
    this.api
      .createCategory(value)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (category) => {
          this.busy.set(false);
          this.creationKind.set(null);
          this.success.set('Catégorie enregistrée : ' + category.name);
          this.load();
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.error.set(errorMessage(error) + ' Vérifiez les catégories avant de réessayer.');
          this.load();
        },
      });
  }
  save(storeId: string, categoryId: string, description: string, amount: string): void {
    if (
      !this.allowed() ||
      !this.ready() ||
      this.busy() ||
      this.loading() ||
      this.pending() ||
      this.blocked() ||
      this.confirmation()
    )
      return;
    this.error.set('');
    this.success.set('');
    try {
      if (
        !this.activeStores().some((store) => store.id === storeId) ||
        !this.categories().some((item) => item.id === categoryId)
      )
        throw new Error('Magasin actif et catégorie obligatoires.');
      const input = parseNewExpense({
        storeId,
        categoryId,
        description: description.trim(),
        amount: amount.trim().replace(',', '.'),
        operationKey: crypto.randomUUID(),
      });
      if (!this.storage) throw new Error('Session indisponible.');
      sessionStorage.setItem(this.storage, JSON.stringify(input));
      this.pending.set(input);
      this.creationKind.set(null);
      this.resume();
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Dépense invalide.');
    }
  }
  resume(): void {
    const input = this.pending();
    if (!input || !this.allowed() || this.loading() || this.busy() || this.blocked()) return;
    this.busy.set(true);
    this.error.set('');
    this.api
      .create(input)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.busy.set(false);
          try {
            if (this.storage) sessionStorage.removeItem(this.storage);
            this.pending.set(null);
            this.success.set('Dépense enregistrée et vérifiée.');
            this.load();
          } catch {
            this.error.set('Dépense enregistrée, mais demande locale non effacée.');
          }
        },
        error: (error: unknown) => {
          this.busy.set(false);
          if (error instanceof HttpErrorResponse && error.status === 400) {
            try {
              if (this.storage) sessionStorage.removeItem(this.storage);
              this.pending.set(null);
            } catch {
              /* Conserver la clé. */
            }
          }
          this.error.set(errorMessage(error) + ' En cas de résultat incertain, reprenez la même dépense.');
          this.load();
        },
      });
  }
  open(expense: Expense): void {
    if (this.busy() || this.loading() || this.confirmation()) return;
    this.paymentFormOpen.set(false);
    this.endFormOpen.set(false);
    this.mode.set('CASH');
    this.selected.set(expense);
  }

  closeDetails(): void {
    if (this.busy() || this.confirmation()) return;
    this.paymentFormOpen.set(false);
    this.endFormOpen.set(false);
    this.selected.set(null);
  }

  submitPayment(mode: string, sessionId: string, reference: string): void {
    this.ask('pay', mode, sessionId, reference);
    if (this.confirmation()) this.paymentFormOpen.set(false);
  }

  submitEnd(expense: Expense, reason: string): void {
    this.ask(expense.status === 'PAID' ? 'refund' : 'cancel', '', '', '', reason);
    if (this.confirmation()) this.endFormOpen.set(false);
  }
  ask(kind: ExpenseAction, mode = '', sessionId = '', reference = '', reason = ''): void {
    const expense = this.selected();
    if (
      !expense ||
      !this.allowed() ||
      this.busy() ||
      this.loading() ||
      this.confirmation() ||
      !expenseActions(expense.status).includes(kind)
    )
      return;
    this.error.set('');
    this.success.set('');
    try {
      const normalized = reason.trim();
      if (['cancel', 'refund'].includes(kind) && (!normalized || normalized.length > 500))
        throw new Error('Motif obligatoire (500 caractères maximum).');
      const input: Action['input'] =
        kind === 'pay'
          ? expensePayment(expense, mode, sessionId, reference, this.sessions())
          : kind === 'approve'
            ? {}
            : { reason: normalized };
      this.confirmation.set({ expense, kind, input });
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Opération invalide.');
    }
  }
  apply(): void {
    const action = this.confirmation();
    if (!action || this.busy() || !this.allowed()) return;
    this.busy.set(true);
    this.api
      .action(action.expense, action.kind, action.input)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (expense) => {
          this.busy.set(false);
          this.confirmation.set(null);
          this.success.set('Dépense : ' + this.labels[expense.status] + '.');
          this.load();
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.confirmation.set(null);
          this.error.set(errorMessage(error) + ' Actualisez avant toute nouvelle opération.');
          this.load();
        },
      });
  }
}
