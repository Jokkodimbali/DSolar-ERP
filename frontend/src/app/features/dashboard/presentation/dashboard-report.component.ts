import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  type OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { errorMessage } from '../../../core/api/http-error';
import type { ReportDefinition, ReportView } from '../domain/dashboard-reports.contract';
import { DashboardReportsApi } from '../infrastructure/dashboard-reports.api';
import { auditActionLabel, auditEntityLabel } from '../../audit/presentation/audit-labels';
import { ApplicationPreferencesService } from '../../settings/application/application-preferences.service';

const CSV_FILE_NAMES: Record<string, string> = {
  'receivables.csv': 'creances.csv',
  'store-sales.csv': 'ventes-par-magasin.csv',
  'stock-valuation.csv': 'valorisation-du-stock.csv',
};

@Component({
  selector: 'app-dashboard-report',
  imports: [FeedbackComponent, EmptyStateComponent, UiIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard-report.component.html',
})
export class DashboardReportComponent implements OnInit {
  readonly definition = input.required<ReportDefinition>();
  readonly compact = input(false);
  readonly actionLabel = auditActionLabel;
  readonly entityLabel = auditEntityLabel;
  private readonly api = inject(DashboardReportsApi);
  private readonly destroy = inject(DestroyRef);
  private readonly preferences = inject(ApplicationPreferencesService);
  readonly year = signal(Math.min(2100, Math.max(2000, new Date().getFullYear())));
  readonly years = Array.from({ length: this.year() - 1999 }, (_, index) => this.year() - index);
  readonly limit = signal(20);
  readonly data = signal<ReportView | null>(null);
  readonly loading = signal(false);
  readonly exporting = signal(false);
  readonly error = signal('');
  readonly exportError = signal('');
  private observedTimeZone?: string;
  private refreshAfterLoad = false;

  constructor() {
    effect(() => {
      const timeZone = this.preferences.timeZone();
      if (this.observedTimeZone === undefined) {
        this.observedTimeZone = timeZone;
        return;
      }
      if (timeZone === this.observedTimeZone) return;
      this.observedTimeZone = timeZone;
      if (this.loading()) this.refreshAfterLoad = true;
      else this.load();
    });
  }

  ngOnInit(): void {
    if (this.definition().path === 'top-products') this.limit.set(10);
    this.load();
  }

  chartIsEmpty(chart: NonNullable<ReportView['chart']>): boolean {
    return chart.every((bar) => bar.height === 0);
  }

  changeYear(value: string): void {
    const year = Number(value);
    if (!this.years.includes(year) || this.loading()) return;
    this.year.set(year);
    this.load();
  }

  changeLimit(value: string): void {
    const limit = Number(value);
    if (![10, 20, 50].includes(limit) || this.loading()) return;
    this.limit.set(limit);
    this.load();
  }

  load(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set('');
    this.api
      .report(this.definition(), this.year(), this.limit())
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
        next: (value) => this.data.set(value),
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  download(): void {
    const name = this.definition().exportName;
    if (!name || this.exporting()) return;
    this.exporting.set(true);
    this.exportError.set('');
    this.api
      .export(name)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.exporting.set(false)),
      )
      .subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = CSV_FILE_NAMES[name] ?? name;
          anchor.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        },
        error: (error: unknown) => this.exportError.set(errorMessage(error)),
      });
  }
}
