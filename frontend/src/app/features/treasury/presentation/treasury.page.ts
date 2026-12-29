import { ApplicationDatePipe } from '../../../shared/ui/application-date.pipe';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { finalize, forkJoin, of } from 'rxjs';
import { AutoFilterSubmitDirective } from '../../../shared/ui/auto-filter-submit.directive';
import { errorMessage } from '../../../core/api/http-error';
import { ConfirmComponent } from '../../../shared/ui/confirm.component';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { PaginationComponent } from '../../../shared/ui/pagination.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import { formatMoney } from '../../dashboard/domain/dashboard.contract';
import type { parseStores } from '../../stores/domain/store.contract';
import { StoresApi } from '../../stores/infrastructure/stores.api';
import {
  cashInput,
  cashStorageKey,
  cents,
  parseCashCommand,
  type CashCandidate,
  type CashCommand,
  type CashMovement,
  type CashRegister,
  type CashSession,
  type CashSummary,
  type parseCandidates,
  type parseMovementPage,
  type parseSessionPage,
} from '../domain/treasury.contract';
import { TreasuryApi } from '../infrastructure/treasury.api';
import { PluralPipe } from '../../../shared/ui/plural.pipe';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';

type Action =
  | CashCommand
  | { kind: 'close'; session: CashSession; amount: string }
  | { kind: 'open'; register: CashRegister; amount: string; reason: string };
type SessionSection = 'situation' | 'movements' | 'reconciliation';

