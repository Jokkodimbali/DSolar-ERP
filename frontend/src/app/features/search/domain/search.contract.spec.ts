import { describe, expect, it } from 'vitest';
import { parseSearch, sources, searchLink } from './search.contract';

describe('Recherche globale', () => {
  it('ne conserve que les informations utiles au résultat', () => {
    const source = sources.find((entry) => entry.label === 'Produits');
    if (!source) throw new Error('Source manquante.');
    const result = parseSearch(
      {
        items: [{ id: 'id', name: 'Panneau', sku: 'PV-01', cost: '1000' }],
        pagination: { total: 1 },
      },
      source,
    );
    expect(result.items).toEqual([{ id: 'id', title: 'Panneau', subtitle: 'PV-01' }]);
    expect(() => parseSearch({ items: [], pagination: { total: -1 } }, source)).toThrow();
  });
});

describe('Lien d’un résultat de recherche', () => {
  it('ouvre l’élément cliqué', () => {
    const all = () => true;
    expect(searchLink('Produits', 'p1', all)).toEqual({ path: ['/produits'], query: { produit: 'p1' } });
    expect(searchLink('Commandes', 'c1', all)).toEqual({ path: ['/ventes/commandes', 'c1'] });
    expect(searchLink('Factures', 'f1', all)).toEqual({
      path: ['/ventes/factures'],
      query: { facture: 'f1' },
    });
    expect(searchLink('Magasins', 's1', () => false)).toEqual({ path: ['/magasins'] });
  });
});
