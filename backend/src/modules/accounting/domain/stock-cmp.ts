import { Prisma } from '@prisma/client';

export interface StockCmpInput {
  openingQuantity: Prisma.Decimal;
  openingValue: Prisma.Decimal;
  purchaseQuantity: Prisma.Decimal;
  purchaseValue: Prisma.Decimal;
  returnQuantity: Prisma.Decimal;
  returnValue: Prisma.Decimal;
  closingQuantity: Prisma.Decimal;
}

export type StockCmpResult =
  | {
      ok: true;
      availableQuantity: Prisma.Decimal;
      availableValue: Prisma.Decimal;
      averageCost: Prisma.Decimal;
      closingValue: Prisma.Decimal;
    }
  | { ok: false; error: string };

export function calculateWeightedAverageStock(input: StockCmpInput): StockCmpResult {
  const { openingQuantity, openingValue, purchaseQuantity, purchaseValue, returnQuantity, returnValue } =
    input;
  const availableQuantity = openingQuantity.plus(purchaseQuantity).minus(returnQuantity);
  const availableValue = openingValue.plus(purchaseValue).minus(returnValue);
  if (
    [openingQuantity, openingValue, purchaseQuantity, purchaseValue, returnQuantity, returnValue].some(
      (value) => value.lt(0),
    ) ||
    input.closingQuantity.lt(0)
  )
    return { ok: false, error: 'Quantités ou coûts moyens incohérents pour un produit.' };
  if (openingQuantity.isZero() && openingValue.gt(0))
    return { ok: false, error: 'Une valeur initiale existe sans quantité de stock correspondante.' };
  if (returnQuantity.gt(openingQuantity.plus(purchaseQuantity)))
    return { ok: false, error: 'Les retours fournisseurs dépassent les quantités valorisables.' };
  if (availableValue.lt(0))
    return { ok: false, error: 'Quantités ou coûts moyens incohérents pour un produit.' };
  if (input.closingQuantity.gt(0) && availableQuantity.isZero())
    return { ok: false, error: 'Stock positif sans quantité disponible pour calculer le coût moyen.' };
  if (availableQuantity.gt(0) && availableValue.isZero())
    return { ok: false, error: 'Valeur d’achat absente pour calculer le coût moyen.' };

  const averageCost = availableQuantity.gt(0)
    ? availableValue.div(availableQuantity).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP)
    : new Prisma.Decimal(0);
  const closingValue = input.closingQuantity
    .mul(averageCost)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  return { ok: true, availableQuantity, availableValue, averageCost, closingValue };
}
