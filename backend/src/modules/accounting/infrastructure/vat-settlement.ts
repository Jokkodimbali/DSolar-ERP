import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { chart, credit, debit, SourcePosting } from './posting-support';

const COLLECTED = '443100';
const RECOVERABLE = ['445200', '445400', '444900'];

const lastDay = (month: Date) => new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0));

/**
 * Liquidation mensuelle SYSCOHADA : la TVA facturée (4431) est compensée par la TVA
 * récupérable (4452, 4454) et le crédit antérieur (4449). Le solde va au 4441 (à payer)
 * ou reste au 4449 (crédit à reporter).
 */
export async function buildVatSettlementPosting(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<SourcePosting> {
  const settlement = await tx.vatSettlement.findUnique({ where: { id } });
  if (!settlement) throw new NotFoundException('Liquidation de TVA introuvable.');
  const date = lastDay(settlement.month);
  const { journalId, account } = await chart(tx, 'OD', [COLLECTED, ...RECOVERABLE, '444100']);
  const totals = await tx.ledgerLine.groupBy({
    by: ['accountId'],
    where: {
      accountId: { in: [COLLECTED, ...RECOVERABLE].map(account) },
      entry: { postedAt: { not: null }, date: { lte: date } },
    },
    _sum: { debit: true, credit: true },
  });
  const balance = (code: string) => {
    const row = totals.find((item) => item.accountId === account(code));
    return new Prisma.Decimal(row?._sum.debit ?? 0).minus(row?._sum.credit ?? 0);
  };
  const label = settlement.month.toISOString().slice(0, 7);
  const lines = [];
  let due = new Prisma.Decimal(0);
  // Chaque compte est soldé du côté opposé à son solde ; la différence est la TVA nette.
  for (const code of [COLLECTED, ...RECOVERABLE]) {
    const value = balance(code);
    due = due.minus(value);
    if (value.lt(0)) lines.push(debit(account(code), value.negated()));
    if (value.gt(0)) lines.push(credit(account(code), value));
  }
  if (due.gt(0)) lines.push(credit(account('444100'), due));
  if (due.lt(0)) lines.push(debit(account('444900'), due.negated()));
  if (lines.length < 2) throw new ConflictException('Aucune TVA à liquider pour ' + label + '.');
  return { date, description: 'Liquidation de la TVA ' + label, journalId, lines };
}

/** Mois antérieurs à une date qui laissent un solde de TVA sans liquidation. */
export function unsettledVatMonths(tx: Prisma.TransactionClient, before: Date): Promise<{ month: Date }[]> {
  // Un mois qui s’annule de lui-même (vente puis avoir total) n’a rien à liquider.
  return tx.$queryRaw<{ month: Date }[]>`
    SELECT DISTINCT date_trunc('month', e.date)::date AS month
    FROM "LedgerLine" l
    JOIN "LedgerEntry" e ON e.id = l."entryId"
    JOIN "LedgerAccount" a ON a.id = l."accountId"
    JOIN "LedgerPeriod" p ON p.id = e."periodId" AND p."closedAt" IS NULL
    WHERE e."postedAt" IS NOT NULL AND e.date < ${before}::date
      AND a.code IN ('443100', '445200', '445400')
      AND coalesce(e."sourceType", '') <> 'VAT_SETTLEMENT'
      AND NOT EXISTS (SELECT 1 FROM "VatSettlement" v WHERE v.month = date_trunc('month', e.date)::date)
    GROUP BY date_trunc('month', e.date), a.id
    HAVING sum(l.debit - l.credit) <> 0
    ORDER BY 1
  `;
}

/** Crée la liquidation de chaque mois terminé qui laisse un solde de TVA à compenser. */
export async function ensureVatSettlements(tx: Prisma.TransactionClient, today: Date): Promise<void> {
  const firstOfMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  for (const { month } of await unsettledVatMonths(tx, firstOfMonth))
    await tx.vatSettlement.create({ data: { id: randomUUID(), month } });
}
