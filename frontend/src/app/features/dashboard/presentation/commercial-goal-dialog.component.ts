import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { goalAmount, type CommercialFigures } from '../domain/commercial-dashboard.contract';
import { CommercialDashboardApi } from '../infrastructure/commercial-dashboard.api';

@Component({
  selector: 'app-commercial-goal-dialog',
  imports: [FeedbackComponent, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal label="Fixer les objectifs" (closed)="close()">
      <form
        class="panel ui-confirm validation-dialog"
        (submit)="$event.preventDefault(); save(revenue.value, sales.value, collected.value)"
      >
        <h2>Fixer les objectifs</h2>
        <p class="muted">
          {{ name() }} · {{ monthLabel() }}<br />
          Laissez vide un objectif que vous ne voulez pas fixer.
        </p>
        <label class="ui-field"
          >Chiffre d’affaires (FCFA)
          <input
            #revenue
            inputmode="decimal"
            maxlength="22"
            autocomplete="off"
            [value]="shown(targets().revenue)"
          />
        </label>
        <label class="ui-field"
          >Nombre de ventes
          <input
            #sales
            inputmode="numeric"
            maxlength="6"
            autocomplete="off"
            [value]="targets().sales || ''"
          />
        </label>
        <label class="ui-field"
          >Encaissements (FCFA)
          <input
            #collected
            inputmode="decimal"
            maxlength="22"
            autocomplete="off"
            [value]="shown(targets().collected)"
          />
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
export class CommercialGoalDialogComponent {
  private readonly api = inject(CommercialDashboardApi);
  private readonly destroy = inject(DestroyRef);
  readonly commercialId = input.required<string>();
  readonly name = input.required<string>();
  readonly month = input.required<string>();
  readonly monthLabel = input.required<string>();
  readonly targets = input.required<CommercialFigures['targets']>();
  readonly saved = output<void>();
  readonly cancelled = output<void>();
  readonly busy = signal(false);
  readonly error = signal('');

  shown(value: string): string {
    return Number(value) ? value.replace(/\.00$/, '').replace('.', ',') : '';
  }

  close(): void {
    if (!this.busy()) this.cancelled.emit();
  }

  save(revenue: string, sales: string, collected: string): void {
    if (this.busy()) return;
    this.error.set('');
    try {
      const count = sales.replace(/\s/g, '') || '0';
      if (!/^\d{1,5}$/.test(count)) throw new Error('Saisissez un nombre de ventes entier.');
      const input = {
        month: this.month(),
        revenue: goalAmount(revenue),
        sales: Number(count),
        collected: goalAmount(collected),
      };
      this.busy.set(true);
      this.api
        .setGoal(this.commercialId(), input)
        .pipe(
          takeUntilDestroyed(this.destroy),
          finalize(() => this.busy.set(false)),
        )
        .subscribe({
          next: () => this.saved.emit(),
          error: (error: unknown) => this.error.set(errorMessage(error)),
        });
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Objectifs invalides.');
    }
  }
}
