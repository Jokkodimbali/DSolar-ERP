import { Prisma, type LedgerPeriod } from '@prisma/client';
import { buildFinancialStatements, StatementAccount } from '../domain/financial-statements';
import { aggregateCents, moneyText } from '../domain/ledger-policy';
import { buildSyscohadaStatements, syscohadaTotals } from '../domain/syscohada-statements';

export type SnapshotPeriod = Pick<LedgerPeriod, 'id' | 'startsAt' | 'endsAt' | 'closedAt'>;

type ClosingStatusRow = {
  pendingCount: string;
  unpostedEntries: string;
  priorOpenPeriods: string;
  unvaluedStockItems: string;
  cashVarianceSessions: string;
  unreconciledSuspenseBalance: string;
};

/** Soldes d'ouverture et mouvements de la période, par compte. */
function loadStatementAccounts(tx: Prisma.TransactionClient, period: SnapshotPeriod) {
  return tx.$queryRaw<StatementAccount[]>`
    SELECT a.id AS "accountId", a.code, a.name, c.category::text AS category,
      coalesce(sum(l.debit) FILTER (WHERE e.date < ${period.startsAt}::date), 0)::text AS "openingDebit",
      coalesce(sum(l.credit) FILTER (WHERE e.date < ${period.startsAt}::date), 0)::text AS "openingCredit",
      coalesce(sum(l.debit) FILTER (WHERE e.date BETWEEN ${period.startsAt}::date AND ${period.endsAt}::date), 0)::text AS "periodDebit",
      coalesce(sum(l.credit) FILTER (WHERE e.date BETWEEN ${period.startsAt}::date AND ${period.endsAt}::date), 0)::text AS "periodCredit"
    FROM "LedgerAccount" a
    LEFT JOIN "LedgerAccountClassification" c ON c."accountId" = a.id
    LEFT JOIN "LedgerLine" l ON l."accountId" = a.id
    LEFT JOIN "LedgerEntry" e ON e.id = l."entryId" AND e."postedAt" IS NOT NULL
    GROUP BY a.id, c.category ORDER BY a.code
  `;
}

/** Indicateurs qui rendent les états provisoires ou bloquent la clôture. */
async function loadClosingStatus(tx: Prisma.TransactionClient, period: SnapshotPeriod) {
  const status = await tx.$queryRaw<ClosingStatusRow[]>`
    SELECT
      (SELECT count(*)::text FROM "LedgerPendingSource"
        WHERE date IS NULL OR date < (${period.endsAt}::date + 1)) AS "pendingCount",
      (SELECT count(*)::text FROM "LedgerEntry"
        WHERE date <= ${period.endsAt}::date AND "postedAt" IS NULL) AS "unpostedEntries",
      (SELECT count(*)::text FROM "LedgerPeriod"
        WHERE "endsAt" < ${period.startsAt}::date AND "closedAt" IS NULL) AS "priorOpenPeriods",
      (SELECT count(*)::text FROM (
        SELECT movement."storeId", movement."productId" FROM "StockMovement" movement
        WHERE movement."createdAt" < (${period.endsAt}::date + 1)
        UNION
        SELECT stock."storeId", stock."productId" FROM "StoreStock" stock
        WHERE stock.quantity > 0 AND NOT EXISTS (
          SELECT 1 FROM "StockMovement" movement
          WHERE movement."storeId" = stock."storeId" AND movement."productId" = stock."productId"
            AND movement."createdAt" >= (${period.endsAt}::date + 1)
        )
        UNION
        SELECT line."storeId", line."productId" FROM "StockOpeningValuationLine" line
        JOIN "StockOpeningValuationBatch" batch ON batch.id = line."batchId"
        WHERE batch."effectiveAt" <= ${period.endsAt}::date AND line.quantity > 0
      ) tracked
      WHERE NOT EXISTS (
        SELECT 1 FROM "LedgerStockPeriodValuation" valuation WHERE valuation."periodId" = ${period.id}::uuid
      )) AS "unvaluedStockItems",
      (SELECT count(*)::text FROM "LedgerPendingSource"
        WHERE type = 'CASH_VARIANCE' AND date <= ${period.endsAt}::date)
        AS "cashVarianceSessions",
      (SELECT coalesce(sum(l.debit - l.credit), 0)::numeric(30,2)::text
        FROM "LedgerAccount" a
        JOIN "LedgerLine" l ON l."accountId" = a.id
        JOIN "LedgerEntry" e ON e.id = l."entryId"
        WHERE a.code = '471000' AND e."postedAt" IS NOT NULL
          AND e.date <= ${period.endsAt}::date)
        AS "unreconciledSuspenseBalance"
  `;
  const row = status[0];
  return {
    pendingCount: row?.pendingCount ?? '0',
    unpostedEntries: Number(row?.unpostedEntries ?? '0'),
    priorOpenPeriods: Number(row?.priorOpenPeriods ?? '0'),
    unvaluedStockItems: row?.unvaluedStockItems ?? '0',
    cashVarianceSessions: row?.cashVarianceSessions ?? '0',
    unreconciledSuspenseBalance: moneyText(aggregateCents(row?.unreconciledSuspenseBalance ?? '0')),
  };
}

