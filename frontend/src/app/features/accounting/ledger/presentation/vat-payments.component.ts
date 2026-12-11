import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { errorMessage } from '../../../../core/api/http-error';
import { ApplicationDatePipe } from '../../../../shared/ui/application-date.pipe';
import { FeedbackComponent } from '../../../../shared/ui/feedback.component';
import { formatMoney } from '../../../dashboard/domain/dashboard.contract';
import { cashInput, cents } from '../../../treasury/domain/treasury.contract';
import { vatPaymentMethods, type VatPaymentMethod, type VatStatement } from '../domain/monthly-vat.contract';
import { MonthlyVatApi } from '../infrastructure/monthly-vat.api';

/** TVA des mois terminés restant à verser à l'État, et versements déjà faits. */
@Component({
  selector: 'app-vat-payments',
  imports: [ApplicationDatePipe, FeedbackComponent],
  templateUrl: './vat-payments.component.html',
  styleUrl: './vat-sections.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VatPaymentsComponent {
  readonly due = input.required<VatStatement['due']>();
  readonly paid = output<void>();
  private readonly api = inject(MonthlyVatApi);
  private readonly destroy = inject(DestroyRef);
  // Conservée tant que la saisie ne change pas, pour ne jamais enregistrer deux fois.
  private operationKey = '';
  readonly busy = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly money = formatMoney;
  readonly methods = Object.entries(vatPaymentMethods) as [VatPaymentMethod, string][];

  changed(): void {
    this.operationKey = '';
    this.error.set('');
  }

  pay(form: HTMLFormElement): void {
    if (this.busy()) return;
    const value = new FormData(form);
    const reference = String(value.get('reference')).trim();
    let amount: string;
    try {
      amount = cashInput(String(value.get('amount')));
    } catch {
      this.error.set('Indiquez un montant positif avec deux décimales maximum.');
      return;
    }
    if (!reference) {
      this.error.set('Indiquez la référence du versement.');
      return;
    }
    if (cents(amount) > cents(this.due().outstanding)) {
      this.error.set('Le versement dépasse la TVA restant due.');
      return;
    }
    this.operationKey ||= crypto.randomUUID();
    this.busy.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .pay({
        amount,
        method: String(value.get('method')) as VatPaymentMethod,
        reference,
        operationKey: this.operationKey,
      })
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: () => {
          this.operationKey = '';
          form.reset();
          this.success.set('Versement de TVA enregistré.');
          this.paid.emit();
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
}
