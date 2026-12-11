import type { LineDraft } from './proforma.contract';

/** Article de service créé par la migration ; le serveur en porte la même référence. */
export const INSTALLATION_PRODUCT_ID = 'f0000000-0000-4000-8000-000000000001';

/** Sépare la ligne d’installation des marchandises ; son montant s’affiche dans un champ à part. */
export function splitInstallation<T extends { productId: string; unitPrice: string }>(
  lines: readonly T[],
): { goods: T[]; installation: string } {
  const service = lines.find((line) => line.productId === INSTALLATION_PRODUCT_ID);
  return {
    goods: lines.filter((line) => line.productId !== INSTALLATION_PRODUCT_ID),
    installation: service ? service.unitPrice.replace(/\.0+$/, '') : '',
  };
}

/** Lignes de l’aperçu : l’installation s’ajoute aux marchandises, sans TVA. */
export function withInstallation(lines: readonly LineDraft[], amount: string): LineDraft[] {
  if (!/[1-9]/.test(amount)) return [...lines];
  return [
    ...lines,
    {
      productId: INSTALLATION_PRODUCT_ID,
      storeId: lines[0]?.storeId ?? '',
      quantity: '1',
      unitPrice: amount,
      discount: '0',
      taxRate: '0',
    },
  ];
}
