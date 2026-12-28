import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { apiPath } from '../../../core/api/api-contract';
import { errorMessage } from '../../../core/api/http-error';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { SessionService } from '../../auth/application/session.service';
import { ApplicationDatePipe } from '../../../shared/ui/application-date.pipe';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { formatMoney } from '../../dashboard/domain/dashboard.contract';
import { cashTicketHtml, ticketTypeLabel, type PrintableTicket } from '../domain/cash-ticket-receipt';
import { PluralPipe } from '../../../shared/ui/plural.pipe';
import { StatusBadgeComponent } from '../../../shared/ui/status-badge.component';

interface Ticket extends PrintableTicket {
  id: string;
  sequence: number;
  businessDate: string;
}

const todayDakar = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Dakar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};

@Component({
  selector: 'app-cash-tickets-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      eyebrow="VENTES"
      heading="Tickets de caisse"
      description="Tickets numérotés chaque jour à partir de 1."
    >
      @if (session.can('sales.manage')) {
        <button type="button" class="secondary" (click)="sync()" [disabled]="loading()">
          Récupérer les tickets manquants
        </button>
      }
    </app-page-header>
    <app-feedback [message]="error()" kind="error" />
    <section class="panel" aria-label="Tickets de la journée">
      <div class="ui-toolbar">
        <label class="ui-field"
          >Journée <input type="date" [value]="day()" (change)="changeDay($event)"
        /></label>
        <button type="button" class="secondary" (click)="load()" [disabled]="loading()">Actualiser</button>
      </div>
      @if (loading()) {
        <p role="status">Chargement des tickets…</p>
      } @else if (!tickets().length) {
        <app-empty-state
          heading="Aucun ticket pour cette journée"
          description="Choisissez une autre date ou récupérez les tickets manquants."
        />
      } @else {
        <p class="list-summary">
          <strong>{{ tickets().length }}</strong> {{ tickets().length | plural: 'ticket' }}
        </p>
        <div class="ui-table" role="region" aria-label="Liste des tickets" tabindex="0">
          <table>
            <thead>
              <tr>
                <th scope="col">Numéro</th>
                <th scope="col">Heure</th>
                <th scope="col">Opération</th>
                <th scope="col">Référence</th>
                <th scope="col">Client</th>
                <th scope="col">Montant</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (ticket of tickets(); track ticket.id) {
                <tr>
                  <td>{{ ticket.number }}</td>
                  <td>{{ ticket.snapshot.issuedAt | appDate: 'HH:mm' }}</td>
                  <td>
                    {{ label(ticket.snapshot.type) }}
                    @if (ticket.cancelled) {
                      <app-status-badge label="Annulé" />
                    }
                  </td>
                  <td>{{ ticket.snapshot.reference }}</td>
                  <td>{{ ticket.snapshot.customer }}</td>
                  <td>{{ format(ticket.snapshot.amount) }}</td>
                  <td>
                    <button
                      type="button"
                      class="secondary table-action table-action--view"
                      (click)="print(ticket)"
                    >
                      Imprimer
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
  imports: [
    ApplicationDatePipe,
    EmptyStateComponent,
    FeedbackComponent,
    PageHeaderComponent,
    PluralPipe,
    StatusBadgeComponent,
  ],
})
export class CashTicketsPage {
  private readonly http = inject(HttpClient);
  readonly session = inject(SessionService);
  readonly day = signal(todayDakar());
  readonly tickets = signal<Ticket[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly label = ticketTypeLabel;
  readonly format = formatMoney;

  constructor() {
    this.load();
  }

  changeDay(event: Event) {
    this.day.set((event.target as HTMLInputElement).value);
    this.load();
  }

  load() {
    if (!this.day()) return;
    this.loading.set(true);
    this.error.set('');
    this.http
      .get<Ticket[]>(apiPath(`/sales-records/tickets?day=${encodeURIComponent(this.day())}`))
      .subscribe({
        next: (items) => {
          this.tickets.set(items);
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.error.set(errorMessage(error));
          this.loading.set(false);
        },
      });
  }

  sync() {
    this.loading.set(true);
    this.error.set('');
    this.http.post<{ saved: number }>(apiPath('/sales-records/tickets/sync'), {}).subscribe({
      next: () => this.load(),
      error: (error: unknown) => {
        this.error.set(errorMessage(error));
        this.loading.set(false);
      },
    });
  }

  print(ticket: Ticket) {
    const popup = window.open('', '_blank', 'width=380,height=700');
    if (!popup) {
      this.error.set('Autorisez les fenêtres surgissantes pour imprimer le ticket.');
      return;
    }
    popup.document.write(cashTicketHtml(ticket));
    popup.document.close();
    // Lancée depuis l'application : la politique de sécurité interdit tout script dans le ticket.
    setTimeout(() => {
      popup.focus();
      popup.print();
    }, 150);
  }
}
