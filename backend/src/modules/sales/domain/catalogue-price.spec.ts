import { assertCataloguePrices } from './catalogue-price';

describe('Prix catalogue minimal', () => {
  const products = [
    { id: 'panel', name: 'Panneau 450 W', salePrice: '85000.00' },
    { id: 'free', name: 'Accessoire', salePrice: null },
  ];

  it('accepte le prix catalogue ou un prix supérieur', () => {
    expect(() => assertCataloguePrices([{ productId: 'panel', unitPrice: '85000' }], products)).not.toThrow();
    expect(() =>
      assertCataloguePrices([{ productId: 'panel', unitPrice: '90000.50' }], products),
    ).not.toThrow();
  });

  it('refuse un prix inférieur au catalogue, même d’un centime', () => {
    expect(() => assertCataloguePrices([{ productId: 'panel', unitPrice: '84999.99' }], products)).toThrow(
      'ne peut pas être inférieur au prix catalogue (85000.00 F CFA HT)',
    );
    expect(() => assertCataloguePrices([{ productId: 'panel', unitPrice: '0' }], products)).toThrow();
  });

  it('refuse un produit sans prix de vente en vigueur', () => {
    expect(() => assertCataloguePrices([{ productId: 'free', unitPrice: '1000' }], products)).toThrow(
      'Aucun prix de vente',
    );
  });

  it('refuse un produit inconnu ou un prix mal formé', () => {
    expect(() => assertCataloguePrices([{ productId: 'other', unitPrice: '1' }], products)).toThrow();
    expect(() => assertCataloguePrices([{ productId: 'panel', unitPrice: '-1' }], products)).toThrow();
  });
});
