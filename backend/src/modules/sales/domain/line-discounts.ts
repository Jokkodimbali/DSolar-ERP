export interface DiscountedLine {
  productId: string;
  quantity: number | { toString(): string };
  unitPrice: number | { toString(): string };
  discount: number | { toString(): string };
}

const amount = (value: DiscountedLine['discount']) => Number(value.toString());

/**
 * Remises par article, en montant. Seul l'administrateur les accorde : sans ce rôle, une remise
 * n'est acceptée que si elle est déjà enregistrée à l'identique sur le devis (même quantité).
 */
export function assertLineDiscounts(
  admin: boolean,
  lines: DiscountedLine[],
  existing: DiscountedLine[],
): void {
  for (const line of lines) {
    const discount = amount(line.discount);
    if (!discount) continue;
    if (Math.round(discount * 100) > Math.round(amount(line.quantity) * amount(line.unitPrice) * 100))
      throw new Error('La remise dépasse le montant de l’article.');
    if (admin) continue;
    const granted = existing.some(
      (item) =>
        item.productId === line.productId &&
        amount(item.quantity) === amount(line.quantity) &&
        amount(item.discount) >= discount,
    );
    if (!granted) throw new Error('Seul l’administrateur accorde une remise.');
  }
}
