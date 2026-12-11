import { Prisma } from '@prisma/client';
import { aggregateCents } from '../domain/ledger-policy';
import type { VatMonth } from '../domain/vat-position';

/**
 * TVA nette de chaque mois avant `end` : mêmes pièces que les écritures
 * comptables, pour que le tableau et le compte 444 racontent la même chose.
 */
export async function loadVatHistory(
  client: Pick<Prisma.TransactionClient, '$queryRaw'>,
  end: Date,
): Promise<VatMonth[]> {
  const rows = await client.$queryRaw<{ month: string; net: string }[]>`
    SELECT to_char(source.date, 'YYYY-MM') AS month, sum(source.vat)::text AS net
    FROM (
      SELECT "issuedAt" AS date, "totalTax" AS vat FROM "Invoice" WHERE status = 'ISSUED'
      UNION ALL
      SELECT "issuedAt", -coalesce("taxAmount", 0) FROM "CreditNote"
      UNION ALL
      SELECT "issuedAt", -"taxAmount" FROM "SupplierInvoice"
      WHERE "taxDeductible" AND "taxAmount" IS NOT NULL
      UNION ALL
      SELECT "recordedAt", "taxAmount" FROM "SupplierReturnCredit"
      UNION ALL
      SELECT "paidAt", -"taxAmount" FROM "Expense" WHERE "paidAt" IS NOT NULL
      UNION ALL
      SELECT "endedAt", "taxAmount" FROM "Expense" WHERE status = 'REFUNDED'
    ) source
    WHERE source.date < ${end}
    GROUP BY 1
    ORDER BY 1
  `;
  return rows.map((row) => ({ month: row.month, net: aggregateCents(row.net) }));
}
