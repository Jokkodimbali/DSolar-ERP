import { Prisma } from '@prisma/client';

type Database = Pick<Prisma.TransactionClient, '$queryRaw'>;

export interface PerformanceRow {
  commercialId: string | null;
  month: string;
  revenue: Prisma.Decimal;
  collected: Prisma.Decimal;
  salesAmount: Prisma.Decimal;
  sales: number;
  proformas: number;
  converted: number;
}

export interface ReceivableTotal {
  commercialId: string | null;
  outstanding: Prisma.Decimal;
  overdue: Prisma.Decimal;
  count: number;
}

export interface ReceivableRow {
  orderId: string;
  number: string;
  customerId: string;
  customer: string;
  phone: string | null;
  commercial: string | null;
  dueAt: Date | null;
  outstanding: Prisma.Decimal;
}

const ownedBy = (ownerId?: string) => (ownerId ? Prisma.sql`WHERE owner = ${ownerId}::uuid` : Prisma.empty);

/**
 * Activité par commercial et par mois, avec les mêmes définitions que le tableau de bord général :
 * factures émises moins avoirs, encaissements moins annulations et remboursements, commandes confirmées.
 */
export function readPerformance(db: Database, start: Date, end: Date, ownerId?: string) {
  return db.$queryRaw<PerformanceRow[]>(Prisma.sql`
    WITH events AS (
      SELECT "commercialId" AS owner, "issuedAt" AS at, 'revenue' AS kind, "totalTtc" AS amount
      FROM "Invoice" WHERE status = 'ISSUED' AND "issuedAt" >= ${start} AND "issuedAt" < ${end}
      UNION ALL
      SELECT i."commercialId", c."issuedAt", 'revenue', -c.amount
      FROM "CreditNote" c JOIN "Invoice" i ON i.id = c."invoiceId"
      WHERE i.status = 'ISSUED' AND c."issuedAt" >= ${start} AND c."issuedAt" < ${end}
      UNION ALL
      SELECT o."commercialId", p."receivedAt", 'collected', p.amount
      FROM "Payment" p JOIN "SalesOrder" o ON o.id = p."orderId"
      WHERE p."receivedAt" >= ${start} AND p."receivedAt" < ${end}
      UNION ALL
      SELECT o."commercialId", r."createdAt", 'collected', -r.amount
      FROM "PaymentReversal" r JOIN "Payment" p ON p.id = r."paymentId" JOIN "SalesOrder" o ON o.id = p."orderId"
      WHERE r."createdAt" >= ${start} AND r."createdAt" < ${end}
      UNION ALL
      SELECT o."commercialId", r."createdAt", 'collected', -r.amount
      FROM "CustomerRefund" r JOIN "SalesOrder" o ON o.id = r."orderId"
      WHERE r."createdAt" >= ${start} AND r."createdAt" < ${end}
      UNION ALL
      SELECT "commercialId", "createdAt", 'sale', total FROM "SalesOrder"
      WHERE status IN ('CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED')
        AND "createdAt" >= ${start} AND "createdAt" < ${end}
      UNION ALL
      SELECT "commercialId", "createdAt", CASE WHEN status = 'ACCEPTED' THEN 'converted' ELSE 'proforma' END, 0
      FROM "Proforma" WHERE "createdAt" >= ${start} AND "createdAt" < ${end}
    )
    SELECT owner AS "commercialId", to_char(at, 'YYYY-MM') AS month,
      COALESCE(SUM(amount) FILTER (WHERE kind = 'revenue'), 0) AS revenue,
      COALESCE(SUM(amount) FILTER (WHERE kind = 'collected'), 0) AS collected,
      COALESCE(SUM(amount) FILTER (WHERE kind = 'sale'), 0) AS "salesAmount",
      (COUNT(*) FILTER (WHERE kind = 'sale'))::integer AS sales,
      (COUNT(*) FILTER (WHERE kind IN ('proforma', 'converted')))::integer AS proformas,
      (COUNT(*) FILTER (WHERE kind = 'converted'))::integer AS converted
    FROM events ${ownedBy(ownerId)}
    GROUP BY 1, 2
  `);
}

/** Commandes confirmées dont il reste une somme à encaisser, avoirs déduits. */
export const OPEN_RECEIVABLES = Prisma.sql`
  SELECT o.id, o.number, o."customerId", o."commercialId" AS owner, o."paymentDueAt" AS "dueAt",
    o.total - o."amountPaid" - COALESCE((
      SELECT SUM(c.amount) FROM "Invoice" i JOIN "CreditNote" c ON c."invoiceId" = i.id
      WHERE i."orderId" = o.id AND i.status = 'ISSUED'
    ), 0) AS outstanding
  FROM "SalesOrder" o
  WHERE o.status IN ('CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED') AND o.total > o."amountPaid"`;

export function readReceivableTotals(db: Database, now: Date, ownerId?: string) {
  return db.$queryRaw<ReceivableTotal[]>(Prisma.sql`
    WITH debts AS (SELECT * FROM (${OPEN_RECEIVABLES}) all_debts WHERE outstanding > 0)
    SELECT owner AS "commercialId", SUM(outstanding) AS outstanding,
      COALESCE(SUM(outstanding) FILTER (WHERE "dueAt" < ${now}), 0) AS overdue,
      COUNT(*)::integer AS count
    FROM debts ${ownedBy(ownerId)}
    GROUP BY 1
  `);
}

export function readReceivables(db: Database, limit: number, ownerId?: string) {
  return db.$queryRaw<ReceivableRow[]>(Prisma.sql`
    WITH debts AS (SELECT * FROM (${OPEN_RECEIVABLES}) all_debts WHERE outstanding > 0),
      mine AS (SELECT * FROM debts ${ownedBy(ownerId)})
    SELECT mine.id AS "orderId", mine.number, k.id AS "customerId", k.name AS customer, k.phone,
      u."fullName" AS commercial, mine."dueAt", mine.outstanding
    FROM mine JOIN "Customer" k ON k.id = mine."customerId" LEFT JOIN "User" u ON u.id = mine.owner
    ORDER BY mine."dueAt" ASC NULLS LAST, mine.outstanding DESC, mine.id
    LIMIT ${limit}
  `);
}
