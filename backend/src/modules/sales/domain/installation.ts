/**
 * L'installation est une prestation : une ligne du document comme les autres pour les montants,
 * mais sans stock, sans livraison, et saisie uniquement par l'administrateur.
 * L'identifiant est celui créé par la migration `installation_service`.
 */
export const INSTALLATION_PRODUCT_ID = 'f0000000-0000-4000-8000-000000000001';

export const isInstallation = (line: { productId: string }) => line.productId === INSTALLATION_PRODUCT_ID;

export const goodsLines = <T extends { productId: string }>(lines: T[]) =>
  lines.filter((line) => !isInstallation(line));
