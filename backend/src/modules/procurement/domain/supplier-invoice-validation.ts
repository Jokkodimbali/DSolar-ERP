import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';

export const MAX_SUPPLIER_INVOICE_BYTES = 8 * 1024 * 1024;

export interface UploadedSupplierInvoice {
  buffer: Buffer;
  originalname: string;
}

export interface ValidatedSupplierInvoiceFile {
  data: Buffer;
  fileName: string;
  sizeBytes: number;
}

/** Le formulaire transmet les noms en UTF-8 mais le serveur les reçoit lus en latin-1. */
function utf8Name(name: string): string {
  if (/[^\u0000-\u00ff]/.test(name)) return name;
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('\ufffd') ? name : decoded;
}

export function validateSupplierInvoiceFile(file?: UploadedSupplierInvoice): ValidatedSupplierInvoiceFile {
  if (!file?.buffer?.length) throw new BadRequestException('Sélectionnez une facture PDF à archiver.');
  if (file.buffer.length > MAX_SUPPLIER_INVOICE_BYTES)
    throw new PayloadTooLargeException('La facture PDF ne doit pas dépasser 8 Mo.');
  if (file.buffer.length < 14)
    throw new BadRequestException('Le fichier sélectionné est trop court pour constituer une facture PDF.');

  const header = file.buffer.subarray(0, 8).toString('ascii');
  const trailer = file.buffer.subarray(Math.max(0, file.buffer.length - 2048)).toString('latin1');
  if (!/^%PDF-[12]\.\d$/.test(header) || !trailer.includes('%%EOF'))
    throw new BadRequestException('Le fichier sélectionné ne contient pas un PDF valide.');

  const basename = utf8Name(file.originalname).replace(/^.*[\\/]/, '');
  const fileName = (
    basename.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').trim() || 'facture-fournisseur.pdf'
  ).slice(0, 255);

  return { data: file.buffer, fileName, sizeBytes: file.buffer.length };
}
