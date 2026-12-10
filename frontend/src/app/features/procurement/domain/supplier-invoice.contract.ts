import { isRecord } from '../../../core/api/api-contract';
import { supplierId } from './supplier.contract';

export interface SupplierInvoice {
  readonly id: string;
  readonly supplierId: string;
  readonly reference: string;
  readonly issuedAt: string;
  readonly amount: string | null;
  readonly amountHt: string | null;
  readonly taxAmount: string | null;
  readonly taxDeductible: boolean;
  readonly currency: 'XOF';
  readonly fileName: string;
  readonly mimeType: 'application/pdf';
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly uploadedByName: string | null;
  readonly uploadedAt: string;
}

export interface SupplierInvoicePage {
  items: SupplierInvoice[];
  page: number;
  limit: number;
  total: number;
  pages: number;
}

function invalid(): never {
  throw new Error('Archive des factures fournisseur invalide.');
}

export function supplierInvoiceId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value))
    return invalid();
  return value;
}

function documentDate(value: unknown): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return invalid();
  return value;
}

export function parseSupplierInvoice(value: unknown, expectedSupplierId: string): SupplierInvoice {
  if (
    !isRecord(value) ||
    supplierId(value['supplierId']) !== expectedSupplierId ||
    typeof value['reference'] !== 'string' ||
    !value['reference'].trim() ||
    typeof value['fileName'] !== 'string' ||
    !value['fileName'].trim() ||
    value['currency'] !== 'XOF' ||
    value['mimeType'] !== 'application/pdf' ||
    typeof value['sizeBytes'] !== 'number' ||
    !Number.isSafeInteger(value['sizeBytes']) ||
    value['sizeBytes'] < 14 ||
    value['sizeBytes'] > 8 * 1024 * 1024 ||
    typeof value['sha256'] !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value['sha256']) ||
    (value['amount'] !== null &&
      (typeof value['amount'] !== 'string' || !/^\d{1,16}\.\d{2}$/.test(value['amount']))) ||
    (value['amountHt'] !== null &&
      (typeof value['amountHt'] !== 'string' || !/^\d{1,16}\.\d{2}$/.test(value['amountHt']))) ||
    (value['taxAmount'] !== null &&
      (typeof value['taxAmount'] !== 'string' || !/^\d{1,16}\.\d{2}$/.test(value['taxAmount']))) ||
    typeof value['taxDeductible'] !== 'boolean' ||
    (value['uploadedByName'] !== null && typeof value['uploadedByName'] !== 'string')
  )
    return invalid();

  return {
    id: supplierInvoiceId(value['id']),
    supplierId: expectedSupplierId,
    reference: value['reference'],
    issuedAt: documentDate(value['issuedAt']),
    amount: value['amount'],
    amountHt: value['amountHt'],
    taxAmount: value['taxAmount'],
    taxDeductible: value['taxDeductible'],
    currency: 'XOF',
    fileName: value['fileName'],
    mimeType: 'application/pdf',
    sizeBytes: value['sizeBytes'],
    sha256: value['sha256'],
    uploadedByName: value['uploadedByName'],
    uploadedAt: documentDate(value['uploadedAt']),
  };
}

export function parseSupplierInvoicePage(value: unknown, expectedSupplierId: string): SupplierInvoicePage {
  if (!isRecord(value) || !isRecord(value['pagination']) || !Array.isArray(value['items'])) return invalid();
  const { page, limit, total, pages } = value['pagination'];
  if (
    typeof page !== 'number' ||
    typeof limit !== 'number' ||
    typeof total !== 'number' ||
    typeof pages !== 'number' ||
    ![page, limit, total, pages].every(Number.isSafeInteger) ||
    page < 1 ||
    limit < 1 ||
    limit > 50 ||
    total < 0 ||
    pages !== Math.ceil(total / limit) ||
    value['items'].length !== Math.min(limit, Math.max(0, total - (page - 1) * limit))
  )
    return invalid();

  const items = value['items'].map((item) => parseSupplierInvoice(item, expectedSupplierId));
  if (new Set(items.map((item) => item.id)).size !== items.length) return invalid();
  return { items, page, limit, total, pages };
}

export async function verifySupplierInvoicePdf(blob: Blob, invoice: SupplierInvoice): Promise<Blob> {
  if (blob.type.split(';')[0]?.trim().toLowerCase() !== 'application/pdf' || blob.size !== invoice.sizeBytes)
    throw new Error('Le fichier téléchargé ne correspond pas à l’archive enregistrée.');
  const signature = await blob.slice(0, 8).text();
  const trailer = await blob.slice(Math.max(0, blob.size - 2048)).text();
  if (!/^%PDF-[12]\.\d$/.test(signature) || !trailer.includes('%%EOF'))
    throw new Error('Le fichier téléchargé ne contient pas un PDF valide.');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  if (sha256 !== invoice.sha256)
    throw new Error('L’empreinte du PDF téléchargé ne correspond pas à l’archive.');
  return blob;
}

export function supplierInvoiceFilename(invoice: SupplierInvoice): string {
  return `facture-fournisseur-${invoice.id}.pdf`;
}
