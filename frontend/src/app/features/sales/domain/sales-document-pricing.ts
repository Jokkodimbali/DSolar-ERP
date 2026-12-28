import type { SaleOption } from './proforma.contract';
import type { SalesDocumentKind } from './sales-document-draft.contract';

/**
 * Calculs d'aperçu des documents de vente, en entiers (BigInt) pour éviter les erreurs d'arrondi.
 * Le serveur reste l'autorité : ces montants servent uniquement à l'affichage avant enregistrement.
 */

/** Convertit un décimal saisi en entier à `decimals` décimales, ou `null` si la saisie est invalide. */
export function scaled(value: string, decimals: number, maxWhole: number): bigint | null {
  const normalized = value.trim().replace(',', '.');
  if (!new RegExp('^\\d{1,' + maxWhole + '}(?:\\.\\d{1,' + decimals + '})?$').test(normalized)) return null;
  const [whole = '0', fraction = ''] = normalized.split('.');
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0'));
}

/** Division entière arrondie au plus proche (moitié vers le haut). */
export function roundDiv(value: bigint, divisor: bigint): bigint {
  return (value + divisor / 2n) / divisor;
}

/** Centimes vers texte décimal à deux chiffres, ex. 12345n → "123.45". */
export function centsToAmount(cents: bigint): string {
  return (cents / 100n).toString() + '.' + String(cents % 100n).padStart(2, '0');
}

/** Taux de TVA au format français sans zéros inutiles, ex. "18.0000" → "18", "5.5" → "5,5". */
export function formatTaxRate(value: string): string {
  const [whole = '0', fraction = ''] = value.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed ? `${whole},${trimmed}` : whole;
}

/** Une quantité est valide si c’est un nombre entier strictement positif (15 chiffres au plus). */
export function isPositiveQuantity(value: unknown): boolean {
  return typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value.trim());
}

export interface PricedLineInput {
  quantity: string;
  unitPrice: string;
  discount: string;
  taxRate: string;
}

export interface PricedLine {
  quantity: bigint | null;
  unitPrice: bigint | null;
  taxRate: bigint | null;
  htCents: bigint;
  taxCents: bigint;
}

/**
 * HT = quantité × prix unitaire − remise, arrondi au centime ; TVA = HT × taux, arrondie au centime.
 * Une ligne invalide ou à remise supérieure au montant vaut zéro.
 */
export function priceLine(line: PricedLineInput): PricedLine {
  const quantity = scaled(line.quantity, 3, 15);
  const unitPrice = scaled(line.unitPrice, 2, 16);
  const discount = scaled(line.discount, 2, 16);
  const taxRate = scaled(line.taxRate, 4, 3);
  const rawHt =
    quantity !== null && unitPrice !== null && discount !== null
      ? quantity * unitPrice - discount * 1000n
      : -1n;
  const htCents = rawHt >= 0n ? roundDiv(rawHt, 1000n) : 0n;
  const taxCents = taxRate !== null && rawHt >= 0n ? roundDiv(htCents * taxRate, 1000000n) : 0n;
  return { quantity, unitPrice, taxRate, htCents, taxCents };
}

export interface ProformaPreviewLine {
  name: string;
  quantity: string;
  unitPrice: string | null;
  taxRate: string | null;
  ht: string;
  tax: string;
  total: string;
  priced: boolean;
  discount: string | null;
}

export interface ProformaPreviewTotals {
  lines: ProformaPreviewLine[];
  ht: string;
  tax: string;
  total: string;
  pricingReady: boolean;
}

/** Lignes et totaux HT / TVA / TTC de l'aperçu d'un devis. */
export function buildProformaPreview(
  lines: readonly (PricedLineInput & { productId: string })[],
  productName: (productId: string) => string | undefined,
): ProformaPreviewTotals {
  let totalHt = 0n;
  let totalTax = 0n;
  const previewLines = lines.map((line) => {
    const priced = priceLine(line);
    totalHt += priced.htCents;
    totalTax += priced.taxCents;
    return {
      name: productName(line.productId) || 'Article à sélectionner',
      quantity: line.quantity,
      discount: Number(line.discount) > 0 ? line.discount : null,
      unitPrice: priced.unitPrice !== null ? centsToAmount(priced.unitPrice) : null,
      taxRate: priced.taxRate !== null ? formatTaxRate(line.taxRate) : null,
      ht: centsToAmount(priced.htCents),
      tax: centsToAmount(priced.taxCents),
      total: centsToAmount(priced.htCents + priced.taxCents),
      priced:
        priced.quantity !== null &&
        priced.quantity > 0n &&
        priced.unitPrice !== null &&
        priced.taxRate !== null,
    };
  });
  return {
    lines: previewLines,
    ht: centsToAmount(totalHt),
    tax: centsToAmount(totalTax),
    total: centsToAmount(totalHt + totalTax),
    pricingReady: previewLines.every((line) => line.priced),
  };
}

/** Avertissements à afficher après pré-remplissage d'un devis depuis le catalogue. */
export function catalogueWarnings(options: readonly SaleOption[], requestedCount: number): string[] {
  const warnings: string[] = [];
  if (options.length < requestedCount)
    warnings.push('Certains produits ne sont plus actifs ou ne sont pas disponibles.');
  if (options.some((option) => !option.salePrice))
    warnings.push('Un prix de vente manque pour certains produits.');
  if (options.some((option) => option.taxRate === null || option.taxRate === undefined))
    warnings.push('Définissez un régime fiscal valide sur chaque produit avant de créer le devis.');
  if (options.some((option) => !option.stocks?.length))
    warnings.push('Aucun magasin accessible n’est associé à certains produits.');
  else if (options.some((option) => !option.stocks?.some((stock) => Number(stock.available) > 0)))
    warnings.push('Certains produits n’ont pas de stock disponible dans les magasins accessibles.');
  return warnings;
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Brouillon',
  CONFIRMED: 'Confirmée',
  PARTIALLY_DELIVERED: 'Partiellement livrée',
  DELIVERED: 'Livrée',
  CANCELLED: 'Annulée',
};

export function orderStatusLabel(status: string): string {
  return ORDER_STATUS_LABELS[status] ?? status;
}

/** Nom de fichier PDF sans accents ni caractères spéciaux, ex. "devis-PF-2026-001". */
export function salesDocumentPdfFilename(kind: SalesDocumentKind, reference: string): string {
  const prefix = kind === 'invoice' ? 'facture' : kind === 'proforma' ? 'devis' : 'bon-livraison';
  const filename = `${prefix}-${reference}`
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}-]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return `${filename || prefix}.pdf`;
}
