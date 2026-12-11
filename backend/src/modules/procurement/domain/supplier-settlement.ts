import { Prisma } from '@prisma/client';

export interface SettleableInvoice {
  id: string;
  issuedAt: Date;
  uploadedAt: Date;
  amount: Prisma.Decimal;
  paid: Prisma.Decimal;
}

export interface InvoiceSettlement {
  paid: Prisma.Decimal;
  credited: Prisma.Decimal;
  remaining: Prisma.Decimal;
}

/**
 * Situation d'un fournisseur : les avoirs (TTC) soldent d'abord les factures
 * impayées les plus anciennes, pour ne jamais payer ce qu'un avoir couvre déjà.
 */
export function settleSupplierInvoices(invoices: SettleableInvoice[], credits: Prisma.Decimal) {
  const zero = new Prisma.Decimal(0);
  let available = credits;
  let invoiced = zero;
  let paid = zero;
  const settled = new Map<string, InvoiceSettlement>();
  const oldestFirst = [...invoices].sort(
    (a, b) =>
      a.issuedAt.getTime() - b.issuedAt.getTime() ||
      a.uploadedAt.getTime() - b.uploadedAt.getTime() ||
      a.id.localeCompare(b.id),
  );
  for (const invoice of oldestFirst) {
    invoiced = invoiced.plus(invoice.amount);
    paid = paid.plus(invoice.paid);
    const open = Prisma.Decimal.max(invoice.amount.minus(invoice.paid), zero);
    const credited = Prisma.Decimal.min(open, available);
    available = available.minus(credited);
    settled.set(invoice.id, { paid: invoice.paid, credited, remaining: open.minus(credited) });
  }
  return { invoices: settled, invoiced, paid, credits, balance: invoiced.minus(paid).minus(credits) };
}
