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
import { finalize, Subject, catchError, debounceTime, of, startWith, switchMap } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import type { Customer } from '../../sales/domain/customer.contract';
import { CustomersApi } from '../../sales/infrastructure/customers.api';
import type { CommercialReceivable } from '../domain/commercial-dashboard.contract';
import { CommercialDashboardApi } from '../infrastructure/commercial-dashboard.api';

@Component({
  selector: 'app-commercial-reminder-dialog',
  imports: [FeedbackComponent, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal label="Programmer une relance" (closed)="close()">
      <form
        class="panel ui-confirm validation-dialog"
        (submit)="$event.preventDefault(); save(day.value, note.value)"
      >
        <h2>Programmer une relance</h2>
        @if (debt(); as item) {
          <p class="muted">{{ item.customer }} · {{ item.number }}</p>
        } @else {
          <label class="ui-field"
            >Rechercher un client
            <input
              #query
              type="search"
              maxlength="120"
              placeholder="Nom ou téléphone"
              (input)="searches.next(query.value)"
            />
          </label>
          <label class="ui-field"
            >Client
            <select #customer required (change)="customerId.set(customer.value)">
              <option value="" [selected]="!customerId()">Choisir un client</option>
              @for (item of customers(); track item.id) {
                <option [value]="item.id" [selected]="item.id === customerId()">{{ item.name }}</option>
              }
            </select>
          </label>
        }
        <label class="ui-field"
          >Date de la relance
          <input #day type="date" required [min]="today" [value]="today" />
        </label>
        <label class="ui-field"
          >Note
          <textarea #note required maxlength="500" placeholder="Ce qu’il faut dire ou demander"></textarea>
        </label>
        <app-feedback [message]="error()" kind="error" />
        <div class="ui-actions">
          <button type="submit" class="primary" [disabled]="busy()">Programmer</button>
          <button type="button" class="secondary" [disabled]="busy()" (click)="close()">Annuler</button>
        </div>
      </form>
    </app-modal>
  `,
})
export class CommercialReminderDialogComponent implements OnInit {
  private readonly api = inject(CommercialDashboardApi);
  private readonly customersApi = inject(CustomersApi);
  private readonly destroy = inject(DestroyRef);
  /** Créance à l’origine de la relance ; sans elle, l’utilisateur choisit le client. */
  readonly debt = input<CommercialReceivable | null>(null);
  readonly saved = output<void>();
  readonly cancelled = output<void>();
  readonly busy = signal(false);
  readonly error = signal('');
  readonly customers = signal<readonly Customer[]>([]);
  readonly customerId = signal('');
  readonly searches = new Subject<string>();
  readonly today = new Date().toISOString().slice(0, 10);

  ngOnInit(): void {
    if (this.debt()) return;
    this.searches
      .pipe(
        debounceTime(250),
        startWith(''),
        switchMap((search) =>
          this.customersApi.search(1, search.trim()).pipe(
            catchError((error: unknown) => {
              this.error.set(errorMessage(error));
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe((page) => {
        if (!page) return;
        this.customers.set(page.items);
        if (!page.items.some((item) => item.id === this.customerId())) this.customerId.set('');
      });
  }

  close(): void {
    if (!this.busy()) this.cancelled.emit();
  }

  save(dueAt: string, text: string): void {
    if (this.busy()) return;
    this.error.set('');
    const debt = this.debt();
    const customerId = debt?.customerId ?? this.customerId();
    const note = text.trim();
    if (!customerId || !dueAt || !note) {
      this.error.set('Choisissez un client et une date, puis écrivez une note.');
      return;
    }
    this.busy.set(true);
    this.api
      .createReminder({ customerId, dueAt, note, ...(debt ? { orderId: debt.orderId } : {}) })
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
