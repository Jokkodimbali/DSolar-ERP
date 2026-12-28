import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, type Subscription } from 'rxjs';
import { errorMessage } from '../../../../core/api/http-error';
import { FeedbackComponent } from '../../../../shared/ui/feedback.component';
import { saveFile } from '../../../../shared/ui/save-file';
import { UiIconComponent } from '../../../../shared/ui/ui-icon.component';
import { formatMoney } from '../../../dashboard/domain/dashboard.contract';
import type { VatStatement } from '../domain/monthly-vat.contract';
import type { DocumentFormat } from '../infrastructure/document-type';
import { MonthlyVatApi } from '../infrastructure/monthly-vat.api';
import { VatDocumentsComponent } from './vat-documents.component';
import { VatPaymentsComponent } from './vat-payments.component';
import { PageHeaderComponent } from '../../../../shared/ui/page-header.component';

@Component({
  selector: 'app-monthly-vat-page',
  imports: [
    PageHeaderComponent,
    FeedbackComponent,
    UiIconComponent,
    VatDocumentsComponent,
    VatPaymentsComponent,
  ],
  templateUrl: './monthly-vat.page.html',
  styleUrl: './monthly-vat.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MonthlyVatPage {
  private readonly api = inject(MonthlyVatApi);
  private readonly destroy = inject(DestroyRef);
  private request?: Subscription;
  readonly month = signal(new Date().toISOString().slice(0, 7));
  readonly loading = signal(false);
  readonly exporting = signal<DocumentFormat | null>(null);
  readonly error = signal('');
  readonly statement = signal<VatStatement | null>(null);
  readonly money = formatMoney;

  constructor() {
    this.load();
  }

  selectMonth(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return;
    this.month.set(value);
    this.statement.set(null);
    this.load();
  }

  load(): void {
    // Une période choisie entre-temps remplace la demande précédente.
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set('');
    this.request = this.api
      .statement(this.month())
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (value) => this.statement.set(value),
        error: (error: unknown) => {
          this.statement.set(null);
          this.error.set(errorMessage(error));
        },
      });
  }

  download(format: DocumentFormat): void {
    if (this.exporting()) return;
    const month = this.month();
    this.exporting.set(format);
    this.error.set('');
    this.api
      .export(month, format)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.exporting.set(null)),
      )
      .subscribe({
        next: (blob) => saveFile(blob, `tva-${month}.${format}`),
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
}
