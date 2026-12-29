import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import type { CommercialReceivable } from '../domain/commercial-dashboard.contract';
import { formatMoney } from '../domain/dashboard.contract';
import { CommercialDashboardApi } from '../infrastructure/commercial-dashboard.api';

@Component({
  selector: 'app-commercial-due-dialog',
  imports: [FeedbackComponent, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal label="Fixer l’échéance" (closed)="close()">
      <form class="panel ui-confirm validation-dialog" (submit)="$event.preventDefault(); save(day.value)">
        <h2>Fixer l’échéance</h2>
        <p class="muted">
          {{ debt().customer }} · {{ debt().number }}<br />
          Reste à payer : <strong>{{ money(debt().outstanding) }}</strong>
        </p>
        <label class="ui-field"
          >Date promise par le client
          <input #day type="date" required [value]="debt().dueAt?.slice(0, 10) ?? ''" />
        </label>
        <app-feedback [message]="error()" kind="error" />
        <div class="ui-actions">
          <button type="submit" class="primary" [disabled]="busy()">Enregistrer</button>
          <button type="button" class="secondary" [disabled]="busy()" (click)="close()">Annuler</button>
        </div>
      </form>
    </app-modal>
  `,
})
export class CommercialDueDialogComponent {
  private readonly api = inject(CommercialDashboardApi);
  private readonly destroy = inject(DestroyRef);
  readonly debt = input.required<CommercialReceivable>();
  readonly saved = output<void>();
  readonly cancelled = output<void>();
  readonly busy = signal(false);
  readonly error = signal('');
  readonly money = formatMoney;

  close(): void {
    if (!this.busy()) this.cancelled.emit();
  }

  save(day: string): void {
    if (this.busy()) return;
    this.error.set('');
    if (!day) {
      this.error.set('Choisissez une date.');
      return;
    }
    this.busy.set(true);
    this.api
      .setDueDate(this.debt().orderId, day)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: () => this.saved.emit(),
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
}
