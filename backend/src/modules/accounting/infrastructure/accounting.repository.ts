import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type LedgerPeriod } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import {
  AccountingExportData,
  AccountingPort,
  PostingInput,
  StockOpeningLineInput,
} from '../application/accounting.port';
import { AccountClass, buildFinancialStatements, StatementAccount } from '../domain/financial-statements';
import { aggregateCents, assertBalanced, calendarDate, moneyText } from '../domain/ledger-policy';
import { PostingRuleInput, SourceType, validRuleKey } from '../domain/source-types';
import { buildSourcePosting } from './source-posting';
import { lockSource } from './source-lock';
import { pendingSources } from './pending-sources';
import { ensureSystemAccounting } from './system-accounting';
import { LEDGER_AUTOMATION_BATCH_SIZE } from './ledger-automation.policy';
import { calculateWeightedAverageStock } from '../domain/stock-cmp';

const DEFAULT_TIME_ZONE = 'Africa/Dakar';

type PostedLedgerEntry = Prisma.LedgerEntryGetPayload<{ include: { lines: true } }>;

function currentCalendarDate(timeZone = DEFAULT_TIME_ZONE): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(new Date())
      .map((part) => [part.type, part.value]),
  );
  return calendarDate(`${parts['year']}-${parts['month']}-${parts['day']}`);
}

@Injectable()
export class AccountingRepository implements AccountingPort {
  constructor(private readonly prisma: PrismaService) {}

