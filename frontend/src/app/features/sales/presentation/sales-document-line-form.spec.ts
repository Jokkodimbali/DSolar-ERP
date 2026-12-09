import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import {
  applyCommercialOptionToLine,
  catalogueLine,
  catalogueProductIds,
  lineForm,
  raiseToCataloguePrice,
} from './sales-document-line-form';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const option = {
  id: id(1),
  name: 'Onduleur',
  salePrice: '250000',
  taxRate: '18',
  stocks: [
    { storeId: id(2), storeName: 'Dakar', available: '0' },
    { storeId: id(3), storeName: 'Thiès', available: '4' },
  ],
};

describe('Ligne de document de vente', () => {
  it('refuse une quantité nulle ou invalide', () => {
    expect(lineForm({ quantity: '0' }).controls.quantity.hasError('positiveQuantity')).toBe(true);
    expect(lineForm({ quantity: '2.5' }).controls.quantity.hasError('positiveQuantity')).toBe(true);
    expect(lineForm({ quantity: '2' }).controls.quantity.valid).toBe(true);
  });

  it('pré-remplit depuis le catalogue avec le premier magasin approvisionné', () => {
    expect(catalogueLine(option).getRawValue()).toEqual({
      productId: id(1),
      storeId: id(3),
      quantity: '1',
      unitPrice: '250000',
      discount: '0',
      taxRate: '18',
    });
  });

  it('complète seulement les champs vides sans remplacement', () => {
    const line = lineForm({ productId: id(1), storeId: id(2), unitPrice: '200000' });
    expect(applyCommercialOptionToLine(line, option, false)).toBe(true);
    expect(line.getRawValue()).toMatchObject({ storeId: id(2), unitPrice: '200000', taxRate: '18' });
  });

  it('remplace magasin, prix et TVA quand le produit change', () => {
    const line = lineForm({ productId: id(1), storeId: id(2), unitPrice: '200000', taxRate: '0' });
    expect(applyCommercialOptionToLine(line, option, true)).toBe(true);
    expect(line.getRawValue()).toMatchObject({ storeId: id(3), unitPrice: '250000', taxRate: '18' });
    expect(applyCommercialOptionToLine(line, option, true)).toBe(false);
  });

  it('vide la TVA d’un produit sans régime fiscal et ignore un autre produit', () => {
    const line = lineForm({ productId: id(1), storeId: id(3), unitPrice: '1', taxRate: '18' });
    applyCommercialOptionToLine(line, { ...option, taxRate: null }, false);
    expect(line.controls.taxRate.value).toBe('');
    expect(applyCommercialOptionToLine(line, { ...option, id: id(9) }, true)).toBe(false);
  });

  it('lit les produits du catalogue sans doublon ni identifiant invalide', () => {
    expect(catalogueProductIds({ catalogueProductIds: [id(1), id(1), 'x', 4, id(2)] })).toEqual([
      id(1),
      id(2),
    ]);
    expect(catalogueProductIds(null)).toEqual([]);
  });

  it('remonte au prix catalogue un prix inférieur, sans baisser un prix supérieur', () => {
    const low = lineForm({ productId: id(1), unitPrice: '200000' });
    expect(raiseToCataloguePrice(low, option)).toBe(true);
    expect(low.controls.unitPrice.value).toBe('250000');
    const high = lineForm({ productId: id(1), unitPrice: '260000' });
    expect(raiseToCataloguePrice(high, option)).toBe(false);
    expect(high.controls.unitPrice.value).toBe('260000');
    expect(raiseToCataloguePrice(lineForm({ productId: id(9), unitPrice: '1' }), option)).toBe(false);
  });
});
