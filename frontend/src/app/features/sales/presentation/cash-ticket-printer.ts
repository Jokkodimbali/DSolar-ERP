import type { HttpClient } from '@angular/common/http';
import { apiPath } from '../../../core/api/api-contract';
import { cashTicketHtml, type PrintableTicket } from '../domain/cash-ticket-receipt';

/** Ticket d’une vente entièrement payée, désignée par sa commande ou son devis. */
export const requestTicket = (http: HttpClient, source: 'order' | 'proforma', id: string) =>
  http.post<PrintableTicket>(apiPath(`/sales-records/tickets/${source}/${id}`), {});

export const POPUP_BLOCKED = 'Autorisez les fenêtres surgissantes pour imprimer le ticket.';

/** À appeler pendant le clic : ouverte plus tard, la fenêtre serait bloquée par le navigateur. */
export const openTicketWindow = () => window.open('', '_blank', 'width=380,height=700');

export function printCashTicket(popup: Window, ticket: PrintableTicket): void {
  popup.document.write(cashTicketHtml(ticket));
  popup.document.close();
  // Lancée depuis l'application : la politique de sécurité interdit tout script dans le ticket.
  setTimeout(() => {
    popup.focus();
    popup.print();
  }, 150);
}
