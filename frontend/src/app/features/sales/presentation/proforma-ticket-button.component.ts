import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import { openTicketWindow, POPUP_BLOCKED, printCashTicket, requestTicket } from './cash-ticket-printer';

/** Imprime le ticket de caisse d’une vente entièrement payée. */
@Component({
  selector: 'app-proforma-ticket-button',
  imports: [UiIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (session.can('sales.manage')) {
      <button
        type="button"
        class="secondary action-ticket"
        [class.table-action]="compact()"
        [class.table-action--view]="compact()"
        [class.table-action--icon]="compact()"
        [attr.title]="compact() ? 'Imprimer le ticket' : null"
        [attr.aria-label]="compact() ? 'Imprimer le ticket' : null"
        [disabled]="busy()"
        (click)="print()"
      >
        <app-ui-icon name="receipt" /> {{ busy() ? 'Préparation…' : 'Imprimer le ticket' }}
      </button>
    }
  `,
})
export class ProformaTicketButtonComponent {
  readonly sourceId = input.required<string>();
  readonly source = input<'order' | 'proforma'>('proforma');
  readonly compact = input(false);
  readonly feedbackMessage = output<string>();
  readonly session = inject(SessionService);
  readonly busy = signal(false);
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);

  print(): void {
    if (this.busy()) return;
    this.feedbackMessage.emit('');
    const popup = openTicketWindow();
    if (!popup) {
      this.feedbackMessage.emit(POPUP_BLOCKED);
      return;
    }
    this.busy.set(true);
    requestTicket(this.http, this.source(), this.sourceId())
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (ticket) => printCashTicket(popup, ticket),
        error: (error: unknown) => {
          popup.close();
          this.feedbackMessage.emit(errorMessage(error));
        },
      });
  }
}
