import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { apiPath } from '../../../core/api/api-contract';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import type { PrintableTicket } from '../domain/cash-ticket-receipt';
import { openTicketWindow, POPUP_BLOCKED, printCashTicket } from './cash-ticket-printer';

/** Imprime le ticket de caisse de la commande issue d’un devis validé. */
@Component({
  selector: 'app-proforma-ticket-button',
  imports: [FeedbackComponent, UiIconComponent],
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
      <app-feedback [message]="error()" kind="error" />
    }
  `,
})
export class ProformaTicketButtonComponent {
  readonly proformaId = input.required<string>();
  readonly compact = input(false);
  readonly session = inject(SessionService);
  readonly busy = signal(false);
  readonly error = signal('');
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);

  print(): void {
    if (this.busy()) return;
    this.error.set('');
    const popup = openTicketWindow();
    if (!popup) {
      this.error.set(POPUP_BLOCKED);
      return;
    }
    this.busy.set(true);
    this.http
      .post<PrintableTicket>(apiPath('/sales-records/tickets/proforma/' + this.proformaId()), {})
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (ticket) => printCashTicket(popup, ticket),
        error: (error: unknown) => {
          popup.close();
          this.error.set(errorMessage(error));
        },
      });
  }
}
