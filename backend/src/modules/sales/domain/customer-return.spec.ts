import { Prisma } from '@prisma/client';
import { returnableQuantity, returnNetAmount } from './customer-return';

const d = (value: string | number) => new Prisma.Decimal(value);
const line = (over: Partial<Record<'net' | 'priorNet' | 'delivered' | 'returned', number>> = {}) => ({
  invoiceLineId: 'l',
  quantity: d(3),
  net: d(over.net ?? 100),
  priorNet: d(over.priorNet ?? 0),
  delivered: d(over.delivered ?? 3),
  returned: d(over.returned ?? 0),
});

describe('retour client', () => {
  it('ne reprend que des articles livrés et pas déjà rendus', () => {
    expect(returnableQuantity(line({ delivered: 2 })).toNumber()).toBe(2);
    expect(returnableQuantity(line({ returned: 1 })).toNumber()).toBe(2);
    expect(() => returnNetAmount(line({ delivered: 0 }), d(1))).toThrow('livrée');
    expect(() => returnNetAmount(line(), d('1.5'))).toThrow('entier');
  });

  it('crédite au prorata et solde les arrondis au dernier retour', () => {
    expect(returnNetAmount(line(), d(1)).toFixed(2)).toBe('33.33');
    expect(returnNetAmount(line({ returned: 2, priorNet: 66.66 }), d(1)).toFixed(2)).toBe('33.34');
  });

  it('ne dépasse jamais le montant encore facturé', () => {
    expect(returnNetAmount(line({ priorNet: 90 }), d(1)).toFixed(2)).toBe('10.00');
    expect(() => returnNetAmount(line({ priorNet: 100 }), d(1))).toThrow('entièrement annulée');
  });
});
