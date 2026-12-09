import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { Prisma, type LedgerPeriod } from '@prisma/client';
import { calculateWeightedAverageStock } from '../domain/stock-cmp';
import { auditAccounting, companyToday, PostedLedgerEntry, previousCalendarDay } from './ledger-context';
import { writeLedgerEntry } from './ledger-entry-writer';

const DAY_MS = 86400000;

type OpeningLine = { productId: string; quantity: Prisma.Decimal; value: Prisma.Decimal };

type ProductActivity = {
  openingQuantity: Prisma.Decimal;
  openingValue: Prisma.Decimal;
  purchaseQuantity: Prisma.Decimal;
  purchaseValue: Prisma.Decimal;
  returnQuantity: Prisma.Decimal;
  returnValue: Prisma.Decimal;
  periodMovement: Prisma.Decimal;
  currentQuantity: Prisma.Decimal;
  laterMovement: Prisma.Decimal;
};

type ValuationLine = {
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
};

const zero = () => new Prisma.Decimal(0);

/** Toutes les autres pièces et périodes antérieures doivent être traitées avant le stock. */
async function assertValuationPrerequisites(tx: Prisma.TransactionClient, period: LedgerPeriod) {
  if (period.endsAt >= (await companyToday(tx)))
    throw new ConflictException('La valorisation du stock attend la fin de période.');

  const otherSources = await tx.$queryRaw<{ count: string }[]>`
    SELECT count(*)::text AS count FROM "LedgerPendingSource"
    WHERE date >= ${period.startsAt}::date AND date < (${period.endsAt}::date + 1)
      AND type <> 'STOCK_PERIODIC_VALUATION'
  `;
  if (Number(otherSources[0]?.count ?? '0') > 0)
    throw new ConflictException(
      'Les autres pièces de la période doivent être comptabilisées avant le stock.',
    );
  if (await tx.ledgerEntry.count({ where: { periodId: period.id, postedAt: null } }))
    throw new ConflictException('Les écritures brouillon doivent être traitées avant le stock.');
  if (await tx.ledgerPeriod.count({ where: { endsAt: { lt: period.startsAt }, closedAt: null } }))
    throw new ConflictException(
      'Les périodes précédentes doivent être traitées avant la valorisation du stock.',
    );
}

/**
 * Stock d'ouverture : la clôture de la période précédente si elle est contiguë,
 * sinon l'import initial daté de la veille du début de période.
 */
async function loadOpeningStock(
  tx: Prisma.TransactionClient,
  period: LedgerPeriod,
): Promise<{ openingBatchId: string | null; openingLines: OpeningLine[] }> {
  const previousPeriod = await tx.ledgerPeriod.findFirst({
    where: { endsAt: { lt: period.startsAt } },
    orderBy: { endsAt: 'desc' },
  });
  if (previousPeriod && previousPeriod.endsAt.getTime() + DAY_MS === period.startsAt.getTime()) {
    const previousValuation = await tx.ledgerStockPeriodValuation.findUnique({
      where: { periodId: previousPeriod.id },
      include: { lines: true },
    });
    if (!previousValuation)
      throw new ConflictException('La valorisation du stock de la période précédente est absente.');
    return {
      openingBatchId: previousValuation.openingBatchId,
      openingLines: previousValuation.lines.map((line) => ({
        productId: line.productId,
        quantity: line.closingQuantity,
        value: line.closingValue,
      })),
    };
  }
  const batch = await tx.stockOpeningValuationBatch.findFirst({
    where: { effectiveAt: previousCalendarDay(period.startsAt) },
    include: { lines: true },
  });
  if (!batch) throw new ConflictException('Importez la valorisation initiale du stock avant la clôture.');
  return {
    openingBatchId: batch.id,
    openingLines: batch.lines.map((line) => ({
      productId: line.productId,
      quantity: line.quantity,
      value: line.totalValue,
    })),
  };
}

