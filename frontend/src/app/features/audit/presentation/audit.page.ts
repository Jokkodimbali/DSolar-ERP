import { ApplicationDatePipe } from '../../../shared/ui/application-date.pipe';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, forkJoin, of } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { UiIconComponent, type UiIcon } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import {
  blankFilters,
  normalizeFilters,
  type AuditFilters,
  type AuditPosition,
  type parseAuditPage,
  type parseAuditSummary,
} from '../domain/audit.contract';
import { AuditApi } from '../infrastructure/audit.api';
import { auditActionLabel, auditActionSentence, auditEntityLabel } from './audit-labels';
import { UsersApi } from '../../users/infrastructure/users.api';
import { StoresApi } from '../../stores/infrastructure/stores.api';
import type { Store } from '../../stores/domain/store.contract';
import type { ManagedUser } from '../../users/domain/users.contract';
import { PluralPipe } from '../../../shared/ui/plural.pipe';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';

@Component({
  selector: 'app-audit-page',
  imports: [PageHeaderComponent, PluralPipe, ApplicationDatePipe, FeedbackComponent, UiIconComponent],
  templateUrl: './audit.page.html',
  styleUrl: './audit.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuditPage {
  private readonly api = inject(AuditApi);
  private readonly usersApi = inject(UsersApi);
  private readonly storesApi = inject(StoresApi);
  private readonly session = inject(SessionService);
  private readonly destroy = inject(DestroyRef);
  readonly draft = signal(blankFilters());
  readonly active = signal(blankFilters());
  readonly page = signal<ReturnType<typeof parseAuditPage> | null>(null);
  readonly summary = signal<ReturnType<typeof parseAuditSummary> | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly pageNumber = signal(1);
  readonly users = signal<ManagedUser[]>([]);
  readonly stores = signal<Store[]>([]);
  readonly filterFacets = signal<{ actions: string[]; entityTypes: string[] }>({
    actions: [],
    entityTypes: [],
  });
  private cursors: (string | undefined)[] = [undefined];
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingSearch = false;
  private pendingRefresh = false;

  constructor() {
    this.destroy.onDestroy(() => this.clearSearchTimer());
    this.usersApi
      .list()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (items) => this.users.set(items), error: () => this.users.set([]) });
    this.storesApi
      .list()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (items) => this.stores.set(items), error: () => this.stores.set([]) });
    this.search();
  }

  actorName(id: string | null): string {
    if (!id) return 'Système';
    const user = this.users().find((item) => item.id === id);
    return user ? `${user.nomComplet} · ${user.email}` : 'Utilisateur non disponible';
  }

  storeName(id: string | null): string {
    if (!id) return 'Périmètre global';
    const store = this.stores().find((item) => item.id === id);
    return store ? `${store.name} · ${store.code}` : 'Magasin non disponible';
  }

  actionLabel(value: string): string {
    return auditActionLabel(value);
  }

  entityLabel(value: string): string {
    return auditEntityLabel(value);
  }

  actionDescription(action: string): string {
    return auditActionSentence(action);
  }

  positionLabel(position: AuditPosition): string {
    const metres = Math.round(position.accuracy);
    return `${position.latitude.toFixed(5)}, ${position.longitude.toFixed(5)} (± ${metres} m)`;
  }

  positionUrl({ latitude, longitude }: AuditPosition): string {
    return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`;
  }

  update(key: keyof AuditFilters, value: string): void {
    if (this.loading()) return;
    this.draft.update((filters) => ({ ...filters, [key]: value }));
    this.error.set('');
    this.scheduleSearch();
  }

  filterCount(): number {
    return Object.values(this.active()).filter(Boolean).length;
  }

  actionTone(action: string): 'success' | 'warning' | 'danger' | 'neutral' | 'info' {
    const normalized = action.toUpperCase();
    if (normalized.includes('DELETE')) return 'danger';
    if (
      normalized.includes('CANCEL') ||
      normalized.includes('DISABL') ||
      normalized.includes('DEACTIVAT') ||
      normalized.includes('REJECT') ||
      normalized.includes('REVOK') ||
      normalized.includes('REVERS') ||
      normalized.includes('EXPIRED') ||
      normalized.includes('REFUND')
    )
      return 'warning';
    if (
      normalized.includes('CREATE') ||
      normalized.includes('RECEIV') ||
      normalized.includes('CONFIRM') ||
      normalized.includes('APPROV') ||
      normalized.includes('ISSUED') ||
      normalized.includes('VALIDAT') ||
      normalized.includes('POSTED') ||
      normalized.includes('PAID') ||
      normalized.includes('ALLOCAT') ||
      normalized.includes('RECONCIL') ||
      normalized.includes('RECORDED') ||
      normalized.includes('ACTIVAT') ||
      normalized.includes('ENABL') ||
      normalized.includes('CLOSED') ||
      normalized.includes('OPENED')
    )
      return 'success';
    if (normalized.includes('LOGIN') || normalized.includes('LOGOUT')) return 'neutral';
    return 'info';
  }

  actionIcon(action: string): UiIcon {
    const normalized = action.toUpperCase();
    if (normalized.includes('DELETE')) return 'trash';
    if (normalized.includes('CREATE')) return 'plus';
    if (normalized.includes('RECEIV') || normalized.includes('STOCK')) return 'box';
    if (normalized.includes('LOGIN') || normalized.includes('LOGOUT')) return 'user';
    if (normalized.includes('CONFIRM') || normalized.includes('APPROV')) return 'check';
    if (normalized.includes('LOW') || normalized.includes('FAIL') || normalized.includes('REJECT'))
      return 'alert';
    return 'refresh';
  }

  reset(): void {
    if (this.loading()) return;
    this.clearSearchTimer();
    this.draft.set(blankFilters());
    this.error.set('');
    this.applyDraft(false);
  }

  search(): void {
    this.clearSearchTimer();
    this.applyDraft(false);
  }

  refresh(): void {
    this.clearSearchTimer();
    this.applyDraft(true);
  }

  private scheduleSearch(): void {
    this.clearSearchTimer();
    this.searchTimer = setTimeout(() => {
      this.searchTimer = null;
      this.applyDraft(false);
    }, 150);
  }

  private clearSearchTimer(): void {
    if (this.searchTimer !== null) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
  }

  private applyDraft(force: boolean): void {
    if (!this.session.can('users.manage')) return;
    if (this.loading()) {
      this.pendingSearch = true;
      this.pendingRefresh ||= force;
      return;
    }
    try {
      const filters = normalizeFilters(this.draft());
      this.error.set('');
      if (!force && this.page() && this.summary() && this.sameFilters(filters, this.active())) return;
      this.active.set(filters);
      this.fetch([undefined], true);
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Filtres invalides.');
    }
  }

  next(): void {
    const cursor = this.page()?.nextCursor;
    if (cursor) this.fetch([...this.cursors, cursor]);
  }

  previous(): void {
    if (this.cursors.length > 1) this.fetch(this.cursors.slice(0, -1));
  }

  private fetch(cursors: (string | undefined)[], refreshSummary = false): void {
    if (this.loading() || !this.session.can('users.manage')) return;
    this.loading.set(true);
    this.error.set('');
    const filters = this.active();
    forkJoin({
      page: this.api.list(filters, cursors[cursors.length - 1]),
      summary: refreshSummary || !this.summary() ? this.api.summary(filters) : of(this.summary()!),
    })
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          this.loading.set(false);
          if (!this.pendingSearch) return;
          const refresh = this.pendingRefresh;
          this.pendingSearch = false;
          this.pendingRefresh = false;
          this.applyDraft(refresh);
        }),
      )
      .subscribe({
        next: ({ page, summary }) => {
          this.cursors = cursors;
          this.pageNumber.set(cursors.length);
          this.page.set(page);
          this.summary.set(summary);
          if (!Object.values(this.active()).some(Boolean)) {
            this.filterFacets.set({
              actions: summary.byAction.map((item) => item.label),
              entityTypes: summary.byEntityType.map((item) => item.label),
            });
          }
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  private sameFilters(left: AuditFilters, right: AuditFilters): boolean {
    return (Object.keys(left) as (keyof AuditFilters)[]).every((key) => left[key] === right[key]);
  }
}
