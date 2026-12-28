import { assertLineDiscounts } from './line-discounts';

const line = (discount: number, quantity = 2, productId = 'p') => ({
  productId,
  quantity,
  unitPrice: 100,
  discount,
});

describe('Remises par article', () => {
  it('laisse l’administrateur remiser n’importe quel article', () => {
    expect(() => assertLineDiscounts(true, [line(50)], [])).not.toThrow();
  });

  it('refuse une remise supérieure au montant de l’article', () => {
    expect(() => assertLineDiscounts(true, [line(200.01)], [])).toThrow('dépasse le montant');
  });

  it('interdit au vendeur d’accorder ou d’augmenter une remise', () => {
    expect(() => assertLineDiscounts(false, [line(1)], [])).toThrow('Seul l’administrateur');
    expect(() => assertLineDiscounts(false, [line(20)], [line(10)])).toThrow('Seul l’administrateur');
    // Réduire la quantité en gardant la même remise revient à baisser le prix.
    expect(() => assertLineDiscounts(false, [line(10, 1)], [line(10, 2)])).toThrow('Seul l’administrateur');
  });

  it('laisse le vendeur enregistrer un devis sans toucher à la remise accordée', () => {
    expect(() => assertLineDiscounts(false, [line(10), line(0, 1, 'q')], [line(10)])).not.toThrow();
  });
});
