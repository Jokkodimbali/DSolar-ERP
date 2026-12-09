export interface CataloguePriceLine {
  productId: string;
  unitPrice: string;
}

export interface CatalogueProduct {
  id: string;
  name: string;
  /** Prix de vente HT actif du catalogue, ou `null` si aucun prix n'est en vigueur. */
  salePrice: string | null;
}

function cents(value: string): bigint {
  if (!/^\d{1,16}(?:\.\d{1,2})?$/.test(value)) throw new Error('Prix unitaire invalide.');
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

function formatPrice(value: bigint): string {
  return (value / 100n).toString() + '.' + String(value % 100n).padStart(2, '0');
}

/**
 * Le vendeur ne peut pas vendre sous le prix catalogue en vigueur.
 * Seule la remise, réservée aux centrales solaires, peut réduire le montant d'une ligne.
 */
export function assertCataloguePrices(lines: CataloguePriceLine[], products: CatalogueProduct[]): void {
  const byId = new Map(products.map((product) => [product.id, product]));
  for (const line of lines) {
    const product = byId.get(line.productId);
    if (!product) throw new Error('Produit inexistant ou inactif.');
    if (product.salePrice === null)
      throw new Error(
        `Aucun prix de vente n’est en vigueur pour « ${product.name} ». Définissez-le dans le catalogue.`,
      );
    const catalogue = cents(product.salePrice);
    if (cents(line.unitPrice) < catalogue)
      throw new Error(
        `Le prix de « ${product.name} » ne peut pas être inférieur au prix catalogue (${formatPrice(catalogue)} F CFA HT). Rechargez le devis.`,
      );
  }
}