@Component({
  selector: 'app-treasury-page',
  imports: [
    PageHeaderComponent,
    PluralPipe,
    AutoFilterSubmitDirective,
    ApplicationDatePipe,
    RouterLink,
    ConfirmComponent,
    FeedbackComponent,
    PaginationComponent,
    ModalComponent,
    UiIconComponent,
  ],
  templateUrl: './treasury.page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TreasuryPage {
  private readonly api = inject(TreasuryApi);
  private readonly storesApi = inject(StoresApi);
  private readonly destroy = inject(DestroyRef);
  private readonly auth = inject(SessionService);
  readonly allowed = computed(() => this.auth.can('users.manage', 'sales.manage'));
  readonly openRegisterCount = computed(() => this.registers().filter((item) => item.open !== null).length);
  readonly idleRegisterCount = computed(() => this.registers().filter((item) => item.open === null).length);
  readonly coveredStoreCount = computed(() => new Set(this.registers().map((item) => item.storeId)).size);
  readonly registers = signal<CashRegister[]>([]);
  readonly stores = signal<ReturnType<typeof parseStores>>([]);
  readonly activeStores = computed(() => this.stores().filter((item) => item.status === 'ACTIVE'));
  readonly register = signal<CashRegister | null>(null);
  readonly sessionSection = signal<SessionSection>('situation');
  readonly openingRegister = signal<CashRegister | null>(null);
  readonly openingAmount = signal('');
  readonly openingReason = signal('');
  readonly cashOperation = signal<'move' | 'transfer' | 'close' | null>(null);
  readonly reversingMovement = signal<CashMovement | null>(null);
  readonly sessions = signal<ReturnType<typeof parseSessionPage> | null>(null);
  readonly session = signal<CashSession | null>(null);
  readonly summary = signal<CashSummary | null>(null);
  readonly movements = signal<ReturnType<typeof parseMovementPage> | null>(null);
  readonly candidates = signal<ReturnType<typeof parseCandidates> | null>(null);
  readonly movementSearch = signal('');
  readonly candidateSearch = signal('');
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly ready = signal(false);
  readonly blocked = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly pending = signal<CashCommand | null>(null);
  readonly confirmation = signal<Action | null>(null);
  readonly money = formatMoney;
  readonly destinations = computed(() =>
    this.registers().filter((item) => item.open && item.open.id !== this.session()?.id),
  );
  private storage: string | null = null;

  constructor() {
    const actor = this.auth.user()?.id;
    if (actor && this.allowed()) {
      try {
        this.storage = cashStorageKey(actor);
        const saved = sessionStorage.getItem(this.storage);
        if (saved !== null) this.pending.set(parseCashCommand(JSON.parse(saved)));
      } catch {
        this.blocked.set(true);
        this.error.set('Impossible de récupérer le mouvement en attente.');
      }
    }
    this.load();
  }

  storeName(id: string): string {
    return this.stores().find((store) => store.id === id)?.name ?? id;
  }

  selectedStoreName(): string {
    const storeId = this.register()?.storeId;
    return storeId ? this.storeName(storeId) : 'Magasin';
  }

  load(): void {
    if (this.loading() || this.busy() || this.confirmation()) return;
    this.ready.set(false);
    this.loading.set(true);
    this.register.set(null);
    this.sessions.set(null);
    this.clearSession();
    forkJoin({ registers: this.api.registers(), stores: this.storesApi.list() })
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: ({ registers, stores }) => {
          this.registers.set(registers);
          this.stores.set(stores);
          this.ready.set(true);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  private clearSession(): void {
    this.session.set(null);
    this.sessionSection.set('situation');
    this.summary.set(null);
    this.movements.set(null);
    this.candidates.set(null);
    this.movementSearch.set('');
    this.candidateSearch.set('');
  }

  refreshCurrent(): void {
    const session = this.session();
    if (session) {
      this.details(this.movements()?.page ?? 1, this.candidates()?.page ?? 1);
      return;
    }
    const register = this.register();
    if (register) {
      this.select(register, this.sessions()?.page ?? 1);
      return;
    }
    this.load();
  }

  backToRegisters(): void {
    if (this.loading() || this.busy() || this.confirmation()) return;
    this.register.set(null);
    this.sessions.set(null);
    this.clearSession();
  }

  backToSessions(): void {
    const register = this.register();
    if (!register || this.loading() || this.busy() || this.confirmation()) return;
    if (!this.sessions()) {
      this.select(register);
      return;
    }
    this.clearSession();
  }

  select(register: CashRegister, page = 1): void {
    if (this.loading() || this.busy() || this.confirmation()) return;
    this.clearSession();
    this.register.set(register);
    this.sessions.set(null);
    this.loading.set(true);
    this.api
      .sessions(register.id, page)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (data) => this.sessions.set(data),
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  inspect(session: CashSession, register = this.register()): void {
    if (this.loading() || this.busy() || this.confirmation()) return;
    this.clearSession();
    this.register.set(register);
    this.session.set(session);
    this.sessionSection.set('situation');
    this.details();
  }

  searchSession(term: string): void {
    if (this.loading() || this.busy() || this.confirmation()) return;
    const query = term.trim();
    if (this.sessionSection() === 'movements') {
      this.movementSearch.set(query);
      this.loadMovements(1);
      return;
    }
    if (this.sessionSection() === 'reconciliation') {
      this.candidateSearch.set(query);
      this.loadCandidates(1);
    }
  }

  details(movementPage = 1, candidatePage = 1): void {
    const session = this.session();
    if (!session || this.loading() || this.busy() || this.confirmation()) return;
    this.loading.set(true);
    forkJoin({
      summary: this.api.summary(session.id),
      movements: this.api.movements(session.id, movementPage, this.movementSearch()),
      candidates: session.closedAt
        ? of(null)
        : this.api.candidates(session.id, candidatePage, this.candidateSearch()),
    })
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (data) => {
          if (data.summary.closedAt !== session.closedAt) {
            this.error.set('La session a changé. Actualisez les caisses.');
            return;
          }
          this.summary.set(data.summary);
          this.movements.set(data.movements);
          this.candidates.set(data.candidates);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  loadMovements(page = this.movements()?.page ?? 1): void {
    const session = this.session();
    if (!session || this.loading() || this.busy() || this.confirmation()) return;
    this.loading.set(true);
    this.error.set('');
    this.api
      .movements(session.id, page, this.movementSearch())
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (data) => {
          if (this.session()?.id === session.id) this.movements.set(data);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  loadCandidates(page = this.candidates()?.page ?? 1): void {
    const session = this.session();
    if (!session || session.closedAt || this.loading() || this.busy() || this.confirmation()) return;
    this.loading.set(true);
    this.error.set('');
    this.api
      .candidates(session.id, page, this.candidateSearch())
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (data) => {
          if (this.session()?.id === session.id) this.candidates.set(data);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  openSessionCreation(register: CashRegister): void {
    if (
      !this.canAct() ||
      register.open ||
      !this.activeStores().some((store) => store.id === register.storeId)
    )
      return;
    this.openingAmount.set((register.lastCounted ?? '').replace(/\.00$/, ''));
    this.openingReason.set('');
    this.openingRegister.set(register);
  }

  /** Le fond saisi s’écarte du montant compté à la dernière fermeture : un motif est demandé. */
  openingDiffers(register: CashRegister): boolean {
    if (register.lastCounted == null) return false;
    try {
      return cents(cashInput(this.openingAmount(), false, true)) !== cents(register.lastCounted);
    } catch {
      return false;
    }
  }

  submitCashMove(amount: string, reason: string): void {
    this.askMove(amount, reason);
    if (this.confirmation()) this.cashOperation.set(null);
  }

  submitCashTransfer(amount: string, destinationId: string): void {
    this.askTransfer(amount, destinationId);
    if (this.confirmation()) this.cashOperation.set(null);
  }

  submitCashClose(amount: string): void {
    this.askClose(amount);
    if (this.confirmation()) this.cashOperation.set(null);
  }

  submitOpenSession(register: CashRegister, amount: string, reason = ''): void {
    this.askOpen(register, amount, reason);
    if (this.confirmation()?.kind === 'open') this.openingRegister.set(null);
  }

  submitReverseMovement(movement: CashMovement, reason: string): void {
    this.askReverse(movement, reason);
    if (this.confirmation()) this.reversingMovement.set(null);
  }

  private canAct(): boolean {
    return (
      this.allowed() &&
      !this.loading() &&
      !this.busy() &&
      !this.confirmation() &&
      !this.pending() &&
      !this.blocked()
    );
  }

  askOpen(register: CashRegister, amount: string, reason = ''): void {
    if (
      !this.canAct() ||
      register.open ||
      !this.activeStores().some((store) => store.id === register.storeId)
    )
      return;
    this.prepare(() => {
      const opening = cashInput(amount, false, true);
      const motive = reason.trim();
      const differs = register.lastCounted != null && cents(opening) !== cents(register.lastCounted);
      if (differs && motive.length < 10)
        throw new Error('Indiquez le motif de ce fond différent (10 caractères minimum).');
      return { kind: 'open', register, amount: opening, reason: differs ? motive : '' };
    });
  }

  askClose(amount: string): void {
    const session = this.session();
    if (!session || session.closedAt || !this.summary() || !this.canAct()) return;
    this.prepare(() => ({ kind: 'close', session, amount: cashInput(amount, false, true) }));
  }

  askMove(value: string, reason: string): void {
    this.askCash('move', { amount: value.trim().replace(',', '.'), reason });
  }

  askTransfer(value: string, destinationId: string): void {
    if (!this.destinations().some((item) => item.open?.id === destinationId)) {
      this.error.set('Sélectionnez une autre caisse ouverte.');
      return;
    }
    this.askCash('transfer', { amount: value.trim().replace(',', '.'), destinationId });
  }

  askReverse(movement: CashMovement, reason: string): void {
    if (!movement.reversible || movement.sessionId !== this.session()?.id) return;
    const amount = movement.amount.startsWith('-') ? movement.amount.slice(1) : '-' + movement.amount;
    this.askCash('reverse', { amount, movementId: movement.id, reason });
  }

  askReconcile(payment: CashCandidate): void {
    if (!this.candidates()?.items.some((item) => item.id === payment.id)) return;
    this.askCash('reconcile', { amount: payment.amount, paymentId: payment.id });
  }

  private askCash(kind: CashCommand['kind'], values: Record<string, string>): void {
    const session = this.session();
    const summary = this.summary();
    if (!session || session.closedAt || !summary || !this.canAct()) return;
    this.prepare(() => {
      const command = parseCashCommand({
        ...values,
        kind,
        sessionId: session.id,
        operationKey: crypto.randomUUID(),
      });
      const delta = cents(command.amount) * (command.kind === 'transfer' ? -1n : 1n);
      if (cents(summary.expected) + delta < 0n) throw new Error('Solde de caisse insuffisant.');
      return command;
    });
  }

  private prepare(factory: () => Action): void {
    this.error.set('');
    this.success.set('');
    try {
      this.confirmation.set(factory());
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Opération invalide.');
    }
  }

  apply(): void {
    const action = this.confirmation();
    if (!action || this.busy() || this.loading() || !this.allowed() || this.blocked() || this.pending())
      return;
    if (action.kind === 'open' || action.kind === 'close') {
      this.busy.set(true);
      const request =
        action.kind === 'open'
          ? this.api.open(action.register.id, action.amount, action.reason)
          : this.api.close(action.session, action.amount);
      request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next: () => this.complete(action.kind === 'open' ? 'Session ouverte.' : 'Session clôturée.'),
        error: (error: unknown) => this.failed(error),
      });
      return;
    }
    try {
      if (!this.storage) throw new Error('Session indisponible.');
      sessionStorage.setItem(this.storage, JSON.stringify(action));
      this.pending.set(action);
      this.confirmation.set(null);
      this.resume();
    } catch {
      this.error.set('Impossible de conserver la demande. Aucun mouvement envoyé.');
    }
  }

  resume(): void {
    const command = this.pending();
    if (!command || !this.allowed() || this.blocked() || this.busy() || this.loading()) return;
    this.error.set('');
    this.busy.set(true);
    this.api
      .execute(command)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.busy.set(false);
          try {
            if (this.storage) sessionStorage.removeItem(this.storage);
            this.pending.set(null);
            this.complete('Mouvement enregistré et vérifié.', true);
          } catch {
            this.error.set('Mouvement enregistré, mais demande locale non effacée.');
          }
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.error.set(errorMessage(error) + ' Reprenez la même demande pour vérifier son résultat.');
          this.load();
        },
      });
  }

  private complete(message: string, keepSession = false): void {
    this.busy.set(false);
    this.openingRegister.set(null);
    this.cashOperation.set(null);
    this.reversingMovement.set(null);
    this.confirmation.set(null);
    this.success.set(message);
    if (keepSession && this.session()) this.refreshCurrent();
    else this.load();
  }

  private failed(error: unknown): void {
    this.busy.set(false);
    this.confirmation.set(null);
    this.error.set(errorMessage(error) + ' Vérifiez la situation avant de réessayer.');
    this.load();
  }
}