/** Agrège par produit l'ouverture, les achats, les retours et les mouvements physiques. */
async function aggregateProductActivity(
  tx: Prisma.TransactionClient,
  period: LedgerPeriod,
  openingLines: OpeningLine[],
): Promise<Map<string, ProductActivity>> {
  const afterPeriod = new Date(period.endsAt.getTime() + DAY_MS);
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

  const byProduct = new Map<string, ProductActivity>();
  const product = (productId: string): ProductActivity => {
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
  for (const movement of periodMovements) {
    const row = product(movement.productId);
    row.periodMovement = row.periodMovement.plus(movement.quantity);
  }
  for (const stock of currentStocks) {
    const row = product(stock.productId);
    row.currentQuantity = row.currentQuantity.plus(stock.quantity);
  }
  for (const movement of laterMovements) {
    const row = product(movement.productId);
    row.laterMovement = row.laterMovement.plus(movement.quantity);
  }
  return byProduct;
}

/** Calcule le coût moyen pondéré de chaque produit et les totaux de la valorisation. */
function valueProducts(byProduct: Map<string, ProductActivity>) {
  const lines: ValuationLine[] = [];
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
    openingValue = openingValue.plus(row.openingValue);
    purchaseValue = purchaseValue.plus(row.purchaseValue);
    returnValue = returnValue.plus(row.returnValue);
    closingValue = closingValue.plus(cmp.closingValue);
    lines.push({
      productId,
      openingQuantity: row.openingQuantity.toDecimalPlaces(3),
      openingValue: row.openingValue.toDecimalPlaces(2),
      purchaseQuantity: row.purchaseQuantity.toDecimalPlaces(3),
      purchaseValue: row.purchaseValue.toDecimalPlaces(2),
      returnQuantity: row.returnQuantity.toDecimalPlaces(3),
      returnValue: row.returnValue.toDecimalPlaces(2),
      closingQuantity: closingQuantity.toDecimalPlaces(3),
      averageCost: cmp.averageCost,
      closingValue: cmp.closingValue,
    });
  }
  return { lines, openingValue, purchaseValue, returnValue, closingValue };
}

/** Passe l'écriture de variation de stock (311000 / 603100) au dernier jour de la période. */
async function postStockVariation(
  tx: Prisma.TransactionClient,
  period: LedgerPeriod,
  adjustment: Prisma.Decimal,
  actor: string,
): Promise<PostedLedgerEntry> {
  const [stockAccount, variationAccount, journal] = await Promise.all([
    tx.ledgerAccount.findUnique({ where: { code: '311000' } }),
    tx.ledgerAccount.findUnique({ where: { code: '603100' } }),
    tx.ledgerJournal.findUnique({ where: { code: 'OD' } }),
  ]);
  if (!stockAccount || !variationAccount || !journal)
    throw new ConflictException('Comptes de valorisation du stock indisponibles.');
  const amount = adjustment.abs().toFixed(2);
  return writeLedgerEntry(
    tx,
    {
      journalId: journal.id,
      periodId: period.id,
      date: period.endsAt.toISOString().slice(0, 10),
      description: `Variation de stock — ${period.name}`,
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
    { sourceType: 'STOCK_PERIODIC_VALUATION', sourceId: period.id },
  );
}

/**
 * Valorise le stock de fin de période au coût moyen pondéré et comptabilise la variation.
 * Idempotent : une période déjà valorisée renvoie son écriture existante.
 */
export async function postStockPeriodValuation(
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

  await assertValuationPrerequisites(tx, period);
  const { openingBatchId, openingLines } = await loadOpeningStock(tx, period);
  const valuation = valueProducts(await aggregateProductActivity(tx, period, openingLines));

  const adjustment = valuation.closingValue
    .minus(valuation.openingValue)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const entry = adjustment.isZero() ? null : await postStockVariation(tx, period, adjustment, actor);

  await tx.ledgerStockPeriodValuation.create({
    data: {
      periodId,
      openingBatchId,
      entryId: entry?.id ?? null,
      openingValue: valuation.openingValue.toDecimalPlaces(2),
      purchaseValue: valuation.purchaseValue.toDecimalPlaces(2),
      returnValue: valuation.returnValue.toDecimalPlaces(2),
      closingValue: valuation.closingValue.toDecimalPlaces(2),
      adjustment,
      lineCount: valuation.lines.length,
      lines: { create: valuation.lines },
    },
  });
  await auditAccounting(tx, actor, 'LEDGER_STOCK_PERIOD_VALUED', periodId);
  return entry;
}
