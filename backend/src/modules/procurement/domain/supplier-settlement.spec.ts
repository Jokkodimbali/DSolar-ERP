import { Prisma } from '@prisma/client';
import { settleSupplierInvoices } from './supplier-settlement';

const invoice = (id: string, day: string, amount: number, paid = 0) => ({
  id,
  issuedAt: new Date(`${day}T00:00:00.000Z`),
  uploadedAt: new Date(`${day}T10:00:00.000Z`),
  amount: new Prisma.Decimal(amount),
  paid: new Prisma.Decimal(paid),
});

const view = (result: ReturnType<typeof settleSupplierInvoices>, id: string) => {
  const item = result.invoices.get(id);
  return item && [item.paid.toFixed(2), item.credited.toFixed(2), item.remaining.toFixed(2)];
};

describe('settleSupplierInvoices', () => {
  it('deducts the supplier credits from the oldest unpaid invoices', () => {
    const result = settleSupplierInvoices(
      [invoice('recent', '2026-11-20', 50000), invoice('ancienne', '2026-11-01', 30000, 10000)],
      new Prisma.Decimal(25000),
    );

    expect(view(result, 'ancienne')).toEqual(['10000.00', '20000.00', '0.00']);
    expect(view(result, 'recent')).toEqual(['0.00', '5000.00', '45000.00']);
    expect(result.invoiced.toFixed(2)).toBe('80000.00');
    expect(result.balance.toFixed(2)).toBe('45000.00');
  });

  it('reports a negative balance when the supplier owes more credit than the invoices', () => {
    const result = settleSupplierInvoices(
      [invoice('une', '2026-11-01', 1000, 1000)],
      new Prisma.Decimal(500),
    );

    expect(view(result, 'une')).toEqual(['1000.00', '0.00', '0.00']);
    expect(result.balance.toFixed(2)).toBe('-500.00');
  });
});
