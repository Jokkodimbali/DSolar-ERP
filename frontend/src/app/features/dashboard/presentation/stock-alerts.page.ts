import { TrimZerosPipe } from '../../../shared/ui/trim-zeros.pipe';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { ProductThumbnailComponent } from '../../../shared/ui/product-thumbnail.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { PaginationComponent } from '../../../shared/ui/pagination.component';
import type { StoreAlerts } from '../domain/dashboard-operations.contract';
import { DashboardOperationsApi } from '../infrastructure/dashboard-operations.api';
import { ApplicationPreferencesService } from '../../settings/application/application-preferences.service';
import { PluralPipe } from '../../../shared/ui/plural.pipe';
import { UnitLabelPipe } from '../../../shared/ui/unit-label.pipe';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';

@Component({
  selector: 'app-stock-alerts-page',
  imports: [
    PageHeaderComponent,
    UnitLabelPipe,
    PluralPipe,
    TrimZerosPipe,
    FeedbackComponent,
    EmptyStateComponent,
    ProductThumbnailComponent,
    UiIconComponent,
    PaginationComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './stock-alerts.page.html',
  styleUrl: './stock-alerts.page.css',
})
export class StockAlertsPage {
  private readonly api = inject(DashboardOperationsApi);
  private readonly destroy = inject(DestroyRef);
  private readonly preferences = inject(ApplicationPreferencesService);
  readonly alerts = signal<StoreAlerts[]>([]);
  readonly loading = signal(false);
  readonly pageLoading = signal<string | null>(null);
  readonly error = signal('');
  private observedThreshold?: number;
  private refreshAfterLoad = false;
  readonly threshold = computed(() => String(this.preferences.current().lowStockThreshold));
  readonly storeCount = computed(() => this.alerts().length);
  readonly alertCount = computed(() =>
    this.alerts().reduce((total, store) => total + store.pagination.total, 0),
  );
  readonly criticalCount = computed(() =>
    this.alerts().reduce((total, store) => total + store.criticalCount, 0),
  );

  constructor() {
    effect(() => {
      const threshold = this.preferences.current().lowStockThreshold;
      if (this.observedThreshold === undefined) {
        this.observedThreshold = threshold;
        return;
      }
      if (threshold === this.observedThreshold) return;
      this.observedThreshold = threshold;
      if (this.loading() || this.pageLoading()) this.refreshAfterLoad = true;
      else this.load();
    });
    this.load();
  }

  load(): void {
    if (this.loading() || this.pageLoading()) return;
    this.loading.set(true);
    this.error.set('');
    this.api
      .alerts()
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          this.loading.set(false);
          if (this.refreshAfterLoad) {
            this.refreshAfterLoad = false;
            this.load();
          }
        }),
      )
      .subscribe({
        next: (alerts) => this.alerts.set(alerts),
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  changePage(storeId: string, page: number): void {
    const store = this.alerts().find((item) => item.storeId === storeId);
    if (
      !store ||
      this.loading() ||
      this.pageLoading() ||
      page < 1 ||
      page > store.pagination.pages ||
      page === store.pagination.page
    )
      return;
    this.pageLoading.set(storeId);
    this.error.set('');
    this.api
      .alert(storeId, page)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          this.pageLoading.set(null);
          if (this.refreshAfterLoad) {
            this.refreshAfterLoad = false;
            this.load();
          }
        }),
      )
      .subscribe({
        next: (updated) =>
          this.alerts.update((stores) => stores.map((item) => (item.storeId === storeId ? updated : item))),
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
}
