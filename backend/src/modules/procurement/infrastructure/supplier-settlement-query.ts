import { Prisma } from '@prisma/client';
import { settleSupplierInvoices } from '../domain/supplier-settlement';

/** Factures, règlements non annulés et avoirs d'un fournisseur, soldés ensemble. */
export async function loadSupplierSettlement(client: Prisma.TransactionClient, supplierId: string) {
  const invoices = await client.supplierInvoice.findMany({
    where: { supplierId, amount: { not: null } },
    select: {
      id: true,
      reference: true,
      issuedAt: true,
      uploadedAt: true,
      amount: true,
      payments: { orderBy: [{ paidAt: 'asc' }, { id: 'asc' }] },
    },
  });
  const credits = await client.supplierReturnCredit.aggregate({
    where: { supplierId },
    _sum: { amount: true, taxAmount: true },
  });
  const zero = new Prisma.Decimal(0);
  const settlement = settleSupplierInvoices(
    invoices.map((invoice) => ({
      id: invoice.id,
      issuedAt: invoice.issuedAt,
      uploadedAt: invoice.uploadedAt,
      amount: invoice.amount ?? zero,
      paid: invoice.payments
        .filter((payment) => !payment.reversedAt)
        .reduce((total, payment) => total.plus(payment.amount), zero),
    })),
    (credits._sum.amount ?? zero).plus(credits._sum.taxAmount ?? zero),
  );
  return { rows: invoices, settlement };
}