/** Balance des mouvements de la période à partir des lignes d'états. */
function periodBalance(rows: StatementAccount[]) {
  const balanceRows = rows.map((row) => {
    const debit = aggregateCents(row.periodDebit);
    const credit = aggregateCents(row.periodCredit);
    return {
      id: row.accountId,
      code: row.code,
      name: row.name,
      debit: moneyText(debit),
      credit: moneyText(credit),
      balance: moneyText(debit - credit),
    };
  });
  const debit = balanceRows.reduce((sum, row) => sum + aggregateCents(row.debit), 0n);
  const credit = balanceRows.reduce((sum, row) => sum + aggregateCents(row.credit), 0n);
  return {
    rows: balanceRows,
    debit: moneyText(debit),
    credit: moneyText(credit),
    balanced: debit === credit,
  };
}

/** États financiers et balance d'une période, avec indicateurs de complétude. */
export async function statementsSnapshot(tx: Prisma.TransactionClient, period: SnapshotPeriod) {
  const rows = await loadStatementAccounts(tx, period);
  const status = await loadClosingStatus(tx, period);
  const coverage = {
    checked: true,
    unvaluedStockItems: status.unvaluedStockItems,
    cashVarianceSessions: status.cashVarianceSessions,
    unreconciledSuspenseBalance: status.unreconciledSuspenseBalance,
  };
  const report = buildFinancialStatements(rows);
  // La colonne « exercice précédent » exigée par le SYSCOHADA, quand il existe.
  const earlier = await tx.ledgerPeriod.findFirst({
    where: { endsAt: { lt: period.startsAt } },
    orderBy: { endsAt: 'desc' },
    select: { id: true, startsAt: true, endsAt: true, closedAt: true },
  });
  const syscohada = buildSyscohadaStatements(
    rows,
    earlier ? await loadStatementAccounts(tx, earlier) : undefined,
  );
  // Le résumé reprend les totaux officiels : jamais deux bilans différents.
  const totals = syscohadaTotals(syscohada.balanceSheet);
  const summary = report.complete
    ? { ...report, balanceSheet: { ...report.balanceSheet, ...totals } }
    : report;
  const statements = {
    periodId: period.id,
    startsAt: period.startsAt,
    endsAt: period.endsAt,
    closed: !!period.closedAt,
    pendingSources: status.pendingCount,
    unpostedEntries: status.unpostedEntries,
    priorOpenPeriods: status.priorOpenPeriods,
    coverage,
    syscohada,
    provisional:
      !period.closedAt ||
      status.priorOpenPeriods !== 0 ||
      status.pendingCount !== '0' ||
      status.unpostedEntries !== 0 ||
      status.unvaluedStockItems !== '0' ||
      status.cashVarianceSessions !== '0' ||
      aggregateCents(status.unreconciledSuspenseBalance) !== 0n ||
      !report.complete ||
      (report.complete && !totals.balanced),
    ...summary,
  };
  return { statements, balance: periodBalance(rows) };
}

export async function statementsForPeriod(tx: Prisma.TransactionClient, period: SnapshotPeriod) {
  return (await statementsSnapshot(tx, period)).statements;
}

/** Balance générale des écritures validées de la période, tous comptes confondus. */
export async function trialBalanceForPeriod(tx: Prisma.TransactionClient, periodId: string) {
  const groups = await tx.$queryRaw<{ accountId: string; debit: string; credit: string }[]>`
    SELECT l."accountId", sum(l.debit)::text AS debit, sum(l.credit)::text AS credit
    FROM "LedgerLine" l JOIN "LedgerEntry" e ON e.id = l."entryId"
    WHERE e."periodId" = ${periodId}::uuid AND e."postedAt" IS NOT NULL
    GROUP BY l."accountId"
  `;
  const accounts = await tx.ledgerAccount.findMany({ orderBy: { code: 'asc' } });
  const byAccount = new Map(groups.map((group) => [group.accountId, group]));
  const rows = accounts.map((account) => {
    const group = byAccount.get(account.id);
    const debit = aggregateCents(group?.debit ?? '0');
    const credit = aggregateCents(group?.credit ?? '0');
    return {
      ...account,
      debit: moneyText(debit),
      credit: moneyText(credit),
      balance: moneyText(debit - credit),
    };
  });
  const debit = rows.reduce((sum, row) => sum + aggregateCents(row.debit), 0n);
  const credit = rows.reduce((sum, row) => sum + aggregateCents(row.credit), 0n);
  return { rows, debit: moneyText(debit), credit: moneyText(credit), balanced: debit === credit };
}
