import { ApplicationDatePipe } from '../../../../shared/ui/application-date.pipe';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, map, of, switchMap } from 'rxjs';
import { errorMessage } from '../../../../core/api/http-error';
import { FeedbackComponent } from '../../../../shared/ui/feedback.component';
import { ModalComponent } from '../../../../shared/ui/modal.component';
import { UiIconComponent } from '../../../../shared/ui/ui-icon.component';
import { formatMoney } from '../../../dashboard/domain/dashboard.contract';
import { sourceLabel, type parseEntries, type parseWorkspace } from '../domain/ledger.contract';
import { LedgerApi } from '../infrastructure/ledger.api';

@Component({
  selector: 'app-ledger-page',
  imports: [ApplicationDatePipe, FeedbackComponent, ModalComponent, UiIconComponent],
  templateUrl: './ledger.page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LedgerPage {
  private readonly api = inject(LedgerApi);
  private readonly destroy = inject(DestroyRef);
  readonly workspace = signal<ReturnType<typeof parseWorkspace> | null>(null);
  readonly overview = signal<ReturnType<typeof parseWorkspace>['overview']>(null);
  readonly entries = signal<ReturnType<typeof parseEntries> | null>(null);
  readonly periodId = signal('');
  readonly accountId = signal('');
  readonly loading = signal(false);
  readonly exporting = signal<'pdf' | 'xlsx' | null>(null);
  readonly error = signal('');
  readonly success = signal('');
  readonly exportError = signal('');
  readonly stockImportOpen = signal(false);
  readonly stockImportBusy = signal(false);
  readonly money = formatMoney;
  readonly source = sourceLabel;
  readonly view = signal<'summary' | 'balance' | 'entries' | 'pending'>('summary');
  private cursors: (string | undefined)[] = [undefined];

  constructor() {
    this.load();
  }

  load(refresh = false, requestedPeriodId?: string): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set('');
    this.entries.set(null);
    this.cursors = [undefined];
    const periodId = requestedPeriodId ?? (this.periodId() || undefined);
    this.api
      .workspace(periodId, refresh)
      .pipe(
        switchMap((data) => {
          this.workspace.set(data);
          this.periodId.set(data.selectedPeriodId ?? '');
          const overview = data.overview;
          if (!overview || this.view() !== 'entries' || !data.selectedPeriodId)
            return of({ overview, entries: null as ReturnType<typeof parseEntries> | null });
          return this.api
            .entries(data.selectedPeriodId, this.accountId() || undefined)
            .pipe(map((entries) => ({ overview, entries })));
        }),
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: ({ overview, entries }) => {
          this.overview.set(overview);
          if (entries) this.entries.set(entries);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  select(id: string): void {
    if (this.loading() || !this.workspace()?.periods.some((period) => period.id === id)) return;
    this.periodId.set(id);
    this.accountId.set('');
    this.cursors = [undefined];
    this.overview.set(null);
    this.entries.set(null);
    this.view.set('summary');
    this.load(false, id);
  }

  setView(view: 'summary' | 'balance' | 'entries' | 'pending'): void {
    if (this.loading()) return;
    this.view.set(view);
    if (view === 'entries' && !this.entries()) this.readEntries([undefined]);
  }

  filter(accountId: string): void {
    if (this.loading() || (accountId && !this.workspace()?.accounts.some((item) => item.id === accountId)))
      return;
    this.accountId.set(accountId);
    this.readEntries([undefined]);
  }

  next(): void {
    const cursor = this.entries()?.nextCursor;
    if (cursor) this.readEntries([...this.cursors, cursor]);
  }

  previous(): void {
    if (this.cursors.length > 1) this.readEntries(this.cursors.slice(0, -1));
  }

  importOpeningStock(reference: string, rawLines: string): void {
    const status = this.workspace()?.stockOpening;
    if (!status?.canImport || !status.effectiveAt || this.loading() || this.stockImportBusy()) return;
    const lines = rawLines
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .filter((line, index) => !(index === 0 && /^magasin\s*;/i.test(line)))
      .map((line) => line.split(';').map((cell) => cell.trim()));
    if (
      !reference.trim() ||
      !lines.length ||
      lines.some((line) => line.length !== 4 || line.some((cell) => !cell))
    ) {
      this.error.set('Renseignez une référence et des lignes au format magasin;produit;quantité;valeur.');
      return;
    }
    this.error.set('');
    this.success.set('');
    this.stockImportBusy.set(true);
    this.api
      .importOpeningStock(
        status.effectiveAt,
        reference.trim(),
        lines.map((line) => ({
          storeCode: line[0] ?? '',
          productSku: line[1] ?? '',
          quantity: line[2] ?? '',
          value: line[3] ?? '',
        })),
      )
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.stockImportBusy.set(false)),
      )
      .subscribe({
        next: () => {
          this.stockImportOpen.set(false);
          this.success.set(
            'Valorisation initiale importée. La contrepartie est conservée en compte d’attente et doit être rapprochée avant clôture.',
          );
          this.load(true);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  get pageNumber(): number {
    return this.cursors.length;
  }

  download(format: 'pdf' | 'xlsx'): void {
    const periodId = this.periodId();
    if (!periodId || this.exporting()) return;
    this.exporting.set(format);
    this.exportError.set('');
    this.api
      .export(periodId, format)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.exporting.set(null)),
      )
      .subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = `dossier-comptable-${periodId}.${format}`;
          anchor.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        },
        error: (error: unknown) => this.exportError.set(errorMessage(error)),
      });
  }

  private readEntries(cursors: (string | undefined)[]): void {
    if (this.loading() || !this.periodId()) return;
    this.loading.set(true);
    this.error.set('');
    this.entries.set(null);
    this.api
      .entries(this.periodId(), this.accountId() || undefined, cursors[cursors.length - 1])
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (entries) => {
          this.cursors = cursors;
          this.entries.set(entries);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
}
