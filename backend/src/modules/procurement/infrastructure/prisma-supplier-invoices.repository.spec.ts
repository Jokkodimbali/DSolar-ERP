import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { SupplierInvoiceCreateInput } from '../application/supplier-invoices.port';
import { PrismaSupplierInvoicesRepository } from './prisma-supplier-invoices.repository';

const supplierId = '11111111-1111-4111-8111-111111111111';
const actorId = '22222222-2222-4222-8222-222222222222';
const invoiceId = '33333333-3333-4333-8333-333333333333';

function row() {
  return {
    id: invoiceId,
    supplierId,
    reference: 'FAC-2026-04',
    issuedAt: new Date('2026-04-21T00:00:00.000Z'),
    amount: null,
    amountHt: null,
    taxAmount: null,
    taxDeductible: false,
    currency: 'XOF',
    fileName: 'facture.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 32,
    sha256: 'a'.repeat(64),
    uploadedByName: 'Administrateur',
    uploadedAt: new Date('2026-04-22T12:00:00.000Z'),
  };
}

describe('PrismaSupplierInvoicesRepository', () => {
  it('stores the original PDF and its audit event in one transaction', async () => {
    const stored = row();
    const tx = {
      supplier: { findUnique: jest.fn().mockResolvedValue({ id: supplierId, taxId: 'NINEA-001' }) },
      user: { findUnique: jest.fn().mockResolvedValue({ fullName: 'Administrateur' }) },
      supplierInvoice: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue(stored),
      },
      ledgerPeriod: { findFirst: jest.fn().mockResolvedValue(null) },
      companySettings: { findFirst: jest.fn().mockResolvedValue(null) },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: jest.fn((work: (client: typeof tx) => unknown) => work(tx)) };
    const repository = new PrismaSupplierInvoicesRepository(prisma as unknown as PrismaService);
    const input: SupplierInvoiceCreateInput = {
      reference: 'FAC-2026-04',
      referenceKey: 'FAC-2026-04',
      issuedAt: stored.issuedAt,
      amount: null,
      amountHt: null,
      taxAmount: null,
      taxDeductible: false,
      fileName: 'facture.pdf',
      sizeBytes: 32,
      sha256: 'a'.repeat(64),
      data: new Uint8Array([37, 80, 68, 70]),
    };

    await repository.create(supplierId, actorId, input);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.supplierInvoice.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          supplierId,
          uploadedBy: actorId,
          reference: input.reference,
          sha256: input.sha256,
          data: new Uint8Array(input.data),
        }),
      }),
    );
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorId,
          action: 'SUPPLIER_INVOICE_ARCHIVED',
          entityType: 'SupplierInvoice',
          entityId: invoiceId,
        }),
      }),
    );
  });

  it('audits downloads with the supplier, reference and checksum', async () => {
    const auditLog = { create: jest.fn().mockResolvedValue({}) };
    const repository = new PrismaSupplierInvoicesRepository({
      $transaction: (work: (tx: unknown) => unknown) => work({ auditLog }),
    } as unknown as PrismaService);
    const invoice = {
      id: invoiceId,
      supplierId,
      reference: 'FAC-2026-04',
      sha256: 'b'.repeat(64),
      sizeBytes: 88,
    } as Parameters<typeof repository.recordDownload>[1];

    await repository.recordDownload(actorId, invoice);

    expect(auditLog.create).toHaveBeenCalledWith({
      data: {
        actorId,
        action: 'SUPPLIER_INVOICE_DOWNLOADED',
        entityType: 'SupplierInvoice',
        entityId: invoiceId,
        payload: { supplierId, reference: invoice.reference, sha256: invoice.sha256, sizeBytes: 88 },
      },
    });
  });

  it('audits invoice consultations with the supplier, reference and checksum', async () => {
    const auditLog = { create: jest.fn().mockResolvedValue({}) };
    const repository = new PrismaSupplierInvoicesRepository({
      $transaction: (work: (tx: unknown) => unknown) => work({ auditLog }),
    } as unknown as PrismaService);
    const invoice = {
      id: invoiceId,
      supplierId,
      reference: 'FAC-2026-04',
      sha256: 'c'.repeat(64),
      sizeBytes: 96,
    } as Parameters<typeof repository.recordPreview>[1];

    await repository.recordPreview(actorId, invoice);

    expect(auditLog.create).toHaveBeenCalledWith({
      data: {
        actorId,
        action: 'SUPPLIER_INVOICE_PREVIEWED',
        entityType: 'SupplierInvoice',
        entityId: invoiceId,
        payload: { supplierId, reference: invoice.reference, sha256: invoice.sha256, sizeBytes: 96 },
      },
    });
  });

  it('keeps an existing archive untouched when the exact PDF is uploaded again', async () => {
    const duplicate = new Prisma.PrismaClientKnownRequestError('Unique archive', {
      code: 'P2002',
      clientVersion: '6.19.3',
    });
    const tx = {
      supplier: { findUnique: jest.fn().mockResolvedValue({ id: supplierId, taxId: 'NINEA-001' }) },
      user: { findUnique: jest.fn().mockResolvedValue({ fullName: 'Administrateur' }) },
      supplierInvoice: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockRejectedValue(duplicate),
      },
      ledgerPeriod: { findFirst: jest.fn().mockResolvedValue(null) },
      companySettings: { findFirst: jest.fn().mockResolvedValue(null) },
      auditLog: { create: jest.fn() },
    };
    const repository = new PrismaSupplierInvoicesRepository({
      $transaction: jest.fn((work: (client: typeof tx) => unknown) => work(tx)),
    } as unknown as PrismaService);

    await expect(
      repository.create(supplierId, actorId, {
        reference: 'FAC-2026-04',
        referenceKey: 'FAC-2026-04',
        issuedAt: new Date('2026-04-21T00:00:00.000Z'),
        amount: null,
        amountHt: null,
        taxAmount: null,
        taxDeductible: false,
        fileName: 'facture.pdf',
        sizeBytes: 32,
        sha256: 'a'.repeat(64),
        data: new Uint8Array([37, 80, 68, 70]),
      }),
    ).rejects.toThrow(ConflictException);
    expect(tx.supplierInvoice.create).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it.each([
    ['le même numéro de facture', { id: invoiceId }, null, '2026-04-21', 'référence'],
    ['une date dans un mois clôturé', null, { name: 'Exercice 2026' }, '2026-04-21', 'clôturé'],
    ['une date future', null, null, '2999-01-01', 'future'],
  ])('refuses %s', async (_case, sameReference, closedPeriod, day, message) => {
    const tx = {
      supplier: { findUnique: jest.fn().mockResolvedValue({ id: supplierId, taxId: 'NINEA-001' }) },
      user: { findUnique: jest.fn().mockResolvedValue({ fullName: 'Administrateur' }) },
      supplierInvoice: { findFirst: jest.fn().mockResolvedValue(sameReference), create: jest.fn() },
      ledgerPeriod: { findFirst: jest.fn().mockResolvedValue(closedPeriod) },
      companySettings: { findFirst: jest.fn().mockResolvedValue(null) },
      auditLog: { create: jest.fn() },
    };
    const repository = new PrismaSupplierInvoicesRepository({
      $transaction: jest.fn((work: (client: typeof tx) => unknown) => work(tx)),
    } as unknown as PrismaService);

    await expect(
      repository.create(supplierId, actorId, {
        reference: 'FAC-2026-04',
        referenceKey: 'FAC-2026-04',
        issuedAt: new Date(`${day}T00:00:00.000Z`),
        amount: '118.00',
        amountHt: '100.00',
        taxAmount: '18.00',
        taxDeductible: true,
        fileName: 'facture.pdf',
        sizeBytes: 32,
        sha256: 'a'.repeat(64),
        data: new Uint8Array([37, 80, 68, 70]),
      }),
    ).rejects.toThrow(message);
    expect(tx.supplierInvoice.create).not.toHaveBeenCalled();
  });

  it('shows what is paid and what remains on each listed invoice', async () => {
    const money = (value: number) => new Prisma.Decimal(value);
    const listed = { ...row(), amount: money(11800), amountHt: money(10000), taxAmount: money(1800) };
    const payment = {
      id: 'paiement',
      amount: money(5000),
      method: 'BANK_TRANSFER',
      reference: 'VIR-1',
      paidAt: new Date('2026-04-23T09:00:00.000Z'),
      reversedAt: null,
      reversalReason: null,
    };
    const client = {
      supplier: { findUnique: jest.fn().mockResolvedValue({ id: supplierId }) },
      supplierInvoice: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([listed])
          .mockResolvedValueOnce([{ ...listed, payments: [payment] }]),
        count: jest.fn().mockResolvedValue(1),
      },
      supplierReturnCredit: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: money(1000), taxAmount: money(180) } }),
      },
    };
    const repository = new PrismaSupplierInvoicesRepository({
      ...client,
      $transaction: (work: unknown) =>
        typeof work === 'function' ? work(client) : Promise.all(work as unknown[]),
    } as unknown as PrismaService);

    const page = await repository.list(supplierId, 1, 10);

    expect(page.items[0]).toMatchObject({
      paid: '5000.00',
      credited: '1180.00',
      remaining: '5620.00',
      payments: [{ id: 'paiement', amount: '5000.00', reference: 'VIR-1' }],
    });
    expect(page.summary).toEqual({
      invoiced: '11800.00',
      paid: '5000.00',
      credits: '1180.00',
      balance: '5620.00',
    });
  });
});
