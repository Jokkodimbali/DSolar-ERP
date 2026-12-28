import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AccountingExportData } from '../application/accounting.port';
import { loadCompanyDocumentBrand } from '../../../shared/company-document-brand';
import { statementsSnapshot } from './financial-statements-snapshot';
import { companyToday } from './ledger-context';
import { pendingSources } from './pending-sources';
import { readableLabel } from '../domain/readable-label';

type WorkspacePeriod = { id: string; name: string; startsAt: Date; endsAt: Date; closedAt: Date | null };

/** Période demandée, sinon la période ouverte du jour, sinon la première ouverte, sinon la plus récente. */
function selectPeriod(periods: WorkspacePeriod[], today: Date, periodId?: string) {
  if (periodId) return periods.find((period) => period.id === periodId);
  return (
    periods.find((period) => !period.closedAt && period.startsAt <= today && period.endsAt >= today) ??
    periods.find((period) => !period.closedAt) ??
    periods[0]
  );
}

/** État de l'import initial du stock : possible une seule fois, à la veille de la première période ouverte. */
async function stockOpeningStatus(tx: Prisma.TransactionClient, periods: WorkspacePeriod[]) {
  const firstOpenPeriod = [...periods]
    .filter((period) => !period.closedAt)
    .sort((left, right) => left.startsAt.getTime() - right.startsAt.getTime())[0];
  const openingBatch = await tx.stockOpeningValuationBatch.findFirst({
    orderBy: { createdAt: 'asc' },
    select: { reference: true, effectiveAt: true, createdAt: true },
  });
  return {
    canImport: !openingBatch && !!firstOpenPeriod,
    effectiveAt:
      !openingBatch && firstOpenPeriod
        ? new Date(firstOpenPeriod.startsAt.getTime() - 86400000).toISOString().slice(0, 10)
        : null,
    imported: !!openingBatch,
    reference: openingBatch?.reference ?? null,
    importedAt: openingBatch?.createdAt ?? null,
  };
}

/** Données de l'écran comptable : périodes, balance, états, automatisation et pièces en attente. */
export async function loadAccountingWorkspace(tx: Prisma.TransactionClient, periodId?: string) {
  const today = await companyToday(tx);
  const periods = await tx.ledgerPeriod.findMany({
    select: { id: true, name: true, startsAt: true, endsAt: true, closedAt: true },
    orderBy: { startsAt: 'desc' },
  });
  const selectedPeriod = selectPeriod(periods, today, periodId);
  if (periodId && !selectedPeriod) throw new NotFoundException('Période introuvable.');
  const stockOpening = await stockOpeningStatus(tx, periods);
  if (!selectedPeriod) {
    const accounts = await tx.ledgerAccount.findMany({
      select: { id: true, code: true, name: true },
      orderBy: { code: 'asc' },
    });
    return { accounts, periods, selectedPeriodId: null, overview: null, stockOpening };
  }

  const [snapshot, configuration, failures, pendingItems] = await Promise.all([
    statementsSnapshot(tx, selectedPeriod),
    tx.ledgerAutomation.findUnique({ where: { periodId: selectedPeriod.id }, select: { enabled: true } }),
    tx.ledgerAutomationFailure.findMany({
      where: { periodId: selectedPeriod.id },
      orderBy: [{ updatedAt: 'desc' }, { sourceId: 'asc' }],
      take: 100,
      select: {
        periodId: true,
        sourceId: true,
        sourceType: true,
        attempts: true,
        lastError: true,
        nextAttemptAt: true,
      },
    }),
    pendingSources(tx, selectedPeriod.startsAt, selectedPeriod.endsAt, 101),
  ]);

  return {
    accounts: snapshot.balance.rows.map(({ id, code, name }) => ({ id, code, name })),
    periods,
    selectedPeriodId: selectedPeriod.id,
    stockOpening,
    overview: {
      balance: snapshot.balance,
      statements: snapshot.statements,
      automation: {
        enabled: configuration?.enabled ?? false,
        closed: !!selectedPeriod.closedAt,
        failures,
      },
      pending: {
        periodId: selectedPeriod.id,
        closed: !!selectedPeriod.closedAt,
        items: pendingItems.slice(0, 100),
        hasMore: pendingItems.length > 100,
      },
    },
  };
}

/** Données complètes d'une période pour l'export (états, balance, journal des écritures). */
export async function loadAccountingExportData(
  tx: Prisma.TransactionClient,
  periodId: string,
): Promise<AccountingExportData> {
  const period = await tx.ledgerPeriod.findUnique({ where: { id: periodId } });
  if (!period) throw new NotFoundException('Période introuvable.');

  const { statements, balance } = await statementsSnapshot(tx, period);
  const entries = await tx.ledgerEntry.findMany({
    where: { periodId, postedAt: { not: null } },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    select: {
      date: true,
      description: true,
      sourceType: true,
      journal: { select: { code: true, name: true } },
      lines: {
        select: {
          debit: true,
          credit: true,
          account: { select: { code: true, name: true } },
        },
      },
    },
  });
  const company = await loadCompanyDocumentBrand(tx);

  return {
    period: {
      id: period.id,
      name: period.name,
      startsAt: period.startsAt,
      endsAt: period.endsAt,
      closedAt: period.closedAt,
    },
    company,
    statements,
    balance: {
      rows: balance.rows.map(({ code, name, debit, credit, balance: net }) => ({
        code,
        name,
        debit,
        credit,
        balance: net,
      })),
      debit: balance.debit,
      credit: balance.credit,
      balanced: balance.balanced,
    },
    entries: entries.map((entry) => ({
      date: entry.date,
      journalCode: entry.journal.code,
      journalName: entry.journal.name,
      description: readableLabel(entry.description),
      sourceType: entry.sourceType,
      lines: entry.lines.map((line) => ({
        accountCode: line.account.code,
        accountName: line.account.name,
        debit: line.debit.toFixed(2),
        credit: line.credit.toFixed(2),
      })),
    })),
  };
}
