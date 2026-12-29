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
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { formatMoney } from '../../dashboard/domain/dashboard.contract';
import { customerReturnCommand, type ReturnableLine } from '../domain/customer-return';
import { paymentMethods, type PaymentMethod } from '../domain/payment.contract';
import { CreditNotesApi } from '../infrastructure/credit-notes.api';

@Component({
  selector: 'app-customer-return-dialog',
  imports: [FeedbackComponent, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal label="Retour client" [wide]="true" (closed)="close()">
      <form class="panel ui-confirm" (submit)="$event.preventDefault(); submit()">
        <h2>Retour client</h2>
        <p class="muted">
          Un avoir est créé. Si le client a payé plus qu’il ne doit après ce retour, la différence lui est
          rendue.
        </p>
        @if (loading()) {
          <p role="status">Chargement des articles…</p>
        } @else if (done(); as message) {
          <app-feedback [message]="message" kind="success" />
        } @else if (lines().length) {
          @for (line of lines(); track line.invoiceLineId) {
            <label class="ui-field">
              {{ line.productName }} — livré {{ line.delivered }}, déjà rendu {{ line.returned }}
              <input
                inputmode="numeric"
                maxlength="15"
                autocomplete="off"
                [placeholder]="
                  line.returnable ? 'Quantité rendue (' + line.returnable + ' au maximum)' : 'Rien à rendre'
                "
                [disabled]="!line.returnable"
                (input)="set(line.invoiceLineId, $any($event.target).value)"
              />
            </label>
          }
          <label>
            <input
              type="checkbox"
              [checked]="restock()"
              (change)="restock.set($any($event.target).checked); renew()"
            />
            Remettre les articles en stock (décochez s’ils sont abîmés)
          </label>
          <label class="ui-field">
            Motif du retour
            <input
              maxlength="500"
              required
              [value]="reason()"
              (input)="reason.set($any($event.target).value); renew()"
            />
          </label>
          <label class="ui-field">
            Remboursement éventuel par
            <select (change)="method.set($any($event.target).value); renew()">
              @for (item of methods; track item) {
                <option [value]="item">{{ labels[item] }}</option>
              }
            </select>
          </label>
        }
        <app-feedback [message]="error()" kind="error" />
        <div class="ui-actions">
          @if (!done() && lines().length) {
            <button type="submit" class="primary" [disabled]="busy() || loading()">
              Enregistrer le retour
            </button>
          }
          <button type="button" class="secondary" [disabled]="busy()" (click)="close()">
            {{ done() ? 'Fermer' : 'Annuler' }}
          </button>
        </div>
      </form>
    </app-modal>
  `,
})
export class CustomerReturnDialogComponent implements OnInit {
  private readonly api = inject(CreditNotesApi);
  private readonly destroy = inject(DestroyRef);
  readonly invoiceId = input.required<string>();
  readonly closed = output<boolean>();
  readonly lines = signal<ReturnableLine[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly done = signal('');
  readonly restock = signal(true);
  readonly reason = signal('');
  readonly method = signal<PaymentMethod>('CASH');
  readonly methods = Object.keys(paymentMethods) as PaymentMethod[];
  readonly labels = paymentMethods;
  private quantities: Record<string, string> = {};
  private key = crypto.randomUUID();

  ngOnInit(): void {
    this.api
      .returnOptions(this.invoiceId())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (lines) => {
          this.lines.set(lines);
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.error.set(errorMessage(error));
          this.loading.set(false);
        },
      });
  }

  set(line: string, quantity: string): void {
    this.quantities = { ...this.quantities, [line]: quantity };
    this.renew();
  }

  renew(): void {
    this.key = crypto.randomUUID();
  }

  close(): void {
    if (!this.busy()) this.closed.emit(!!this.done());
  }

  submit(): void {
    if (this.busy()) return;
    this.error.set('');
    let command;
    try {
      command = customerReturnCommand(
        this.lines(),
        this.quantities,
        this.reason(),
        this.restock(),
        this.method(),
        this.key,
      );
    } catch (error: unknown) {
      this.error.set((error as Error).message);
      return;
    }
    this.busy.set(true);
    this.api
      .customerReturn(this.invoiceId(), command)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (result) => {
          this.done.set(
            `Retour enregistré : avoir ${result.number} de ${formatMoney(result.amount)}.` +
              (Number(result.refunded) > 0 ? ` À rendre au client : ${formatMoney(result.refunded)}.` : ''),
          );
          this.busy.set(false);
        },
        error: (error: unknown) => {
          this.error.set(errorMessage(error));
          this.busy.set(false);
        },
      });
  }
}
