import { Prisma } from '@prisma/client';
import { calculateWeightedAverageStock } from './stock-cmp';

const D = (value: string) => new Prisma.Decimal(value);

describe('Valorisation périodique au coût moyen pondéré', () => {
  it('pondère le stock d’ouverture et les réceptions, puis arrondit le CMP et la valeur de clôture', () => {
    const result = calculateWeightedAverageStock({
      openingQuantity: D('10'),
      openingValue: D('100'),
      purchaseQuantity: D('10'),
      purchaseValue: D('150'),
      returnQuantity: D('2'),
      returnValue: D('30'),
      closingQuantity: D('12'),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.availableQuantity.toFixed(3)).toBe('18.000');
    expect(result.availableValue.toFixed(2)).toBe('220.00');
    expect(result.averageCost.toFixed(6)).toBe('12.222222');
    expect(result.closingValue.toFixed(2)).toBe('146.67');
  });

  it('bloque un stock positif sans quantité ni valeur de coût fiable', () => {
    const result = calculateWeightedAverageStock({
      openingQuantity: D('0'),
      openingValue: D('0'),
      purchaseQuantity: D('0'),
      purchaseValue: D('0'),
      returnQuantity: D('0'),
      returnValue: D('0'),
      closingQuantity: D('1'),
    });
    expect(result).toEqual({
      ok: false,
      error: 'Stock positif sans quantité disponible pour calculer le coût moyen.',
    });
  });

  it('refuse des retours dont la quantité ou la valeur dépasse les coûts disponibles', () => {
    const result = calculateWeightedAverageStock({
      openingQuantity: D('1'),
      openingValue: D('10'),
      purchaseQuantity: D('0'),
      purchaseValue: D('0'),
      returnQuantity: D('2'),
      returnValue: D('20'),
      closingQuantity: D('0'),
    });
    expect(result).toEqual({
      ok: false,
      error: 'Les retours fournisseurs dépassent les quantités valorisables.',
    });
  });
});
