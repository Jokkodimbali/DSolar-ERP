import { Prisma } from '@prisma/client';

export interface ReturnableLine {
  invoiceLineId: string;
  quantity: Prisma.Decimal;
  /** Montant HT de la ligne facturée et part déjà annulée par des avoirs. */
  net: Prisma.Decimal;
  priorNet: Prisma.Decimal;
  delivered: Prisma.Decimal;
  returned: Prisma.Decimal;
}

/** Quantité encore rendable : livrée au client et pas déjà revenue. */
export function returnableQuantity(line: ReturnableLine): Prisma.Decimal {
  const sold = Prisma.Decimal.min(line.quantity, line.delivered);
  return Prisma.Decimal.max(sold.minus(line.returned), 0);
}

/**
 * Montant HT à créditer pour une quantité rendue : au prorata de la ligne, sans jamais dépasser
 * ce qui reste facturé. Le dernier retour d’une ligne solde les arrondis.
 */
export function returnNetAmount(line: ReturnableLine, quantity: Prisma.Decimal): Prisma.Decimal {
  if (!quantity.isInteger() || quantity.lte(0))
    throw new Error('La quantité rendue doit être un entier strictement positif.');
  if (quantity.gt(returnableQuantity(line)))
    throw new Error('Quantité rendue supérieure à la quantité livrée et non encore rendue.');
  const remaining = line.net.minus(line.priorNet);
  const share = line.returned.plus(quantity).eq(line.quantity)
    ? remaining
    : line.net.times(quantity).div(line.quantity).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const amount = Prisma.Decimal.min(share, remaining);
  if (amount.lte(0)) throw new Error('Cette ligne a déjà été entièrement annulée par des avoirs.');
  return amount;
}
