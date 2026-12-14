import { describe, expect, it } from 'vitest';
import type { Product } from '../domain/product.contract';
import { SaleSelection } from './sale-selection';

const product = (id: string) => ({ id }) as Product;

describe('sélection pour la vente', () => {
  it('garde les produits choisis d’une section à l’autre', () => {
    const selection = new SaleSelection();
    selection.ownedBy('vendeur');
    selection.items.set([product('panneau')]);
    selection.ownedBy('vendeur'); // ouverture d’une autre section
    expect(selection.items().map(({ id }) => id)).toEqual(['panneau']);
  });

  it('ne transmet pas la sélection à un autre compte', () => {
    const selection = new SaleSelection();
    selection.ownedBy('vendeur');
    selection.items.set([product('panneau')]);
    selection.ownedBy('autre');
    expect(selection.items()).toEqual([]);
  });
});
