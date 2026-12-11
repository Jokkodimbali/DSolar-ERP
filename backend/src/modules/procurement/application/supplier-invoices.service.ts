import { createHash } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import {
  SUPPLIER_INVOICES,
  SupplierInvoiceCreateInput,
  SupplierInvoiceMetadata,
  SupplierInvoicesPort,
} from './supplier-invoices.port';
import { UploadedSupplierInvoice, validateSupplierInvoiceFile } from '../domain/supplier-invoice-validation';

export interface SupplierInvoiceUpload {
  reference: string;
  issuedAt: string;
  amount?: string;
  amountHt?: string;
  taxAmount?: string;
  taxDeductible?: string;
}

@Injectable()
export class SupplierInvoicesService {
  constructor(@Inject(SUPPLIER_INVOICES) private readonly invoices: SupplierInvoicesPort) {}

  async list(supplierId: string, page: number, limit: number) {
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 50)
      throw new BadRequestException('Pagination des factures fournisseur invalide.');
    const result = await this.invoices.list(supplierId, page, limit);
    return {
      items: result.items,
      summary: result.summary,
      pagination: {
        page,
        limit,
        total: result.total,
        pages: Math.ceil(result.total / limit),
      },
    };
  }

  async upload(
    supplierId: string,
    actorId: string,
    input: SupplierInvoiceUpload,
    file?: UploadedSupplierInvoice,
  ): Promise<SupplierInvoiceMetadata> {
    const reference = typeof input.reference === 'string' ? input.reference.trim() : '';
    if (!reference) throw new BadRequestException('La référence de la facture est obligatoire.');
    if (reference.length > 100)
      throw new BadRequestException('La référence de la facture ne doit pas dépasser 100 caractères.');

    const issuedAt = this.parseIssuedAt(input.issuedAt);
    const amount = this.parseAmount(input.amount);
    const amountHt = this.parseAmount(input.amountHt);
    const taxAmount = this.parseAmount(input.taxAmount, true);
    const taxDeductible = input.taxDeductible === 'true';
    if (!amount || !amountHt || !taxAmount)
      throw new BadRequestException('Renseignez les montants HT, TVA et TTC de la facture fournisseur.');
    const cents = (value: string) => BigInt(value.replace('.', ''));
    if (cents(amount) !== cents(amountHt) + cents(taxAmount))
      throw new BadRequestException('Le montant TTC doit être égal au montant HT plus la TVA.');
    if (taxDeductible && Number(taxAmount) <= 0)
      throw new BadRequestException('Une TVA nulle ne peut pas être déclarée comme déductible.');
    const validatedFile = validateSupplierInvoiceFile(file);
    const sha256 = createHash('sha256').update(validatedFile.data).digest('hex');
    const createInput: SupplierInvoiceCreateInput = {
      reference,
      referenceKey: reference.normalize('NFKC').toUpperCase(),
      issuedAt,
      amount,
      amountHt,
      taxAmount,
      taxDeductible,
      fileName: validatedFile.fileName,
      sizeBytes: validatedFile.sizeBytes,
      sha256,
      data: validatedFile.data,
    };

    return this.invoices.create(supplierId, actorId, createInput);
  }

  async download(supplierId: string, invoiceId: string, actorId: string) {
    return this.accessPdf(supplierId, invoiceId, actorId, 'download');
  }

  async preview(supplierId: string, invoiceId: string, actorId: string) {
    return this.accessPdf(supplierId, invoiceId, actorId, 'preview');
  }

  private async accessPdf(
    supplierId: string,
    invoiceId: string,
    actorId: string,
    action: 'download' | 'preview',
  ) {
    const invoice = await this.invoices.findForAccess(supplierId, invoiceId);
    if (!invoice) throw new NotFoundException('Facture fournisseur introuvable.');

    const data = Buffer.from(invoice.data);
    const sha256 = createHash('sha256').update(data).digest('hex');
    if (data.length !== invoice.sizeBytes || sha256 !== invoice.sha256)
      throw new InternalServerErrorException('L’intégrité de cette archive PDF ne peut pas être vérifiée.');

    if (action === 'preview') await this.invoices.recordPreview(actorId, invoice);
    else await this.invoices.recordDownload(actorId, invoice);
    return { data, fileName: `facture-fournisseur-${invoice.id}.pdf` };
  }

  private parseIssuedAt(value: string): Date {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
      throw new BadRequestException('La date de facture doit être au format AAAA-MM-JJ.');
    const date = new Date(`${value}T00:00:00.000Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value)
      throw new BadRequestException('La date de facture est invalide.');
    return date;
  }

  private parseAmount(value?: string, allowZero = false): string | null {
    if (value === undefined || value.trim() === '') return null;
    const normalized = value.trim().replace(',', '.');
    const match = /^(\d{1,16})(?:\.(\d{1,2}))?$/.exec(normalized);
    if (!match || (!allowZero && !/[1-9]/.test(normalized)))
      throw new BadRequestException('Le montant doit être positif et comporter au plus deux décimales.');
    return `${match[1]}.${(match[2] ?? '').padEnd(2, '0')}`;
  }
}
