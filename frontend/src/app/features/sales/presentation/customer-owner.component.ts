import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { CommercialDashboardApi } from '../../dashboard/infrastructure/commercial-dashboard.api';
import type { ManagedUser } from '../../users/domain/users.contract';
import type { Customer } from '../domain/customer.contract';

/** Confie un client à un commercial ; réservé à l’administrateur. */
@Component({
  selector: 'app-customer-owner',
  imports: [FeedbackComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ui-toolbar" (submit)="$event.preventDefault(); save(owner.value)">
      <label class="ui-field"
        >{{ customer().commercial ? 'Confier à un autre commercial' : 'Attribuer à un commercial' }}
        <select #owner required [disabled]="busy()">
          <option value="">Choisir un commercial</option>
          @for (user of choices(); track user.id) {
            <option [value]="user.id">{{ user.nomComplet }}</option>
          }
        </select>
      </label>
      <button type="submit" class="primary" [disabled]="busy()">Attribuer</button>
    </form>
    <p class="muted small">
      Les devis et les commandes en cours de l’ancien responsable suivent le client. Les ventes déjà payées et
      celles des autres commerciaux restent à ceux qui les ont faites.
    </p>
    <app-feedback [message]="error()" kind="error" />
  `,
})
export class CustomerOwnerComponent {
  private readonly api = inject(CommercialDashboardApi);
  private readonly destroy = inject(DestroyRef);
  readonly customer = input.required<Customer>();
  readonly commercials = input.required<readonly ManagedUser[]>();
  readonly assigned = output<void>();
  readonly choices = computed(() =>
    this.commercials().filter(
      (user) => user.status === 'ACTIVE' && user.id !== this.customer().commercial?.id,
    ),
  );
  readonly busy = signal(false);
  readonly error = signal('');

  save(commercialId: string): void {
    if (this.busy() || !commercialId) return;
    this.busy.set(true);
    this.error.set('');
    this.api
      .assignCustomer(this.customer().id, commercialId)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: () => this.assigned.emit(),
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
}
