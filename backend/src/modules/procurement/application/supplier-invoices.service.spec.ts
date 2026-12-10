import { InternalServerErrorException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { SupplierInvoicesPort } from './supplier-invoices.port';
import { SupplierInvoicesService } from './supplier-invoices.service';

const supplierId = '11111111-1111-4111-8111-111111111111';
const actorId = '22222222-2222-4222-8222-222222222222';
const invoiceId = '33333333-3333-4333-8333-333333333333';
const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'ascii');

function metadata(overrides: Record<string, unknown> = {}) {
  return {
    id: invoiceId,
    supplierId,
    reference: 'FAC-2026-04',
    issuedAt: new Date('2026-04-21T00:00:00.000Z'),
    amount: '125000.00',
    amountHt: '100000.00',
    taxAmount: '25000.00',
    taxDeductible: true,
    currency: 'XOF' as const,
    fileName: 'facture.pdf',
    mimeType: 'application/pdf' as const,
    sizeBytes: pdf.length,
    sha256: createHash('sha256').update(pdf).digest('hex'),
    uploadedByName: 'Administrateur',
    uploadedAt: new Date('2026-04-22T12:00:00.000Z'),
    ...overrides,
  };
}

describe('SupplierInvoicesService', () => {
  it('validates and archives the exact PDF with a content checksum', async () => {
    const create = jest.fn().mockResolvedValue(metadata());
    const service = new SupplierInvoicesService({ create } as unknown as SupplierInvoicesPort);
    await service.upload(
      supplierId,
      actorId,
      {
        reference: ' FAC-2026-04 ',
        issuedAt: '2026-04-21',
        amount: '125000,0',
        amountHt: '100000',
        taxAmount: '25000',
        taxDeductible: 'true',
      },
      { originalname: 'facture.pdf', buffer: pdf },
    );

    expect(create).toHaveBeenCalledWith(
      supplierId,
      actorId,
      expect.objectContaining({
        reference: 'FAC-2026-04',
        referenceKey: 'FAC-2026-04',
        issuedAt: new Date('2026-04-21T00:00:00.000Z'),
        amount: '125000.00',
        amountHt: '100000.00',
        taxAmount: '25000.00',
        taxDeductible: true,
        sizeBytes: pdf.length,
        sha256: createHash('sha256').update(pdf).digest('hex'),
        data: pdf,
      }),
    );
  });

  it('does not record a download when stored bytes fail the integrity check', async () => {
    const invoice = { ...metadata(), data: Buffer.from('%PDF-1.7\n%%EOF\n') };
    const findForAccess = jest.fn().mockResolvedValue(invoice);
    const recordDownload = jest.fn();
    const service = new SupplierInvoicesService({
      findForAccess,
      recordDownload,
    } as unknown as SupplierInvoicesPort);

    await expect(service.download(supplierId, invoiceId, actorId)).rejects.toThrow(
      InternalServerErrorException,
    );
    expect(recordDownload).not.toHaveBeenCalled();
  });

  it('verifies the file before recording and returning a download', async () => {
    const invoice = { ...metadata(), data: pdf };
    const findForAccess = jest.fn().mockResolvedValue(invoice);
    const recordDownload = jest.fn().mockResolvedValue(undefined);
    const service = new SupplierInvoicesService({
      findForAccess,
      recordDownload,
    } as unknown as SupplierInvoicesPort);

    await expect(service.download(supplierId, invoiceId, actorId)).resolves.toEqual({
      data: pdf,
      fileName: `facture-fournisseur-${invoiceId}.pdf`,
    });
    expect(recordDownload).toHaveBeenCalledWith(actorId, invoice);
  });

  it('verifies a preview before recording a consultation', async () => {
    const invoice = { ...metadata(), data: pdf };
    const findForAccess = jest.fn().mockResolvedValue(invoice);
    const recordPreview = jest.fn().mockResolvedValue(undefined);
    const service = new SupplierInvoicesService({
      findForAccess,
      recordPreview,
    } as unknown as SupplierInvoicesPort);

    await expect(service.preview(supplierId, invoiceId, actorId)).resolves.toEqual({
      data: pdf,
      fileName: `facture-fournisseur-${invoiceId}.pdf`,
    });
    expect(recordPreview).toHaveBeenCalledWith(actorId, invoice);
  });
});
