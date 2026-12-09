import { describe, expect, it } from 'vitest';
import {
  deliveryInput,
  deliveryUpdateInput,
  deliveryKey,
  matchesDelivery,
  parseDelivery,
  parseDeliveryProgress,
} from './delivery.contract';

const id = 'c31ac59c-8148-4664-8745-496a9618f202';
const key = deliveryKey({ storeId: id, productId: id });
const row = {
  orderId: id,
  status: 'PARTIALLY_DELIVERED',
  lines: [
    {
      storeId: id,
      productId: id,
      store: 'Dakar',
      product: 'Panneau',
      sku: 'PV',
      quantity: '3',
      delivered: '1',
      remaining: '2',
    },
  ],
};
describe('Bons de livraison', () => {
  it('vérifie les reliquats exacts et refuse un dépassement', () => {
    const progress = parseDeliveryProgress(row, id);
    expect(deliveryInput(progress, { [key]: '1' }, id).lines[0]?.quantity).toBe('1');
    expect(() => deliveryInput(progress, { [key]: '3' }, id)).toThrow();
    expect(() => deliveryInput(progress, { [key]: '1,5' }, id)).toThrow('nombre entier');
    expect(() =>
      parseDeliveryProgress({ ...row, lines: row.lines.map((line) => ({ ...line, remaining: '3' })) }, id),
    ).toThrow();
  });
  it('compare la référence et les lignes du bon récupéré', () => {
    const input = deliveryInput(parseDeliveryProgress(row, id), { [key]: '1' }, id);
    const note = parseDelivery(
      {
        id,
        orderId: id,
        number: 'BL-' + id.toUpperCase(),
        status: 'DRAFT',
        deliveredAt: null,
        lines: [{ id, deliveryId: id, storeId: id, productId: id, quantity: '1.000' }],
      },
      id,
    );
    expect(matchesDelivery(note, input)).toBe(true);
    expect(
      matchesDelivery(note, { ...input, lines: input.lines.map((line) => ({ ...line, quantity: '1.001' })) }),
    ).toBe(false);
  });
  it('permet de modifier un brouillon sans dépasser le reliquat augmenté de sa quantité actuelle', () => {
    const progress = parseDeliveryProgress(row, id);
    const current = parseDelivery(
      {
        id,
        orderId: id,
        number: 'BL-TEST',
        status: 'DRAFT',
        deliveredAt: null,
        lines: [{ id, deliveryId: id, storeId: id, productId: id, quantity: '1' }],
      },
      id,
    );
    expect(deliveryUpdateInput(progress, { [key]: '3' }, current).lines[0]?.quantity).toBe('3');
    expect(() => deliveryUpdateInput(progress, { [key]: '4' }, current)).toThrow();
    expect(() => deliveryUpdateInput(progress, { [key]: '2.5' }, current)).toThrow('nombre entier');
  });
});