  private async transaction<T>(actor: string, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.prisma.$transaction(
          async (tx) => {
            const user = await tx.user.findFirst({
              where: { id: actor, status: 'ACTIVE', roles: { some: { role: { code: 'ADMIN' } } } },
            });
            if (!user) throw new ForbiddenException('Accès comptabilité interdit.');
            return work(tx);
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 },
        );
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034' && attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
          continue;
        }
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          ['P2002', 'P2003', 'P2034'].includes(error.code)
        )
          throw new ConflictException('Opération concurrente, référence invalide ou doublon.');
        throw error;
      }
    }
    throw new ConflictException('Opération concurrente, veuillez réessayer.');
  }

  private audit(tx: Prisma.TransactionClient, actorId: string, action: string, entityId: string) {
    return tx.auditLog.create({ data: { actorId, action, entityId, entityType: 'Accounting' } });
  }

  private async ensureCurrentPeriod() {
    const settings = await this.prisma.companySettings.findFirst({
      orderBy: { revision: 'desc' },
      select: { timeZone: true },
    });
    const year = Number(
      new Intl.DateTimeFormat('en', {
        timeZone: settings?.timeZone || DEFAULT_TIME_ZONE,
        year: 'numeric',
      }).format(new Date()),
    );
    const actor = await this.prisma.user.findFirst({
      where: { status: 'ACTIVE', roles: { some: { role: { code: 'ADMIN' } } } },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    if (!actor) return;
    const pendingYears = await this.prisma.$queryRaw<{ year: number }[]>`
      SELECT DISTINCT EXTRACT(YEAR FROM date)::int AS year
      FROM "LedgerPendingSource"
      WHERE date IS NOT NULL
    `;
    const years = [...new Set([year, ...pendingYears.map((row) => row.year).filter(Number.isInteger)])].sort(
      (a, b) => a - b,
    );

    await this.transaction(actor.id, async (tx) => {
      await ensureSystemAccounting(tx, actor.id);
      for (const pendingYear of years) await this.ensurePeriodForYear(tx, actor.id, pendingYear);
    });
  }

  private async ensurePeriodForYear(tx: Prisma.TransactionClient, actorId: string, year: number) {
    const startsAt = calendarDate(`${year}-01-01`);
    const endsAt = calendarDate(`${year}-12-31`);
    // The database lock and transaction retry keep multiple Render instances idempotent.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(${621882000n + BigInt(year)}::bigint)::text AS lock_result`;
    const periods = await tx.ledgerPeriod.findMany({
      where: { startsAt: { lte: endsAt }, endsAt: { gte: startsAt } },
      orderBy: [{ startsAt: 'asc' }, { endsAt: 'asc' }],
    });
    for (const period of periods) {
      if (!period.closedAt) await this.ensureAutomation(tx, period.id, actorId);
    }

    const nextDate = (date: Date) =>
      calendarDate(new Date(date.getTime() + 86400000).toISOString().slice(0, 10));
    const previousDate = (date: Date) =>
      calendarDate(new Date(date.getTime() - 86400000).toISOString().slice(0, 10));
    const gaps: { start: Date; end: Date }[] = [];
    let cursor = startsAt;
    for (const period of periods) {
      const periodStart = period.startsAt < startsAt ? startsAt : period.startsAt;
      const periodEnd = period.endsAt > endsAt ? endsAt : period.endsAt;
      if (periodStart > cursor) gaps.push({ start: cursor, end: previousDate(periodStart) });
      if (periodEnd >= cursor) cursor = nextDate(periodEnd);
      if (cursor > endsAt) break;
    }
    if (cursor <= endsAt) gaps.push({ start: cursor, end: endsAt });

    for (const [index, gap] of gaps.entries()) {
      const isFullYear = gap.start.getTime() === startsAt.getTime() && gap.end.getTime() === endsAt.getTime();
      const suffix = `${gap.start.toISOString().slice(0, 10)} - ${gap.end.toISOString().slice(0, 10)}`;
      const period = await tx.ledgerPeriod.create({
        data: {
          name: isFullYear
            ? `Exercice comptable ${year}`
            : `Exercice comptable ${year} (${index + 1}: ${suffix})`,
          startsAt: gap.start,
          endsAt: gap.end,
        },
      });
      await this.ensureAutomation(tx, period.id, actorId);
      await this.audit(tx, actorId, 'LEDGER_PERIOD_CREATED', period.id);
    }
  }

  private async ensureAutomation(tx: Prisma.TransactionClient, periodId: string, actorId: string) {
    const existing = await tx.ledgerAutomation.findUnique({ where: { periodId } });
    if (existing) {
      if (existing.actorId === actorId) return;
      await tx.ledgerAutomation.update({
        where: { periodId },
        data: { actorId, revision: { increment: 1 } },
      });
      await this.audit(tx, actorId, 'LEDGER_AUTOMATION_ACTOR_REASSIGNED', periodId);
      return;
    }
    await tx.ledgerAutomation.create({ data: { periodId, enabled: true, actorId } });
    await this.audit(tx, actorId, 'LEDGER_AUTOMATION_ENABLED', periodId);
  }

  workspace(actor: string, periodId?: string) {
    return this.transaction(actor, async (tx) => {
      const settings = await tx.companySettings.findFirst({
        orderBy: { revision: 'desc' },
        select: { timeZone: true },
      });
      const periods = await tx.ledgerPeriod.findMany({
        select: { id: true, name: true, startsAt: true, endsAt: true, closedAt: true },
        orderBy: { startsAt: 'desc' },
      });

      const today = currentCalendarDate(settings?.timeZone || DEFAULT_TIME_ZONE);
      const selectedPeriod = periodId
        ? periods.find((period) => period.id === periodId)
        : (periods.find((period) => !period.closedAt && period.startsAt <= today && period.endsAt >= today) ??
          periods.find((period) => !period.closedAt) ??
          periods[0]);
      if (periodId && !selectedPeriod) throw new NotFoundException('Période introuvable.');
      const firstOpenPeriod = [...periods]
        .filter((period) => !period.closedAt)
        .sort((left, right) => left.startsAt.getTime() - right.startsAt.getTime())[0];
      const openingBatch = await tx.stockOpeningValuationBatch.findFirst({
        orderBy: { createdAt: 'asc' },
        select: { reference: true, effectiveAt: true, createdAt: true },
      });
      const stockOpening = {
        canImport: !openingBatch && !!firstOpenPeriod,
        effectiveAt:
          !openingBatch && firstOpenPeriod
            ? new Date(firstOpenPeriod.startsAt.getTime() - 86400000).toISOString().slice(0, 10)
            : null,
        imported: !!openingBatch,
        reference: openingBatch?.reference ?? null,
        importedAt: openingBatch?.createdAt ?? null,
      };
      if (!selectedPeriod) {
        const accounts = await tx.ledgerAccount.findMany({
          select: { id: true, code: true, name: true },
          orderBy: { code: 'asc' },
        });
        return { accounts, periods, selectedPeriodId: null, overview: null, stockOpening };
      }

      const [snapshot, configuration, failures, pendingItems] = await Promise.all([
        this.statementsSnapshot(tx, selectedPeriod),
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
    });
  }

  rule(input: PostingRuleInput, actor: string) {
    return this.transaction(actor, async (tx) => {
      if (!validRuleKey(input.key)) throw new ConflictException('Clé de règle invalide.');
      const ids = [
        input.debitAccountId,
        input.creditAccountId,
        ...(input.taxAccountId ? [input.taxAccountId] : []),
      ];
      if (new Set(ids).size !== ids.length || (input.taxAccountId && input.key !== 'INVOICE'))
        throw new ConflictException('Imputation invalide.');
      if ((await tx.ledgerAccount.count({ where: { id: { in: ids } } })) !== ids.length)
        throw new NotFoundException('Compte introuvable.');
      if (!(await tx.ledgerJournal.findUnique({ where: { id: input.journalId } })))
        throw new NotFoundException('Journal introuvable.');
      const data = {
        journalId: input.journalId,
        debitAccountId: input.debitAccountId,
        creditAccountId: input.creditAccountId,
        taxAccountId: input.taxAccountId ?? null,
      };
      const rule = await tx.ledgerPostingRule.upsert({
        where: { key: input.key },
        update: data,
        create: { key: input.key, ...data },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor,
          action: 'LEDGER_RULE_UPDATED',
          entityType: 'Accounting',
          entityId: input.key,
          payload: data,
        },
      });
      return rule;
    });
  }

  postSource(
    type: Exclude<SourceType, 'STOCK_PERIODIC_VALUATION'>,
    id: string,
    actor: string,
    scope?: { periodId: string; revision?: number },
  ): Promise<PostedLedgerEntry>;
  postSource(
    type: SourceType,
    id: string,
    actor: string,
    scope?: { periodId: string; revision?: number },
  ): Promise<PostedLedgerEntry | null>;
  postSource(type: SourceType, id: string, actor: string, scope?: { periodId: string; revision?: number }) {
    return this.transaction(actor, async (tx) => {
      if (scope?.revision !== undefined) {
        await tx.$queryRaw`SELECT "periodId" FROM "LedgerAutomation" WHERE "periodId" = ${scope.periodId}::uuid FOR UPDATE`;
        const configuration = await tx.ledgerAutomation.findUnique({
          where: { periodId: scope.periodId },
        });
        if (
          !configuration?.enabled ||
          configuration.actorId !== actor ||
          configuration.revision !== scope.revision
        )
          throw new ConflictException('Automatisation désactivée ou configuration modifiée.');
      }
      if (type === 'STOCK_PERIODIC_VALUATION')
        return this.postStockPeriodValuation(tx, id, actor, scope?.periodId);
      const previous = await tx.ledgerEntry.findUnique({
        where: { sourceType_sourceId: { sourceType: type, sourceId: id } },
        include: { lines: true },
      });
      if (previous?.postedAt) {
        if (scope && previous.periodId !== scope.periodId)
          throw new ConflictException('Écriture rattachée à une autre période.');
        await tx.ledgerAutomationFailure.deleteMany({
          where: { periodId: previous.periodId, sourceType: type, sourceId: id },
        });
        return previous;
      }
      if (previous) throw new ConflictException('Écriture source non validée.');
      await lockSource(tx, type, id);
      const posting = await buildSourcePosting(tx, type, id);
      const date = posting.date.toISOString().slice(0, 10);
      const day = calendarDate(date);
      const period = await tx.ledgerPeriod.findFirst({
        where: { startsAt: { lte: day }, endsAt: { gte: day }, closedAt: null },
      });
      if (!period || (scope && period.id !== scope.periodId))
        throw new ConflictException('Aucune période ouverte autorisée à la date de la pièce.');
      return this.write(
        tx,
        {
          journalId: posting.journalId,
          periodId: period.id,
          date,
          description: posting.description,
          operationKey: randomUUID(),
          lines: posting.lines,
        },
        actor,
        posting.reversalOfId,
        { sourceType: type, sourceId: id },
      );
    });
  }

  private async postStockPeriodValuation(
    tx: Prisma.TransactionClient,
    periodId: string,
    actor: string,
    scopedPeriodId?: string,
  ): Promise<PostedLedgerEntry | null> {
    const period = await tx.ledgerPeriod.findUnique({ where: { id: periodId } });
    if (!period || period.closedAt || (scopedPeriodId && scopedPeriodId !== periodId))
      throw new ConflictException('Période de valorisation invalide ou clôturée.');
    const existing = await tx.ledgerStockPeriodValuation.findUnique({ where: { periodId } });
    if (existing)
      return existing.entryId
        ? tx.ledgerEntry.findUnique({ where: { id: existing.entryId }, include: { lines: true } })
        : null;
    const settings = await tx.companySettings.findFirst({
      orderBy: { revision: 'desc' },
      select: { timeZone: true },
    });
    if (period.endsAt >= currentCalendarDate(settings?.timeZone || DEFAULT_TIME_ZONE))
      throw new ConflictException('La valorisation CMP attend la fin de période.');

    const otherSources = await tx.$queryRaw<{ count: string }[]>`
      SELECT count(*)::text AS count FROM "LedgerPendingSource"
      WHERE date >= ${period.startsAt}::date AND date < (${period.endsAt}::date + 1)
        AND type <> 'STOCK_PERIODIC_VALUATION'
    `;
    if (Number(otherSources[0]?.count ?? '0') > 0)
      throw new ConflictException(
        'Les autres pièces de la période doivent être comptabilisées avant le stock.',
      );
    if (await tx.ledgerEntry.count({ where: { periodId, postedAt: null } }))
      throw new ConflictException('Les écritures brouillon doivent être traitées avant le stock.');
    if (await tx.ledgerPeriod.count({ where: { endsAt: { lt: period.startsAt }, closedAt: null } }))
      throw new ConflictException(
        'Les périodes précédentes doivent être traitées avant la valorisation CMP.',
      );

    const priorDay = calendarDate(new Date(period.startsAt.getTime() - 86400000).toISOString().slice(0, 10));
    const previousPeriod = await tx.ledgerPeriod.findFirst({
      where: { endsAt: { lt: period.startsAt } },
      orderBy: { endsAt: 'desc' },
    });
    let openingBatchId: string | null = null;
    let openingLines: { productId: string; quantity: Prisma.Decimal; value: Prisma.Decimal }[] = [];
    if (
      previousPeriod &&
      new Date(previousPeriod.endsAt.getTime() + 86400000).getTime() === period.startsAt.getTime()
    ) {
      const previousValuation = await tx.ledgerStockPeriodValuation.findUnique({
        where: { periodId: previousPeriod.id },
        include: { lines: true },
      });
      if (!previousValuation)
        throw new ConflictException('La valorisation CMP de la période précédente est absente.');
      openingBatchId = previousValuation.openingBatchId;
      openingLines = previousValuation.lines.map((line) => ({
        productId: line.productId,
        quantity: line.closingQuantity,
        value: line.closingValue,
      }));
    } else {
      const batch = await tx.stockOpeningValuationBatch.findFirst({
        where: { effectiveAt: priorDay },
        include: { lines: true },
      });
      if (!batch) throw new ConflictException('Importez la valorisation initiale avant le calcul CMP.');
      openingBatchId = batch.id;
      openingLines = batch.lines.map((line) => ({
        productId: line.productId,
        quantity: line.quantity,
        value: line.totalValue,
      }));
    }

    const afterPeriod = new Date(period.endsAt.getTime() + 86400000);
    const [receipts, returns, periodMovements, currentStocks, laterMovements] = await Promise.all([
      tx.goodsReceiptLine.findMany({
        where: { receipt: { status: 'CONFIRMED', receivedAt: { gte: period.startsAt, lt: afterPeriod } } },
        select: { productId: true, quantity: true, unitCost: true },
      }),
      tx.supplierReturnLine.findMany({
        where: {
          supplierReturn: { status: 'CONFIRMED', confirmedAt: { gte: period.startsAt, lt: afterPeriod } },
        },
        select: { receiptLine: { select: { productId: true } }, quantity: true, total: true },
      }),
      tx.stockMovement.findMany({
        where: { createdAt: { gte: period.startsAt, lt: afterPeriod } },
        select: { productId: true, quantity: true },
      }),
      tx.storeStock.findMany({ select: { productId: true, quantity: true } }),
      tx.stockMovement.findMany({
        where: { createdAt: { gte: afterPeriod } },
        select: { productId: true, quantity: true },
      }),
    ]);
    type Amounts = {
      openingQuantity: Prisma.Decimal;
      openingValue: Prisma.Decimal;
      purchaseQuantity: Prisma.Decimal;
      purchaseValue: Prisma.Decimal;
      returnQuantity: Prisma.Decimal;
      returnValue: Prisma.Decimal;
      periodMovement: Prisma.Decimal;
      closingQuantity: Prisma.Decimal;
      currentQuantity: Prisma.Decimal;
      laterMovement: Prisma.Decimal;
    };
    const byProduct = new Map<string, Amounts>();
    const zero = () => new Prisma.Decimal(0);
    const product = (productId: string): Amounts => {
      let row = byProduct.get(productId);
      if (!row) {
        row = {
          openingQuantity: zero(),
          openingValue: zero(),
          purchaseQuantity: zero(),
          purchaseValue: zero(),
          returnQuantity: zero(),
          returnValue: zero(),
          periodMovement: zero(),
          closingQuantity: zero(),
          currentQuantity: zero(),
          laterMovement: zero(),
        };
        byProduct.set(productId, row);
      }
      return row;
    };
    for (const line of openingLines) {
      const row = product(line.productId);
      row.openingQuantity = row.openingQuantity.plus(line.quantity);
      row.openingValue = row.openingValue.plus(line.value);
    }
    for (const line of receipts) {
      const row = product(line.productId);
      row.purchaseQuantity = row.purchaseQuantity.plus(line.quantity);
      row.purchaseValue = row.purchaseValue.plus(
        line.quantity.mul(line.unitCost).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
      );
    }
    for (const line of returns) {
      const row = product(line.receiptLine.productId);
      row.returnQuantity = row.returnQuantity.plus(line.quantity);
      row.returnValue = row.returnValue.plus(line.total);
    }
    for (const movement of periodMovements)
      product(movement.productId).periodMovement = product(movement.productId).periodMovement.plus(
        movement.quantity,
      );
    for (const stock of currentStocks)
      product(stock.productId).currentQuantity = product(stock.productId).currentQuantity.plus(
        stock.quantity,
      );
    for (const movement of laterMovements)
      product(movement.productId).laterMovement = product(movement.productId).laterMovement.plus(
        movement.quantity,
      );

    const valuationLines: {
      productId: string;
      openingQuantity: Prisma.Decimal;
      openingValue: Prisma.Decimal;
      purchaseQuantity: Prisma.Decimal;
      purchaseValue: Prisma.Decimal;
      returnQuantity: Prisma.Decimal;
      returnValue: Prisma.Decimal;
      closingQuantity: Prisma.Decimal;
      averageCost: Prisma.Decimal;
      closingValue: Prisma.Decimal;
    }[] = [];
    let openingValue = zero();
    let purchaseValue = zero();
    let returnValue = zero();
    let closingValue = zero();
    for (const [productId, row] of [...byProduct].sort(([left], [right]) => left.localeCompare(right))) {
      const closingQuantity = row.currentQuantity.minus(row.laterMovement);
      if (!closingQuantity.eq(row.openingQuantity.plus(row.periodMovement)))
        throw new ConflictException(
          'Le stock physique de clôture ne correspond pas aux mouvements enregistrés.',
        );
      const cmp = calculateWeightedAverageStock({
        openingQuantity: row.openingQuantity,
        openingValue: row.openingValue,
        purchaseQuantity: row.purchaseQuantity,
        purchaseValue: row.purchaseValue,
        returnQuantity: row.returnQuantity,
        returnValue: row.returnValue,
        closingQuantity,
      });
      if (!cmp.ok) throw new ConflictException(cmp.error);
      const averageCost = cmp.averageCost;
      const productClosingValue = cmp.closingValue;
      openingValue = openingValue.plus(row.openingValue);
      purchaseValue = purchaseValue.plus(row.purchaseValue);
      returnValue = returnValue.plus(row.returnValue);
      closingValue = closingValue.plus(productClosingValue);
      valuationLines.push({
        productId,
        openingQuantity: row.openingQuantity.toDecimalPlaces(3),
        openingValue: row.openingValue.toDecimalPlaces(2),
        purchaseQuantity: row.purchaseQuantity.toDecimalPlaces(3),
        purchaseValue: row.purchaseValue.toDecimalPlaces(2),
        returnQuantity: row.returnQuantity.toDecimalPlaces(3),
        returnValue: row.returnValue.toDecimalPlaces(2),
        closingQuantity: closingQuantity.toDecimalPlaces(3),
        averageCost,
        closingValue: productClosingValue,
      });
    }
    const adjustment = closingValue.minus(openingValue).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    let entry: PostedLedgerEntry | null = null;
    if (!adjustment.isZero()) {
      const [stockAccount, variationAccount, journal] = await Promise.all([
        tx.ledgerAccount.findUnique({ where: { code: '311000' } }),
        tx.ledgerAccount.findUnique({ where: { code: '603100' } }),
        tx.ledgerJournal.findUnique({ where: { code: 'OD' } }),
      ]);
      if (!stockAccount || !variationAccount || !journal)
        throw new ConflictException('Comptes de valorisation CMP indisponibles.');
      const amount = adjustment.abs().toFixed(2);
      entry = await this.write(
        tx,
        {
          journalId: journal.id,
          periodId,
          date: period.endsAt.toISOString().slice(0, 10),
          description: `Variation de stock au CMP — ${period.name}`,
          operationKey: randomUUID(),
          lines: adjustment.gt(0)
            ? [
                { accountId: stockAccount.id, debit: amount, credit: '0' },
                { accountId: variationAccount.id, debit: '0', credit: amount },
              ]
            : [
                { accountId: variationAccount.id, debit: amount, credit: '0' },
                { accountId: stockAccount.id, debit: '0', credit: amount },
              ],
        },
        actor,
        undefined,
        { sourceType: 'STOCK_PERIODIC_VALUATION', sourceId: periodId },
      );
    }
    await tx.ledgerStockPeriodValuation.create({
      data: {
        periodId,
        openingBatchId,
        entryId: entry?.id ?? null,
        openingValue: openingValue.toDecimalPlaces(2),
        purchaseValue: purchaseValue.toDecimalPlaces(2),
        returnValue: returnValue.toDecimalPlaces(2),
        closingValue: closingValue.toDecimalPlaces(2),
        adjustment,
        lineCount: valuationLines.length,
        lines: { create: valuationLines },
      },
    });
    await this.audit(tx, actor, 'LEDGER_STOCK_PERIOD_VALUED', periodId);
    return entry;
  }

  automation(periodId: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const period = await tx.ledgerPeriod.findUnique({ where: { id: periodId } });
      if (!period) throw new NotFoundException('Période introuvable.');
      const config = await tx.ledgerAutomation.findUnique({ where: { periodId } });
      const failures = await tx.ledgerAutomationFailure.findMany({
        where: { periodId },
        orderBy: [{ updatedAt: 'desc' }, { sourceId: 'asc' }],
        take: 100,
      });
      return {
        enabled: config?.enabled ?? false,
        closed: !!period.closedAt,
        configuration: config,
        failures,
      };
    });
  }

  configureAutomation(periodId: string, enabled: boolean, actor: string) {
    return this.transaction(actor, async (tx) => {
      const period = await tx.ledgerPeriod.findUnique({ where: { id: periodId } });
      if (!period) throw new NotFoundException('Période introuvable.');
      if (period.closedAt && enabled) throw new ConflictException('Période clôturée.');
      const config = await tx.ledgerAutomation.upsert({
        where: { periodId },
        create: { periodId, enabled, actorId: actor },
        update: { enabled, actorId: actor, revision: { increment: 1 } },
      });
      await this.audit(
        tx,
        actor,
        enabled ? 'LEDGER_AUTOMATION_ENABLED' : 'LEDGER_AUTOMATION_DISABLED',
        periodId,
      );
      return config;
    });
  }

  async runAutomaticCycle() {
    await this.ensureCurrentPeriod();
    const candidates = await this.prisma.$queryRaw<
      {
        periodId: string;
        actorId: string;
        revision: number;
        type: SourceType;
        id: string;
      }[]
    >`
      SELECT a."periodId", a."actorId", a.revision, s.type, s.id
      FROM "LedgerAutomation" a JOIN "LedgerPeriod" p ON p.id = a."periodId"
      JOIN "User" u ON u.id = a."actorId"
      JOIN "LedgerPendingSource" s ON s.date >= p."startsAt" AND s.date < p."endsAt" + 1
      LEFT JOIN "LedgerAutomationFailure" f ON f."periodId" = p.id AND f."sourceType" = s.type AND f."sourceId" = s.id
      WHERE a.enabled AND p."closedAt" IS NULL AND u.status = 'ACTIVE'
        AND EXISTS (SELECT 1 FROM "UserRole" ur JOIN "Role" r ON r.id = ur."roleId" WHERE ur."userId" = u.id AND r.code = 'ADMIN')
        AND (f."nextAttemptAt" IS NULL OR f."nextAttemptAt" <= CURRENT_TIMESTAMP)
      ORDER BY s.priority, s.date, s.type, s.id LIMIT ${LEDGER_AUTOMATION_BATCH_SIZE}
    `;
    let processed = 0;
    let failed = 0;
    for (const item of candidates) {
      try {
        await this.postSource(item.type, item.id, item.actorId, {
          periodId: item.periodId,
          revision: item.revision,
        });
        processed++;
      } catch (error) {
        failed++;
        await this.recordAutomationFailure(item, error);
      }
    }
    await this.closeExpiredPeriods();
    return { processed, failed };
  }

  private async closeExpiredPeriods(): Promise<void> {
    const actor = await this.prisma.user.findFirst({
      where: { status: 'ACTIVE', roles: { some: { role: { code: 'ADMIN' } } } },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    if (!actor) return;
    const settings = await this.prisma.companySettings.findFirst({
      orderBy: { revision: 'desc' },
      select: { timeZone: true },
    });
    const today = currentCalendarDate(settings?.timeZone || DEFAULT_TIME_ZONE);
    const periods = await this.prisma.ledgerPeriod.findMany({
      where: { closedAt: null, endsAt: { lt: today } },
      orderBy: [{ endsAt: 'asc' }, { startsAt: 'asc' }],
      select: { id: true },
    });
    for (const period of periods) {
      try {
        await this.closeAutomatically(period.id, actor.id);
      } catch (error) {
        if (error instanceof ConflictException) continue;
        throw error;
      }
    }
  }

  private async recordAutomationFailure(
    item: { periodId: string; actorId: string; revision: number; type: SourceType; id: string },
    error: unknown,
  ): Promise<void> {
    const key = { periodId: item.periodId, sourceType: item.type, sourceId: item.id };
    const lastError =
      error instanceof HttpException && [404, 409].includes(error.getStatus())
        ? error.message.slice(0, 500)
        : 'Échec technique de la comptabilisation automatique.';
    const nextAttemptAt = new Date(Date.now() + 5 * 60 * 1000);

    // A successful posting, configuration change or period closure must not leave a stale failure.
    // Retry serialization conflicts using a new snapshot, not the previous transaction.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await this.transaction(item.actorId, async (tx) => {
          await tx.$queryRaw`SELECT "periodId" FROM "LedgerAutomation" WHERE "periodId" = ${item.periodId}::uuid FOR UPDATE`;
          const config = await tx.ledgerAutomation.findUnique({ where: { periodId: item.periodId } });
          if (!config?.enabled || config.revision !== item.revision || config.actorId !== item.actorId)
            return;
          const period = await tx.ledgerPeriod.findUnique({ where: { id: item.periodId } });
          if (!period || period.closedAt) return;
          const existing = await tx.ledgerEntry.findUnique({
            where: { sourceType_sourceId: { sourceType: item.type, sourceId: item.id } },
          });
          if (existing?.postedAt) return;
          await tx.ledgerAutomationFailure.upsert({
            where: { periodId_sourceType_sourceId: key },
            create: { ...key, lastError, nextAttemptAt },
            update: { attempts: { increment: 1 }, lastError, nextAttemptAt },
          });
        });
        return;
      } catch (failure) {
        if (failure instanceof ForbiddenException) return;
        if (failure instanceof ConflictException && attempt < 2) continue;
        throw failure;
      }
    }
  }

  pending(periodId: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const period = await tx.ledgerPeriod.findUnique({ where: { id: periodId } });
      if (!period) throw new NotFoundException('Période introuvable.');
      const rows = await pendingSources(tx, period.startsAt, period.endsAt, 101);
      return { periodId, closed: !!period.closedAt, items: rows.slice(0, 100), hasMore: rows.length > 100 };
    });
  }

  importOpeningStock(effectiveAt: string, reference: string, lines: StockOpeningLineInput[], actor: string) {
    return this.transaction(actor, async (tx) => {
      const effectiveDate = calendarDate(effectiveAt);
      const period = await tx.ledgerPeriod.findFirst({
        where: { closedAt: null },
        orderBy: [{ startsAt: 'asc' }, { endsAt: 'asc' }],
      });
      if (!period) throw new ConflictException('Aucune période ouverte pour importer le stock initial.');
      const previousDay = calendarDate(
        new Date(period.startsAt.getTime() - 86400000).toISOString().slice(0, 10),
      );
      if (effectiveDate.getTime() !== previousDay.getTime())
        throw new ConflictException(
          'La date de valorisation doit précéder d’un jour la première période ouverte.',
        );
      if (await tx.stockOpeningValuationBatch.findFirst())
        throw new ConflictException(
          'Une valorisation initiale existe déjà. Elle ne peut pas être remplacée.',
        );
      await tx.$queryRaw`SELECT id FROM "LedgerPeriod" WHERE id = ${period.id}::uuid FOR UPDATE`;

      const storeCodes = [...new Set(lines.map((line) => line.storeCode.trim()))];
      const productSkus = [...new Set(lines.map((line) => line.productSku.trim()))];
      const [stores, products] = await Promise.all([
        tx.store.findMany({ where: { code: { in: storeCodes } }, select: { id: true, code: true } }),
        tx.product.findMany({ where: { sku: { in: productSkus } }, select: { id: true, sku: true } }),
      ]);
      const storesByCode = new Map(stores.map((store) => [store.code, store.id]));
      const productsBySku = new Map(products.map((product) => [product.sku, product.id]));
      if (storesByCode.size !== storeCodes.length || productsBySku.size !== productSkus.length)
        throw new ConflictException('Un code magasin ou une référence produit de l’import est introuvable.');

      const imported = new Map<
        string,
        { storeId: string; productId: string; quantity: Prisma.Decimal; value: Prisma.Decimal }
      >();
      let totalValue = new Prisma.Decimal(0);
      for (const line of lines) {
        const storeId = storesByCode.get(line.storeCode.trim());
        const productId = productsBySku.get(line.productSku.trim());
        if (!storeId || !productId) throw new ConflictException('Ligne d’import invalide.');
        const key = `${storeId}:${productId}`;
        if (imported.has(key))
          throw new ConflictException('Un produit ne peut apparaître qu’une fois par magasin.');
        const quantity = new Prisma.Decimal(line.quantity);
        const value = new Prisma.Decimal(line.value);
        if (!quantity.isFinite() || quantity.lt(0) || !value.isFinite() || value.lt(0))
          throw new ConflictException('Quantité ou valeur de stock négative ou invalide.');
        if (quantity.gt(0) && value.isZero())
          throw new ConflictException('Un stock positif doit avoir une valeur totale documentée.');
        imported.set(key, { storeId, productId, quantity, value });
        totalValue = totalValue.plus(value);
      }
      if (totalValue.gte('10000000000000000'))
        throw new ConflictException('La valeur totale dépasse la capacité comptable.');

      // Reconstruct the physical quantity on the import date from current stock and later signed movements.
      const afterOpening = new Date(effectiveAt + 'T00:00:00.000Z');
      afterOpening.setUTCDate(afterOpening.getUTCDate() + 1);
      const [currentStocks, laterMovements] = await Promise.all([
        tx.storeStock.findMany({ select: { storeId: true, productId: true, quantity: true } }),
        tx.stockMovement.findMany({
          where: { createdAt: { gte: afterOpening } },
          select: { storeId: true, productId: true, quantity: true },
        }),
      ]);
      const expected = new Map<string, Prisma.Decimal>();
      for (const stock of currentStocks) {
        const key = `${stock.storeId}:${stock.productId}`;
        expected.set(key, (expected.get(key) ?? new Prisma.Decimal(0)).plus(stock.quantity));
      }
      for (const movement of laterMovements) {
        const key = `${movement.storeId}:${movement.productId}`;
        expected.set(key, (expected.get(key) ?? new Prisma.Decimal(0)).minus(movement.quantity));
      }
      const allKeys = new Set([...expected.keys(), ...imported.keys()]);
      for (const key of allKeys) {
        const quantityAtOpening = expected.get(key) ?? new Prisma.Decimal(0);
        const importedQuantity = imported.get(key)?.quantity ?? new Prisma.Decimal(0);
        if (quantityAtOpening.lt(0) || !quantityAtOpening.eq(importedQuantity))
          throw new ConflictException(
            'Les quantités importées ne correspondent pas aux mouvements de stock à cette date.',
          );
      }

      await ensureSystemAccounting(tx, actor);
      const batch = await tx.stockOpeningValuationBatch.create({
        data: {
          reference: reference.trim(),
          effectiveAt: effectiveDate,
          createdBy: actor,
          lineCount: imported.size,
          lines: {
            create: [...imported.values()].map((line) => ({
              storeId: line.storeId,
              productId: line.productId,
              quantity: line.quantity,
              totalValue: line.value,
            })),
          },
        },
      });

      let openingEntryId: string | null = null;
      if (totalValue.gt(0)) {
        const [stockAccount, suspenseAccount, journal] = await Promise.all([
          tx.ledgerAccount.findUnique({ where: { code: '311000' } }),
          tx.ledgerAccount.findUnique({ where: { code: '471000' } }),
          tx.ledgerJournal.findUnique({ where: { code: 'OD' } }),
        ]);
        if (!stockAccount || !suspenseAccount || !journal)
          throw new ConflictException('Comptes d’ouverture du stock indisponibles.');
        const entry = await this.write(
          tx,
          {
            journalId: journal.id,
            periodId: period.id,
            date: period.startsAt.toISOString().slice(0, 10),
            description: `Import initial du stock — ${reference.trim()}`,
            operationKey: randomUUID(),
            lines: [
              { accountId: stockAccount.id, debit: totalValue.toFixed(2), credit: '0' },
              { accountId: suspenseAccount.id, debit: '0', credit: totalValue.toFixed(2) },
            ],
          },
          actor,
          undefined,
          { sourceType: 'STOCK_OPENING_VALUATION', sourceId: batch.id },
        );
        openingEntryId = entry.id;
        await tx.stockOpeningValuationBatch.update({ where: { id: batch.id }, data: { entryId: entry.id } });
      }
      await this.audit(tx, actor, 'LEDGER_STOCK_OPENING_IMPORTED', batch.id);
      return {
        id: batch.id,
        reference: batch.reference,
        effectiveAt: batch.effectiveAt,
        lineCount: imported.size,
        totalValue: totalValue.toFixed(2),
        openingEntryId,
        offsetAccount: totalValue.gt(0) ? '471000' : null,
      };
    });
  }

  async postPending(periodId: string, actor: string) {
    const pending = await this.pending(periodId, actor);
    if (pending.closed) throw new ConflictException('Période clôturée.');
    const results: { type: SourceType; id: string; entryId?: string; error?: string }[] = [];
    // Each source gets an independent serializable transaction, allowing progress despite a missing rule.
    for (const item of pending.items.slice(0, 25)) {
      try {
        if (!item.date) throw new ConflictException('Date comptable manquante sur la pièce.');
        const entry = await this.postSource(item.type, item.id, actor, { periodId });
        results.push({ type: item.type, id: item.id, ...(entry ? { entryId: entry.id } : {}) });
      } catch (error) {
        if (!(error instanceof HttpException) || ![404, 409].includes(error.getStatus())) throw error;
        results.push({ type: item.type, id: item.id, error: error.message });
      }
    }
    return { results, remaining: await this.pending(periodId, actor) };
  }

  account(code: string, name: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const result = await tx.ledgerAccount.create({ data: { code, name } });
      await this.audit(tx, actor, 'LEDGER_ACCOUNT_CREATED', result.id);
      return result;
    });
  }

  classify(accountId: string, category: AccountClass, actor: string) {
    return this.transaction(actor, async (tx) => {
      await tx.$queryRaw`SELECT id FROM "LedgerAccount" WHERE id = ${accountId}::uuid FOR UPDATE`;
      if (!(await tx.ledgerAccount.findUnique({ where: { id: accountId } })))
        throw new NotFoundException('Compte introuvable.');
      const existing = await tx.ledgerAccountClassification.findUnique({ where: { accountId } });
      if (existing?.category === category) return existing;
      if (
        existing &&
        (await tx.ledgerLine.count({ where: { accountId, entry: { postedAt: { not: null } } } }))
      )
        throw new ConflictException('Classification déjà utilisée dans une écriture validée.');
      const result = await tx.ledgerAccountClassification.upsert({
        where: { accountId },
        create: { accountId, category, classifiedBy: actor },
        update: { category, classifiedBy: actor, classifiedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor,
          entityType: 'Accounting',
          entityId: accountId,
          action: 'LEDGER_ACCOUNT_CLASSIFIED',
          payload: { previous: existing?.category ?? null, category },
        },
      });
      return result;
    });
  }

  statements(periodId: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const period = await tx.ledgerPeriod.findUnique({ where: { id: periodId } });
      if (!period) throw new NotFoundException('Période introuvable.');
      return this.statementsForPeriod(tx, period);
    });
  }

  private async statementsForPeriod(
    tx: Prisma.TransactionClient,
    period: Pick<LedgerPeriod, 'id' | 'startsAt' | 'endsAt' | 'closedAt'>,
  ) {
    return (await this.statementsSnapshot(tx, period)).statements;
  }

  private async statementsSnapshot(
    tx: Prisma.TransactionClient,
    period: Pick<LedgerPeriod, 'id' | 'startsAt' | 'endsAt' | 'closedAt'>,
  ) {
    const rows = await tx.$queryRaw<StatementAccount[]>`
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
    const status = await tx.$queryRaw<
      {
        pendingCount: string;
        unpostedEntries: string;
        priorOpenPeriods: string;
        unvaluedStockItems: string;
        cashVarianceSessions: string;
        unreconciledSuspenseBalance: string;
      }[]
    >`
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
    const snapshotStatus = status[0];
    const pendingCount = snapshotStatus?.pendingCount ?? '0';
    const unposted = Number(snapshotStatus?.unpostedEntries ?? '0');
    const priorOpenPeriods = Number(snapshotStatus?.priorOpenPeriods ?? '0');
    const unvaluedStockItems = snapshotStatus?.unvaluedStockItems ?? '0';
    const cashVarianceSessions = snapshotStatus?.cashVarianceSessions ?? '0';
    const unreconciledSuspenseBalance = moneyText(
      aggregateCents(snapshotStatus?.unreconciledSuspenseBalance ?? '0'),
    );
    const coverage = {
      checked: true,
      unvaluedStockItems,
      cashVarianceSessions,
      unreconciledSuspenseBalance,
    };
    const report = buildFinancialStatements(rows);
    const statements = {
      periodId: period.id,
      startsAt: period.startsAt,
      endsAt: period.endsAt,
      closed: !!period.closedAt,
      pendingSources: pendingCount,
      unpostedEntries: unposted,
      priorOpenPeriods,
      coverage,
      provisional:
        !period.closedAt ||
        priorOpenPeriods !== 0 ||
        pendingCount !== '0' ||
        unposted !== 0 ||
        unvaluedStockItems !== '0' ||
        cashVarianceSessions !== '0' ||
        aggregateCents(unreconciledSuspenseBalance) !== 0n ||
        !report.complete ||
        (report.complete && !report.balanceSheet.balanced),
      ...report,
    };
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
      statements,
      balance: {
        rows: balanceRows,
        debit: moneyText(debit),
        credit: moneyText(credit),
        balanced: debit === credit,
      },
    };
  }

  journal(code: string, name: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const result = await tx.ledgerJournal.create({ data: { code, name } });
      await this.audit(tx, actor, 'LEDGER_JOURNAL_CREATED', result.id);
      return result;
    });
  }

  period(name: string, start: string, end: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const startsAt = calendarDate(start);
      const endsAt = calendarDate(end);
      if (startsAt > endsAt) throw new ConflictException('Période invalide.');
      if (
        await tx.ledgerPeriod.findFirst({ where: { startsAt: { lte: endsAt }, endsAt: { gte: startsAt } } })
      )
        throw new ConflictException('Périodes comptables chevauchantes.');
      const result = await tx.ledgerPeriod.create({ data: { name, startsAt, endsAt } });
      await tx.ledgerAutomation.create({
        data: { periodId: result.id, enabled: true, actorId: actor },
      });
      await this.audit(tx, actor, 'LEDGER_PERIOD_CREATED', result.id);
      await this.audit(tx, actor, 'LEDGER_AUTOMATION_ENABLED', result.id);
      return result;
    });
  }

  private closeAutomatically(id: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const period = await tx.ledgerPeriod.findUnique({ where: { id } });
      if (!period) throw new NotFoundException('Période introuvable.');
      if (period.closedAt) return period;
      const settings = await tx.companySettings.findFirst({
        orderBy: { revision: 'desc' },
        select: { timeZone: true },
      });
      const today = currentCalendarDate(settings?.timeZone || DEFAULT_TIME_ZONE);
      if (period.endsAt >= today)
        throw new ConflictException('Une période ne peut être clôturée avant sa date de fin.');
      if (await tx.ledgerEntry.count({ where: { periodId: id, postedAt: null } }))
        throw new ConflictException('Écritures non validées.');
      if ((await pendingSources(tx, period.startsAt, period.endsAt, 1)).length)
        throw new ConflictException('Des pièces métier restent à comptabiliser.');
      const statements = await this.statementsForPeriod(tx, period);
      if (statements.pendingSources !== '0' || statements.unpostedEntries !== 0)
        throw new ConflictException('Des opérations comptables antérieures restent à traiter.');
      if (statements.priorOpenPeriods !== 0)
        throw new ConflictException('Les périodes précédentes doivent être clôturées avant celle-ci.');
      if (!statements.complete) throw new ConflictException('Les états financiers sont incomplets.');
      if (statements.coverage.unvaluedStockItems !== '0')
        throw new ConflictException(
          'Clôture impossible : la valorisation périodique du stock au CMP n’est pas disponible.',
        );
      if (statements.coverage.cashVarianceSessions !== '0')
        throw new ConflictException('Clôture impossible : des écarts de caisse restent à traiter.');
      if (aggregateCents(statements.coverage.unreconciledSuspenseBalance) !== 0n)
        throw new ConflictException(
          'Clôture impossible : le compte d’attente 471000 contient encore un solde à rapprocher.',
        );
      if (!statements.balanceSheet.balanced)
        throw new ConflictException('Les états financiers ne sont pas équilibrés.');
      const result = await tx.ledgerPeriod.update({
        where: { id },
        data: { closedAt: new Date(), closedBy: actor },
      });
      await this.audit(tx, actor, 'LEDGER_PERIOD_CLOSED', id);
      return result;
    });
  }

  close(id: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const period = await tx.ledgerPeriod.findUnique({ where: { id } });
      if (!period) throw new NotFoundException('Période introuvable.');
      if (period.closedAt) return period;
      if (await tx.ledgerEntry.count({ where: { periodId: id, postedAt: null } }))
        throw new ConflictException('Écritures non validées.');
      if ((await pendingSources(tx, period.startsAt, period.endsAt, 1)).length)
        throw new ConflictException('Des pièces métier restent à comptabiliser.');
      const statements = await this.statementsForPeriod(tx, period);
      if (statements.pendingSources !== '0' || statements.unpostedEntries !== 0)
        throw new ConflictException('Des opérations comptables antérieures restent à traiter.');
      if (statements.priorOpenPeriods !== 0)
        throw new ConflictException('Les périodes précédentes doivent être clôturées avant celle-ci.');
      if (statements.coverage.unvaluedStockItems !== '0')
        throw new ConflictException(
          'Clôture impossible : la valorisation périodique du stock au CMP n’est pas disponible.',
        );
      if (statements.coverage.cashVarianceSessions !== '0')
        throw new ConflictException('Clôture impossible : des écarts de caisse restent à traiter.');
      if (aggregateCents(statements.coverage.unreconciledSuspenseBalance) !== 0n)
        throw new ConflictException(
          'Clôture impossible : le compte d’attente 471000 contient encore un solde à rapprocher.',
        );
      if (!statements.complete || !statements.balanceSheet.balanced)
        throw new ConflictException('Les états financiers sont incomplets ou déséquilibrés.');
      const result = await tx.ledgerPeriod.update({
        where: { id },
        data: { closedAt: new Date(), closedBy: actor },
      });
      await this.audit(tx, actor, 'LEDGER_PERIOD_CLOSED', id);
      return result;
    });
  }

  private async write(
    tx: Prisma.TransactionClient,
    input: PostingInput,
    actor: string,
    reversalOfId?: string,
    source?: { sourceType: SourceType; sourceId: string },
  ) {
    try {
      assertBalanced(input.lines);
    } catch {
      throw new ConflictException('Écriture invalide ou déséquilibrée.');
    }
    const date = calendarDate(input.date);
    const previous = await tx.ledgerEntry.findUnique({
      where: { operationKey: input.operationKey },
      include: { lines: true },
    });
    if (previous) {
      const signature = (
        lines: { accountId: string; debit: string | Prisma.Decimal; credit: string | Prisma.Decimal }[],
      ) =>
        lines
          .map((line) =>
            [
              line.accountId,
              new Prisma.Decimal(line.debit).toFixed(2),
              new Prisma.Decimal(line.credit).toFixed(2),
            ].join(':'),
          )
          .sort()
          .join('|');
      if (
        previous.actorId !== actor ||
        previous.periodId !== input.periodId ||
        previous.journalId !== input.journalId ||
        previous.date.getTime() !== date.getTime() ||
        previous.description !== input.description ||
        previous.reversalOfId !== (reversalOfId ?? null) ||
        previous.sourceType !== (source?.sourceType ?? null) ||
        previous.sourceId !== (source?.sourceId ?? null) ||
        !previous.postedAt ||
        signature(previous.lines) !== signature(input.lines)
      )
        throw new ConflictException('Clé opération déjà utilisée.');
      return previous;
    }
    const period = await tx.ledgerPeriod.findUnique({ where: { id: input.periodId } });
    if (!period || period.closedAt || date < period.startsAt || date > period.endsAt)
      throw new ConflictException('Période clôturée ou date hors période.');
    if (!(await tx.ledgerJournal.findUnique({ where: { id: input.journalId } })))
      throw new NotFoundException('Journal introuvable.');
    const ids = [...new Set(input.lines.map((line) => line.accountId))];
    if ((await tx.ledgerAccount.count({ where: { id: { in: ids } } })) !== ids.length)
      throw new NotFoundException('Compte introuvable.');
    const entry = await tx.ledgerEntry.create({
      data: {
        journalId: input.journalId,
        periodId: input.periodId,
        date,
        description: input.description,
        operationKey: input.operationKey,
        actorId: actor,
        reversalOfId,
        ...source,
      },
    });
    await tx.ledgerLine.createMany({ data: input.lines.map((line) => ({ ...line, entryId: entry.id })) });
    const posted = await tx.ledgerEntry.update({
      where: { id: entry.id },
      data: { postedAt: new Date() },
      include: { lines: true },
    });
    if (source)
      await tx.ledgerAutomationFailure.deleteMany({ where: { periodId: input.periodId, ...source } });
    await this.audit(tx, actor, reversalOfId ? 'LEDGER_ENTRY_REVERSED' : 'LEDGER_ENTRY_POSTED', entry.id);
    return posted;
  }

  post(input: PostingInput, actor: string) {
    return this.transaction(actor, (tx) => this.write(tx, input, actor));
  }

  reverse(id: string, periodId: string, date: string, reason: string, key: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const original = await tx.ledgerEntry.findUnique({ where: { id }, include: { lines: true } });
      if (
        !original?.postedAt ||
        original.reversalOfId ||
        original.sourceType ||
        calendarDate(date) < original.date
      )
        throw new ConflictException('Écriture non contrepassable.');
      return this.write(
        tx,
        {
          journalId: original.journalId,
          periodId,
          date,
          description: reason,
          operationKey: key,
          lines: original.lines.map((line) => ({
            accountId: line.accountId,
            debit: line.credit.toFixed(2),
            credit: line.debit.toFixed(2),
          })),
        },
        actor,
        id,
      );
    });
  }

  entries(periodId: string, actor: string, accountId?: string, cursor?: string) {
    return this.transaction(actor, async (tx) => {
      if (!(await tx.ledgerPeriod.findUnique({ where: { id: periodId } })))
        throw new NotFoundException('Période introuvable.');
      const where: Prisma.LedgerEntryWhereInput = {
        periodId,
        postedAt: { not: null },
        ...(accountId ? { lines: { some: { accountId } } } : {}),
      };
      if (cursor && !(await tx.ledgerEntry.findFirst({ where: { ...where, id: cursor } })))
        throw new NotFoundException('Curseur invalide.');
      const entries = await tx.ledgerEntry.findMany({
        where,
        include: { lines: { include: { account: true } }, journal: true },
        orderBy: [{ date: 'asc' }, { id: 'asc' }],
        take: 101,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      const page = entries.slice(0, 100);
      return { entries: page, nextCursor: entries.length > 100 ? page[99].id : null };
    });
  }

  trialBalance(periodId: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      if (!(await tx.ledgerPeriod.findUnique({ where: { id: periodId } })))
        throw new NotFoundException('Période introuvable.');
      return this.trialBalanceForPeriod(tx, periodId);
    });
  }

  private async trialBalanceForPeriod(tx: Prisma.TransactionClient, periodId: string) {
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

  exportData(periodId: string, actor: string): Promise<AccountingExportData> {
    return this.transaction(actor, async (tx) => {
      const period = await tx.ledgerPeriod.findUnique({ where: { id: periodId } });
      if (!period) throw new NotFoundException('Période introuvable.');

      const { statements, balance } = await this.statementsSnapshot(tx, period);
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
      const settings = await tx.companySettings.findFirst({
        orderBy: { revision: 'desc' },
        select: {
          legalName: true,
          tradeName: true,
          legalForm: true,
          taxId: true,
          registrationNumber: true,
          address: true,
          phone: true,
          email: true,
          website: true,
          logoUrl: true,
          documentFooter: true,
          timeZone: true,
        },
      });
      const logoId = settings?.logoUrl.match(
        /^\/api\/v1\/media\/images\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
      )?.[1];
      const configuredLogo = logoId
        ? await tx.imageAsset.findFirst({
            where: { id: logoId, kind: 'COMPANY_LOGO' },
            select: { data: true, mimeType: true },
          })
        : null;
      const company = {
        name: settings?.tradeName.trim() || settings?.legalName.trim() || '',
        legalName: settings?.legalName.trim() || '',
        legalForm: settings?.legalForm.trim() || '',
        taxId: settings?.taxId.trim() || '',
        registrationNumber: settings?.registrationNumber.trim() || '',
        address: settings?.address.trim() || '',
        phone: settings?.phone.trim() || '',
        email: settings?.email.trim() || '',
        website: settings?.website.trim() || '',
        footer: settings?.documentFooter.trim() || '',
        timeZone: settings?.timeZone || DEFAULT_TIME_ZONE,
      };

      return {
        period: {
          id: period.id,
          name: period.name,
          startsAt: period.startsAt,
          endsAt: period.endsAt,
          closedAt: period.closedAt,
        },
        company: {
          ...company,
          logo: configuredLogo,
        },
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
          description: entry.description,
          sourceType: entry.sourceType,
          lines: entry.lines.map((line) => ({
            accountCode: line.account.code,
            accountName: line.account.name,
            debit: line.debit.toFixed(2),
            credit: line.credit.toFixed(2),
          })),
        })),
      };
    });
  }
}
