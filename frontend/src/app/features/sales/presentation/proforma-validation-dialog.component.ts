import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { formatMoney } from '../../dashboard/domain/dashboard.contract';
import { paymentMethods, type PaymentMethod } from '../domain/payment.contract';
import { validationPayment, type ValidationPayment } from '../domain/validation-payment';

@Component({
  selector: 'app-proforma-validation-dialog',
  imports: [FeedbackComponent, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal label="Valider le devis" (closed)="cancelled.emit()">
      <form
        class="panel ui-confirm validation-dialog"
        (submit)="$event.preventDefault(); submit(method.value)"
      >
        <h2>Valider le devis</h2>
        <p class="muted">
          Total à payer : <strong>{{ money(total()) }}</strong>
        </p>
        <fieldset class="validation-mode">
          <legend class="sr-only">Paiement</legend>
          <label>
            <input type="radio" name="mode" [checked]="mode() === 'FULL'" (change)="mode.set('FULL')" />
            <span
              ><strong>Paiement total</strong><small>La facture est émise et le ticket imprimé.</small></span
            >
          </label>
          <label>
            <input type="radio" name="mode" [checked]="mode() === 'PARTIAL'" (change)="mode.set('PARTIAL')" />
            <span
              ><strong>En 2 tranches</strong><small>Facture et ticket quand le solde est payé.</small></span
            >
          </label>
        </fieldset>
        @if (mode() === 'PARTIAL') {
          <label class="ui-field">
            Première tranche (FCFA)
            <input
              inputmode="decimal"
              maxlength="19"
              autocomplete="off"
              required
              [value]="amount()"
              (input)="amount.set($any($event.target).value)"
            />
          </label>
          <label class="ui-field">
            Échéance du solde
            <input
              type="date"
              [min]="today"
              [value]="balanceDueAt()"
              (input)="balanceDueAt.set($any($event.target).value)"
            />
          </label>
        }
        <label class="ui-field">
          Mode de règlement
          <select #method>
            @for (item of methods; track item) {
              <option [value]="item">{{ labels[item] }}</option>
            }
          </select>
        </label>
        <app-feedback [message]="error()" kind="error" />
        <div class="ui-actions">
          <button type="submit" class="primary" [disabled]="busy()">Valider et encaisser</button>
          <button type="button" class="secondary" [disabled]="busy()" (click)="cancelled.emit()">
            Annuler
          </button>
        </div>
      </form>
    </app-modal>
  `,
})
export class ProformaValidationDialogComponent {
  readonly total = input.required<string>();
  readonly busy = input(false);
  readonly confirmed = output<ValidationPayment>();
  readonly cancelled = output<void>();
  readonly mode = signal<'FULL' | 'PARTIAL'>('FULL');
  readonly amount = signal('');
  readonly today = new Date().toISOString().slice(0, 10);
  /** Trente jours par défaut ; le vendeur peut la changer ou l’effacer. */
  readonly balanceDueAt = signal(new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10));
  readonly error = signal('');
  readonly methods = Object.keys(paymentMethods) as PaymentMethod[];
  readonly labels = paymentMethods;
  readonly money = formatMoney;

  submit(method: string): void {
    this.error.set('');
    try {
      this.confirmed.emit(
        validationPayment(this.mode(), this.total(), this.amount(), method, this.balanceDueAt()),
      );
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Paiement invalide.');
    }
  }
}
