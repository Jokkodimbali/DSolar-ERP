import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { Prisma, type LedgerPeriod } from '@prisma/client';
import { StockOpeningLineInput } from '../application/accounting.port';
import { calendarDate } from '../domain/ledger-policy';
import { auditAccounting, previousCalendarDay } from './ledger-context';
import { writeLedgerEntry } from './ledger-entry-writer';
import { ensureSystemAccounting } from './system-accounting';

type ImportedLine = { storeId: string; productId: string; quantity: Prisma.Decimal; value: Prisma.Decimal };

/** Résout codes magasin et références produit, puis valide chaque ligne de l'import. */
async function resolveImportLines(tx: Prisma.TransactionClient, lines: StockOpeningLineInput[]) {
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

  const imported = new Map<string, ImportedLine>();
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
  return { imported, totalValue };
}

/**
 * Reconstitue la quantité physique à la date d'import (stock actuel moins mouvements ultérieurs)
 * et exige qu'elle corresponde exactement aux quantités importées.
 */
async function assertQuantitiesMatchMovements(
  tx: Prisma.TransactionClient,
  effectiveAt: string,
  imported: Map<string, ImportedLine>,
) {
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
  for (const key of new Set([...expected.keys(), ...imported.keys()])) {
    const quantityAtOpening = expected.get(key) ?? new Prisma.Decimal(0);
    const importedQuantity = imported.get(key)?.quantity ?? new Prisma.Decimal(0);
    if (quantityAtOpening.lt(0) || !quantityAtOpening.eq(importedQuantity))
      throw new ConflictException(
        'Les quantités importées ne correspondent pas aux mouvements de stock à cette date.',
      );
  }
}

/** Écriture d'ouverture : stock (311000) au débit, compte d'attente (471000) au crédit. */
async function postOpeningEntry(
  tx: Prisma.TransactionClient,
  period: LedgerPeriod,
  batchId: string,
  reference: string,
  totalValue: Prisma.Decimal,
  actor: string,
) {
  const [stockAccount, suspenseAccount, journal] = await Promise.all([
    tx.ledgerAccount.findUnique({ where: { code: '311000' } }),
    tx.ledgerAccount.findUnique({ where: { code: '471000' } }),
    tx.ledgerJournal.findUnique({ where: { code: 'OD' } }),
  ]);
  if (!stockAccount || !suspenseAccount || !journal)
    throw new ConflictException('Comptes d’ouverture du stock indisponibles.');
  return writeLedgerEntry(
    tx,
    {
      journalId: journal.id,
      periodId: period.id,
      date: period.startsAt.toISOString().slice(0, 10),
      description: `Import initial du stock — ${reference}`,
      operationKey: randomUUID(),
      lines: [
        { accountId: stockAccount.id, debit: totalValue.toFixed(2), credit: '0' },
        { accountId: suspenseAccount.id, debit: '0', credit: totalValue.toFixed(2) },
      ],
    },
    actor,
    undefined,
    { sourceType: 'STOCK_OPENING_VALUATION', sourceId: batchId },
  );
}

/** Importe, une seule fois, la valorisation initiale du stock à la veille de la première période ouverte. */
export async function importOpeningStock(
  tx: Prisma.TransactionClient,
  effectiveAt: string,
  reference: string,
  lines: StockOpeningLineInput[],
  actor: string,
) {
  const effectiveDate = calendarDate(effectiveAt);
  const period = await tx.ledgerPeriod.findFirst({
    where: { closedAt: null },
    orderBy: [{ startsAt: 'asc' }, { endsAt: 'asc' }],
  });
  if (!period) throw new ConflictException('Aucune période ouverte pour importer le stock initial.');
  if (effectiveDate.getTime() !== previousCalendarDay(period.startsAt).getTime())
    throw new ConflictException(
      'La date de valorisation doit précéder d’un jour la première période ouverte.',
    );
  if (await tx.stockOpeningValuationBatch.findFirst())
    throw new ConflictException('Une valorisation initiale existe déjà. Elle ne peut pas être remplacée.');
  await tx.$queryRaw`SELECT id FROM "LedgerPeriod" WHERE id = ${period.id}::uuid FOR UPDATE`;

  const { imported, totalValue } = await resolveImportLines(tx, lines);
  await assertQuantitiesMatchMovements(tx, effectiveAt, imported);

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
    const entry = await postOpeningEntry(tx, period, batch.id, reference.trim(), totalValue, actor);
    openingEntryId = entry.id;
    await tx.stockOpeningValuationBatch.update({ where: { id: batch.id }, data: { entryId: entry.id } });
  }
  await auditAccounting(tx, actor, 'LEDGER_STOCK_OPENING_IMPORTED', batch.id);
  return {
    id: batch.id,
    reference: batch.reference,
    effectiveAt: batch.effectiveAt,
    lineCount: imported.size,
    totalValue: totalValue.toFixed(2),
    openingEntryId,
    offsetAccount: totalValue.gt(0) ? '471000' : null,
  };
}
