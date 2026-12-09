import { describe, expect, it } from 'vitest';
import {
  buildProformaPreview,
  catalogueWarnings,
  centsToAmount,
  formatTaxRate,
  isPositiveQuantity,
  orderStatusLabel,
  priceLine,
  salesDocumentPdfFilename,
  scaled,
} from './sales-document-pricing';

describe('Calculs d’aperçu des documents de vente', () => {
  it('convertit les saisies décimales en entiers et refuse les formats invalides', () => {
    expect(scaled('12,5', 2, 16)).toBe(1250n);
    expect(scaled(' 3 ', 3, 15)).toBe(3000n);
    expect(scaled('1.234', 2, 16)).toBeNull();
    expect(scaled('-1', 2, 16)).toBeNull();
    expect(scaled('abc', 2, 16)).toBeNull();
    expect(scaled('1234', 2, 3)).toBeNull();
  });

  it('formate les montants et les taux', () => {
    expect(centsToAmount(12345n)).toBe('123.45');
    expect(centsToAmount(5n)).toBe('0.05');
    expect(formatTaxRate('18.0000')).toBe('18');
    expect(formatTaxRate('5.5000')).toBe('5,5');
  });

  it('n’accepte que des quantités strictement positives', () => {
    expect(isPositiveQuantity('1')).toBe(true);
    expect(isPositiveQuantity('0.001')).toBe(false);
    expect(isPositiveQuantity('2.5')).toBe(false);
    expect(isPositiveQuantity('0')).toBe(false);
    expect(isPositiveQuantity('')).toBe(false);
    expect(isPositiveQuantity(3)).toBe(false);
  });

  it('calcule le HT après remise puis la TVA arrondie au centime', () => {
    const line = priceLine({ quantity: '3', unitPrice: '1000', discount: '500', taxRate: '18' });
    expect(line.htCents).toBe(250000n);
    expect(line.taxCents).toBe(45000n);
  });

  it('arrondit le HT au centime le plus proche', () => {
    // 0,333 × 10,01 = 3,33333 → 3,33
    expect(priceLine({ quantity: '0.333', unitPrice: '10.01', discount: '0', taxRate: '0' }).htCents).toBe(
      333n,
    );
  });

  it('ramène à zéro une ligne dont la remise dépasse le montant', () => {
    const line = priceLine({ quantity: '1', unitPrice: '100', discount: '150', taxRate: '18' });
    expect(line.htCents).toBe(0n);
    expect(line.taxCents).toBe(0n);
  });

  it('construit l’aperçu du devis avec ses totaux', () => {
    const preview = buildProformaPreview(
      [
        { productId: 'a', quantity: '2', unitPrice: '1000', discount: '0', taxRate: '18' },
        { productId: 'b', quantity: '1', unitPrice: '500', discount: '0', taxRate: '0' },
      ],
      (id) => (id === 'a' ? 'Panneau solaire' : undefined),
    );
    expect(preview.lines[0]).toMatchObject({
      name: 'Panneau solaire',
      ht: '2000.00',
      tax: '360.00',
      taxRate: '18',
    });
    expect(preview.lines[1]?.name).toBe('Article à sélectionner');
    expect(preview).toMatchObject({ ht: '2500.00', tax: '360.00', total: '2860.00', pricingReady: true });
  });

  it('signale un devis dont une ligne n’a pas encore de tarif', () => {
    const preview = buildProformaPreview(
      [{ productId: 'a', quantity: '1', unitPrice: '', discount: '0', taxRate: '' }],
      () => 'Produit',
    );
    expect(preview.pricingReady).toBe(false);
    expect(preview.lines[0]).toMatchObject({ unitPrice: null, taxRate: null });
  });

  it('liste les avertissements de pré-remplissage depuis le catalogue', () => {
    expect(
      catalogueWarnings([{ id: 'a', name: 'A', salePrice: '10', taxRate: '18', stocks: [] }], 2),
    ).toEqual([
      'Certains produits ne sont plus actifs ou ne sont pas disponibles.',
      'Aucun magasin accessible n’est associé à certains produits.',
    ]);
    expect(
      catalogueWarnings(
        [
          {
            id: 'a',
            name: 'A',
            salePrice: '10',
            taxRate: '18',
            stocks: [{ storeId: 's', storeName: 'S', available: '0' }],
          },
        ],
        1,
      ),
    ).toEqual(['Certains produits n’ont pas de stock disponible dans les magasins accessibles.']);
  });

  it('traduit les statuts et produit des noms de fichiers sûrs', () => {
    expect(orderStatusLabel('PARTIALLY_DELIVERED')).toBe('Partiellement livrée');
    expect(orderStatusLabel('INCONNU')).toBe('INCONNU');
    expect(salesDocumentPdfFilename('proforma', 'PF/2026 é-001')).toBe('devis-PF-2026-e-001.pdf');
    expect(salesDocumentPdfFilename('delivery', '///')).toBe('bon-livraison.pdf');
  });
});
