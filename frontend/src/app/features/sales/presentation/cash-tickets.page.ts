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
import { paymentMethods } from '../domain/payment.contract';
import { PluralPipe } from '../../../shared/ui/plural.pipe';

interface TicketSnapshot {
  type: 'ORDER' | 'INVOICE' | 'PAYMENT';
  reference: string;
  customer: string;
  amount: string;
  orderTotal: string | null;
  method: string | null;
  issuedAt: string;
  cashier: string;
  company: { tradeName: string; legalName: string; address: string; phone: string; taxId: string } | null;
  lines: { name: string; quantity: string; total: string }[];
}
interface Ticket {
  id: string;
  number: string;
  sequence: number;
  businessDate: string;
  snapshot: TicketSnapshot;
}

const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[char] ?? char,
  );
const ticketDate = (value: string) =>
  new Intl.DateTimeFormat('fr-SN', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Africa/Dakar',
  }).format(new Date(value));
const methodLabel = (method: string) =>
  method in paymentMethods ? paymentMethods[method as keyof typeof paymentMethods] : 'Autre';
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
                  <td>{{ label(ticket.snapshot.type) }}</td>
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
  imports: [ApplicationDatePipe, EmptyStateComponent, FeedbackComponent, PageHeaderComponent, PluralPipe],
})
export class CashTicketsPage {
  private readonly http = inject(HttpClient);
  readonly session = inject(SessionService);
  readonly day = signal(todayDakar());
  readonly tickets = signal<Ticket[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly label = (type: TicketSnapshot['type']) =>
    ({ ORDER: 'Commande', INVOICE: 'Facture', PAYMENT: 'Règlement' })[type];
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
    const data = ticket.snapshot;
    const popup = window.open('', '_blank', 'width=380,height=700');
    if (!popup) {
      this.error.set('Autorisez les fenêtres surgissantes pour imprimer le ticket.');
      return;
    }
    const rows = data.lines
      .map(
        (line) =>
          `<tr><td>${escapeHtml(line.name)}<br><small>${escapeHtml(line.quantity)}</small></td><td>${escapeHtml(formatMoney(line.total))}</td></tr>`,
      )
      .join('');
    popup.document
      .write(`<!doctype html><html lang="fr"><head><meta charset="UTF-8"><title>${escapeHtml(ticket.number)}</title><style>
      @page { size: 80mm auto; margin: 0; } * { box-sizing: border-box; } body { width: 72mm; margin: 0 auto; padding: 4mm 0; color: #000; font: 11px Arial, sans-serif; }
      h1 { font-size: 16px; margin: 0 0 4mm; text-align: center; } p { margin: 2mm 0; } .center { text-align: center; } .divider { border-top: 1px dashed #000; margin: 3mm 0; }
      table { width: 100%; border-collapse: collapse; } td { padding: 2mm 0; vertical-align: top; } td:last-child { text-align: right; white-space: nowrap; } strong { font-size: 13px; }
    </style></head><body>
      <h1>${escapeHtml(data.company?.tradeName || data.company?.legalName || 'D-Solar and Agri')}</h1>
      <p class="center">${escapeHtml(data.company?.address)}<br>${escapeHtml(data.company?.phone)}<br>NINEA : ${escapeHtml(data.company?.taxId)}</p>
      <div class="divider"></div><p>Ticket ${escapeHtml(ticket.number)}<br>${escapeHtml(ticketDate(data.issuedAt))}<br>${escapeHtml(this.label(data.type))} : ${escapeHtml(data.reference)}<br>Client : ${escapeHtml(data.customer)}<br>Caissier : ${escapeHtml(data.cashier)}</p>
      <div class="divider"></div><table>${rows}</table><div class="divider"></div>
      <p><strong>Montant : ${escapeHtml(formatMoney(data.amount))}</strong></p>${data.method ? `<p>Mode de paiement : ${escapeHtml(methodLabel(data.method))}</p>` : ''}
      <div class="divider"></div><p class="center">Merci de votre confiance</p>
      <script>window.onload=()=>setTimeout(()=>window.print(),150);<\/script></body></html>`);
    popup.document.close();
  }
}
