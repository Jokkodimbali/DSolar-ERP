import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  input,
  output,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, type Observable } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { ApplicationDatePipe } from '../../../shared/ui/application-date.pipe';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { formatMoney } from '../../dashboard/domain/dashboard.contract';
import type { OpenCashSession } from '../../expenses/domain/expense.contract';
import { ExpensesApi } from '../../expenses/infrastructure/expenses.api';
import { paymentMethods, type PaymentMethod } from '../../sales/domain/payment.contract';
import { cashInput, cents } from '../../treasury/domain/treasury.contract';
import type { SupplierInvoiceListItem } from '../domain/supplier-invoice.contract';
import { SupplierInvoicesApi } from '../infrastructure/supplier-invoices.api';

/** Paiements d'une facture fournisseur : saisie, historique et annulation motivée. */
@Component({
  selector: 'app-supplier-invoice-payments',
  imports: [ApplicationDatePipe, FeedbackComponent, ModalComponent],
  templateUrl: './supplier-invoice-payments.component.html',
  styleUrl: './supplier-invoice-payments.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SupplierInvoicePaymentsComponent implements OnInit {
  readonly supplierId = input.required<string>();
  readonly invoice = input.required<SupplierInvoiceListItem>();
  readonly changed = output<void>();
  readonly closed = output<void>();
  private readonly api = inject(SupplierInvoicesApi);
  private readonly cash = inject(ExpensesApi);
  private readonly destroy = inject(DestroyRef);
  // Conservée tant que la saisie ne change pas, pour ne jamais payer deux fois.
  private operationKey = '';
  readonly busy = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly mode = signal<PaymentMethod>('BANK_TRANSFER');
  readonly sessions = signal<OpenCashSession[]>([]);
  readonly reversing = signal<string | null>(null);
  readonly money = formatMoney;
  readonly methods = paymentMethods;
  readonly methodKeys = Object.keys(paymentMethods) as PaymentMethod[];

  ngOnInit(): void {
    this.cash
      .openSessions()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (sessions) => this.sessions.set(sessions),
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  changedInput(): void {
    this.operationKey = '';
    this.error.set('');
  }

  pay(form: HTMLFormElement): void {
    if (this.busy()) return;
    const value = new FormData(form);
    const method = this.mode();
    let amount: string;
    try {
      amount = cashInput(String(value.get('amount')));
    } catch {
      this.error.set('Indiquez un montant positif avec deux décimales maximum.');
      return;
    }
    if (cents(amount) > cents(this.invoice().remaining)) {
      this.error.set('Le paiement dépasse le reste dû sur cette facture.');
      return;
    }
    const sessionId = String(value.get('sessionId') ?? '');
    const reference = String(value.get('reference') ?? '').trim();
    if (method === 'CASH' ? !sessionId : !reference) {
      this.error.set(
        method === 'CASH' ? 'Choisissez la caisse ouverte.' : 'Indiquez la référence du paiement.',
      );
      return;
    }
    this.operationKey ||= crypto.randomUUID();
    this.send(
      this.api.pay(this.supplierId(), this.invoice().id, {
        amount,
        method,
        operationKey: this.operationKey,
        ...(method === 'CASH' ? { sessionId } : { reference }),
      }),
      'Paiement enregistré.',
      () => form.reset(),
    );
  }

  reverse(paymentId: string, reason: string): void {
    if (this.busy()) return;
    if (!reason.trim()) {
      this.error.set('Indiquez le motif de l’annulation.');
      return;
    }
    this.send(
      this.api.reversePayment(this.supplierId(), this.invoice().id, paymentId, reason.trim()),
      'Paiement annulé.',
      () => this.reversing.set(null),
    );
  }

  private send(request: Observable<unknown>, message: string, done: () => void): void {
    this.busy.set(true);
    this.error.set('');
    this.success.set('');
    request
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: () => {
          this.operationKey = '';
          done();
          this.success.set(message);
          this.changed.emit();
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
}
