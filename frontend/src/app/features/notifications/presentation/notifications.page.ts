import { RouterLink } from '@angular/router';
import { SessionService } from '../../auth/application/session.service';
import { notificationLink, type NotificationItem } from '../domain/notification.contract';
import { ApplicationDatePipe } from '../../../shared/ui/application-date.pipe';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, type Subscription } from 'rxjs';
import { AutoFilterSubmitDirective } from '../../../shared/ui/auto-filter-submit.directive';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { StatusBadgeComponent } from '../../../shared/ui/status-badge.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import type { parseNotificationPage } from '../domain/notification.contract';
import { NotificationsApi } from '../infrastructure/notifications.api';
import { PaginationComponent } from '../../../shared/ui/pagination.component';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';

@Component({
  selector: 'app-notifications-page',
  imports: [
    PageHeaderComponent,
    PaginationComponent,
    RouterLink,
    AutoFilterSubmitDirective,
    ApplicationDatePipe,
    FeedbackComponent,
    StatusBadgeComponent,
    UiIconComponent,
  ],
  templateUrl: './notifications.page.html',
  styleUrl: './notifications.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationsPage {
  private readonly api = inject(NotificationsApi);
  private readonly session = inject(SessionService);
  private readonly destroy = inject(DestroyRef);
  readonly data = signal<ReturnType<typeof parseNotificationPage> | null>(null);
  readonly busy = signal(false);
  readonly marking = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly read = signal<'' | 'true' | 'false'>('');
  readonly search = signal('');
  private historyRequest: Subscription | null = null;
  private historyRequestId = 0;

  constructor() {
    this.load(1);
  }

  filter(read: string, search: string): void {
    if (read !== '' && read !== 'true' && read !== 'false') return;
    const normalizedSearch = search.trim();
    const changed = read !== this.read() || normalizedSearch !== this.search();
    this.read.set(read);
    this.search.set(normalizedSearch);
    if (!changed && this.data()?.page === 1) return;
    this.success.set('');
    this.load(1);
  }

  link(item: NotificationItem) {
    return notificationLink(item, (...permissions) => this.session.can(...permissions));
  }

  opened(item: NotificationItem): void {
    if (!item.read) this.mark(item.id);
  }

  resetFilters(): void {
    this.filter('', '');
  }

  load(page: number): void {
    if (page < 1) return;
    const requestId = ++this.historyRequestId;
    this.historyRequest?.unsubscribe();
    this.historyRequest = null;
    this.busy.set(true);
    this.error.set('');
    const request = this.api
      .history(page, this.read(), this.search())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (value) => {
          if (this.historyRequestId !== requestId) return;
          const lastPage = value.pages || 1;
          if (page > lastPage) {
            this.load(lastPage);
            return;
          }
          this.data.set(value);
        },
        error: (error: unknown) => {
          if (this.historyRequestId !== requestId) return;
          this.error.set(errorMessage(error));
          this.historyRequest = null;
          this.busy.set(false);
        },
        complete: () => {
          if (this.historyRequestId !== requestId) return;
          this.historyRequest = null;
          this.busy.set(false);
        },
      });
    if (this.busy()) this.historyRequest = request;
  }

  mark(id?: string): void {
    const data = this.data();
    if (this.busy() || this.marking() || !data?.enabled || !data.unread) return;
    if (id && !data.items.some((item) => item.id === id && !item.read)) return;
    this.marking.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .mark(id)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.marking.set(false)),
      )
      .subscribe({
        next: (message) => {
          this.success.set(message);
          this.load(this.data()?.page ?? data.page);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
}
