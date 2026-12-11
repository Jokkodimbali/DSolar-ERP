import { describe, expect, it } from 'vitest';
import { parseVatStatement, sumAmounts } from './monthly-vat.contract';

function statement(totals: Record<string, string> = {}) {
  return {
    month: '2026-12',
    complete: true,
    warnings: [],
    totals: {
      collected: '36000.00',
      credited: '9000.00',
      deductible: '99000.00',
      deductibleInvoices: '108000.00',
      deductibleExpenses: '1800.00',
      supplierCredits: '10800.00',
      previousCredit: '5000.00',
      payable: '0.00',
      credit: '77000.00',
      net: '-72000.00',
      ...totals,
    },
    due: { outstanding: '45000.00', payments: [] },
    rates: { exemptHt: '0.00', standardHt: '200000.00', standardVat: '36000.00' },
    sales: [],
    creditNotes: [],
    purchases: [],
    expenses: [],
    supplierCredits: [],
  };
}

describe('Tableau de TVA', () => {
  it('accepte un solde cohérent avec le crédit reporté', () => {
    expect(parseVatStatement(statement(), '2026-12').totals.credit).toBe('77000.00');
  });

  it('refuse des totaux qui ne tombent pas juste', () => {
    expect(() => parseVatStatement(statement({ net: '-71999.99' }), '2026-12')).toThrow();
    expect(() => parseVatStatement(statement({ deductible: '98000.00' }), '2026-12')).toThrow();
    expect(() => parseVatStatement(statement({ credit: '72000.00' }), '2026-12')).toThrow();
  });

  it('refuse la réponse d’une autre période', () => {
    expect(() => parseVatStatement(statement(), '2026-11')).toThrow();
  });

  it('additionne une colonne au centime, remboursements compris', () => {
    expect(sumAmounts(['0.10', '0.20', '-0.05', null])).toBe('0.25');
    expect(sumAmounts(['-1.50', '0.25'])).toBe('-1.25');
    expect(sumAmounts([])).toBe('0.00');
  });
});
