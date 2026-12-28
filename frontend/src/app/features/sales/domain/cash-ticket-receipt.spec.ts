import { describe, expect, it } from 'vitest';
import { cashTicketHtml, type TicketSnapshot } from './cash-ticket-receipt';

const snapshot: TicketSnapshot = {
  type: 'PAYMENT',
  reference: 'CMD-1',
  customer: 'Ndiaye <Fils>',
  amount: '500.00',
  orderTotal: '1500.00',
  method: 'CASH',
  issuedAt: '2026-12-28T10:00:00Z',
  cashier: 'Awa',
  company: null,
  lines: [{ name: 'Panneau', quantity: '2.000', total: '1500.00' }],
};

describe('ticket de caisse imprimé', () => {
  it('écrit la quantité sans décimales et distingue le montant encaissé', () => {
    const html = cashTicketHtml({ number: 'TC-1', cancelled: false, snapshot });
    expect(html).toContain('2 × 750');
    expect(html).not.toContain('2.000');
    expect(html).toContain('Montant encaissé');
    expect(html).toContain('Total de la commande');
    expect(html).toContain('Ndiaye &lt;Fils&gt;');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('ANNULÉ');
  });

  it('indique qu’un ticket de commande n’est pas un reçu de paiement', () => {
    const html = cashTicketHtml({
      number: 'TC-2',
      cancelled: true,
      snapshot: { ...snapshot, type: 'ORDER', method: null, orderTotal: null },
    });
    expect(html).toContain('Ne vaut pas reçu de paiement');
    expect(html).toContain('TICKET ANNULÉ');
  });

  it('détaille la TVA et le reste à payer lorsqu’ils sont connus', () => {
    const html = cashTicketHtml({
      number: 'TC-3',
      cancelled: false,
      snapshot: { ...snapshot, totalTax: '228.81', remaining: '1000.00' },
    });
    expect(html).toContain('TICKET DE CAISSE');
    expect(html).toContain('Dont TVA');
    expect(html).toContain('Reste à payer');
  });
});
