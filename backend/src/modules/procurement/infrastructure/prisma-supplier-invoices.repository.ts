import { retryWriteConflict } from '../../../infrastructure/prisma/retry-write-conflict';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { companyToday } from '../../accounting/infrastructure/ledger-context';
import { loadSupplierSettlement } from './supplier-settlement-query';
import {
  SupplierInvoiceCreateInput,
  SupplierInvoiceFile,
  SupplierInvoiceMetadata,
  SupplierInvoicesPage,
  SupplierInvoicesPort,
} from '../application/supplier-invoices.port';

const invoiceMetadata = {
  id: true,
  supplierId: true,
  reference: true,
  issuedAt: true,
  amount: true,
  amountHt: true,
  taxAmount: true,
  taxDeductible: true,
  currency: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  sha256: true,
  uploadedByName: true,
  uploadedAt: true,
} satisfies Prisma.SupplierInvoiceSelect;

type SupplierInvoiceRow = Prisma.SupplierInvoiceGetPayload<{ select: typeof invoiceMetadata }>;

@Injectable()
export class PrismaSupplierInvoicesRepository implements SupplierInvoicesPort {
  constructor(private readonly prisma: PrismaService) {}

  async list(supplierId: string, page: number, limit: number): Promise<SupplierInvoicesPage> {
    const supplier = await this.prisma.supplier.findUnique({
      where: { id: supplierId },
      select: { id: true },
    });
    if (!supplier) throw new NotFoundException('Fournisseur introuvable.');

    const where = { supplierId };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.supplierInvoice.findMany({
        where,
        select: invoiceMetadata,
        orderBy: [{ issuedAt: 'desc' }, { uploadedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.supplierInvoice.count({ where }),
    ]);
    const { rows: invoices, settlement } = await loadSupplierSettlement(this.prisma, supplierId);
    const payments = new Map(invoices.map((invoice) => [invoice.id, invoice.payments]));
    const items = rows.map((row) => {
      const state = settlement.invoices.get(row.id);
      return {
        ...this.metadata(row),
        paid: state?.paid.toFixed(2) ?? '0.00',
        credited: state?.credited.toFixed(2) ?? '0.00',
        remaining: state?.remaining.toFixed(2) ?? '0.00',
        payments: (payments.get(row.id) ?? []).map((payment) => ({
          id: payment.id,
          amount: payment.amount.toFixed(2),
          method: payment.method,
          reference: payment.reference,
          paidAt: payment.paidAt,
          reversedAt: payment.reversedAt,
          reversalReason: payment.reversalReason,
        })),
      };
    });
    return {
      items,
      total,
      summary: {
        invoiced: settlement.invoiced.toFixed(2),
        paid: settlement.paid.toFixed(2),
        credits: settlement.credits.toFixed(2),
        balance: settlement.balance.toFixed(2),
      },
    };
  }

  async create(
    supplierId: string,
    actorId: string,
    input: SupplierInvoiceCreateInput,
  ): Promise<SupplierInvoiceMetadata> {
    try {
      return await retryWriteConflict(() =>
        this.prisma.$transaction(
          async (tx) => {
            const supplier = await tx.supplier.findUnique({
              where: { id: supplierId },
              select: { id: true, taxId: true },
            });
            if (!supplier) throw new NotFoundException('Fournisseur introuvable.');
            if (!supplier.taxId?.trim())
              throw new ConflictException('Renseignez le NINEA du fournisseur avant de déposer une facture.');
            const uploader = await tx.user.findUnique({ where: { id: actorId }, select: { fullName: true } });
            if (!uploader) throw new ForbiddenException('Session utilisateur invalide.');
            await this.assertRecordable(tx, supplierId, input);

            const row = await tx.supplierInvoice.create({
              data: {
                supplierId,
                uploadedBy: actorId,
                reference: input.reference,
                referenceKey: input.referenceKey,
                issuedAt: input.issuedAt,
                amount: input.amount,
                amountHt: input.amountHt,
                taxAmount: input.taxAmount,
                taxDeductible: input.taxDeductible,
                currency: 'XOF',
                fileName: input.fileName,
                mimeType: 'application/pdf',
                sizeBytes: input.sizeBytes,
                sha256: input.sha256,
                data: new Uint8Array(input.data),
                uploadedByName: uploader.fullName,
              },
              select: invoiceMetadata,
            });
            await tx.auditLog.create({
              data: {
                actorId,
                action: 'SUPPLIER_INVOICE_ARCHIVED',
                entityType: 'SupplierInvoice',
                entityId: row.id,
                payload: {
                  supplierId,
                  reference: row.reference,
                  issuedAt: row.issuedAt.toISOString(),
                  amount: row.amount?.toFixed(2) ?? null,
                  amountHt: row.amountHt?.toFixed(2) ?? null,
                  taxAmount: row.taxAmount?.toFixed(2) ?? null,
                  taxDeductible: row.taxDeductible,
                  currency: row.currency,
                  sizeBytes: row.sizeBytes,
                  sha256: row.sha256,
                },
              },
            });
            return this.metadata(row);
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        ),
      );
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034')
        throw new ConflictException('Opération concurrente, veuillez réessayer.');
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException(
          'Ce PDF est déjà archivé pour ce fournisseur. L’archive existante reste disponible au téléchargement.',
        );
      throw error;
    }
  }

  /** Une facture doit pouvoir entrer une seule fois, et dans un exercice ouvert. */
  private async assertRecordable(
    tx: Prisma.TransactionClient,
    supplierId: string,
    input: SupplierInvoiceCreateInput,
  ) {
    if (input.issuedAt > (await companyToday(tx)))
      throw new ConflictException('La date de facture ne peut pas être future.');
    const closed = await tx.ledgerPeriod.findFirst({
      where: {
        startsAt: { lte: input.issuedAt },
        endsAt: { gte: input.issuedAt },
        closedAt: { not: null },
      },
      select: { name: true },
    });
    if (closed)
      throw new ConflictException(`La date de facture tombe dans un exercice clôturé (${closed.name}).`);
    const sameReference = await tx.supplierInvoice.findFirst({
      where: { supplierId, referenceKey: input.referenceKey },
      select: { id: true },
    });
    if (sameReference)
      throw new ConflictException('Ce fournisseur a déjà une facture enregistrée avec cette référence.');
  }

  async findForAccess(supplierId: string, invoiceId: string): Promise<SupplierInvoiceFile | null> {
    const row = await this.prisma.supplierInvoice.findFirst({
      where: { id: invoiceId, supplierId },
      select: { ...invoiceMetadata, data: true },
    });
    if (!row) return null;
    return { ...this.metadata(row), data: row.data };
  }

  async recordDownload(actorId: string, invoice: SupplierInvoiceMetadata): Promise<void> {
    await this.recordAccess(actorId, invoice, 'SUPPLIER_INVOICE_DOWNLOADED');
  }

  async recordPreview(actorId: string, invoice: SupplierInvoiceMetadata): Promise<void> {
    await this.recordAccess(actorId, invoice, 'SUPPLIER_INVOICE_PREVIEWED');
  }

  private async recordAccess(
    actorId: string,
    invoice: SupplierInvoiceMetadata,
    action: 'SUPPLIER_INVOICE_DOWNLOADED' | 'SUPPLIER_INVOICE_PREVIEWED',
  ): Promise<void> {
    // En transaction pour que la position de l’utilisateur soit enregistrée avec l’accès.
    await this.prisma.$transaction((tx) =>
      tx.auditLog.create({
        data: {
          actorId,
          action,
          entityType: 'SupplierInvoice',
          entityId: invoice.id,
          payload: {
            supplierId: invoice.supplierId,
            reference: invoice.reference,
            sha256: invoice.sha256,
            sizeBytes: invoice.sizeBytes,
          },
        },
      }),
    );
  }

  private metadata(row: SupplierInvoiceRow): SupplierInvoiceMetadata {
    return {
      id: row.id,
      supplierId: row.supplierId,
      reference: row.reference,
      issuedAt: row.issuedAt,
      amount: row.amount?.toFixed(2) ?? null,
      amountHt: row.amountHt?.toFixed(2) ?? null,
      taxAmount: row.taxAmount?.toFixed(2) ?? null,
      taxDeductible: row.taxDeductible,
      currency: 'XOF',
      fileName: row.fileName,
      mimeType: 'application/pdf',
      sizeBytes: row.sizeBytes,
      sha256: row.sha256,
      uploadedByName: row.uploadedByName,
      uploadedAt: row.uploadedAt,
    };
  }
}
