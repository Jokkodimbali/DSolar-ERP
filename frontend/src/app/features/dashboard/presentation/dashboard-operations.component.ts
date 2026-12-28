import { TrimZerosPipe } from '../../../shared/ui/trim-zeros.pipe';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { RouterLink } from '@angular/router';
import { ProductThumbnailComponent } from '../../../shared/ui/product-thumbnail.component';
import { StatusBadgeComponent } from '../../../shared/ui/status-badge.component';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import type { RecentOrder, StoreAlerts } from '../domain/dashboard-operations.contract';
import { DashboardOperationsApi } from '../infrastructure/dashboard-operations.api';
import { ApplicationDatePipe } from '../../../shared/ui/application-date.pipe';
import { ApplicationPreferencesService } from '../../settings/application/application-preferences.service';
import { PluralPipe } from '../../../shared/ui/plural.pipe';
import { UnitLabelPipe } from '../../../shared/ui/unit-label.pipe';

@Component({
  selector: 'app-dashboard-operations',
  imports: [
    UnitLabelPipe,
    PluralPipe,
    TrimZerosPipe,
    FeedbackComponent,
    UiIconComponent,
    RouterLink,
    ProductThumbnailComponent,
    ApplicationDatePipe,
    StatusBadgeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard-operations.component.html',
})
export class DashboardOperationsComponent {
  private readonly api = inject(DashboardOperationsApi);
  private readonly destroy = inject(DestroyRef);
  readonly session = inject(SessionService);
  private readonly preferences = inject(ApplicationPreferencesService);
  readonly alerts = signal<StoreAlerts[] | null>(null);
  readonly orders = signal<RecentOrder[] | null>(null);
  readonly alertCount = computed(() =>
    this.alerts()?.reduce((sum, store) => sum + store.pagination.total, 0),
  );
  readonly alertThreshold = computed(() => String(this.preferences.current().lowStockThreshold));
  private observedThreshold?: number;
  private refreshAlertsAfterLoad = false;
  readonly alertsLoading = signal(false);
  readonly ordersLoading = signal(false);
  readonly alertsError = signal('');
  readonly ordersError = signal('');

  constructor() {
    effect(() => {
      const threshold = this.preferences.current().lowStockThreshold;
      if (this.observedThreshold === undefined) {
        this.observedThreshold = threshold;
        return;
      }
      if (threshold === this.observedThreshold) return;
      this.observedThreshold = threshold;
      if (this.alertsLoading()) this.refreshAlertsAfterLoad = true;
      else this.loadAlerts();
    });
    effect(() => {
      const canReadSales = this.session.can('sales.read');
      untracked(() => {
        if (canReadSales) this.loadOrders();
        else {
          this.orders.set(null);
          this.ordersError.set('');
        }
      });
    });
    this.loadAlerts();
  }

  loadAlerts(): void {
    if (this.alertsLoading() || !this.session.can('stores.read', 'inventory.read')) return;
    this.alertsLoading.set(true);
    this.alertsError.set('');
    this.api
      .alerts()
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          this.alertsLoading.set(false);
          if (this.refreshAlertsAfterLoad) {
            this.refreshAlertsAfterLoad = false;
            this.loadAlerts();
          }
        }),
      )
      .subscribe({
        next: (alerts) => this.alerts.set(alerts),
        error: (error: unknown) => this.alertsError.set(errorMessage(error)),
      });
  }

  loadOrders(): void {
    if (this.ordersLoading() || !this.session.can('sales.read')) return;
    this.ordersLoading.set(true);
    this.ordersError.set('');
    this.api
      .orders()
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.ordersLoading.set(false)),
      )
      .subscribe({
        next: (orders) => this.orders.set(orders),
        error: (error: unknown) => this.ordersError.set(errorMessage(error)),
      });
  }
}
