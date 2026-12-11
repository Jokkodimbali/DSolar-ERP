import { describe, expect, it } from 'vitest';
import {
  parseSupplierInvoice,
  parseSupplierInvoicePage,
  supplierInvoiceFilename,
  verifySupplierInvoicePdf,
} from './supplier-invoice.contract';

const supplierId = '11111111-1111-4111-8111-111111111111';
const invoiceId = '33333333-3333-4333-8333-333333333333';
const pdf = new Blob(['%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n'], { type: 'application/pdf' });
const sha256 = 'd9'.repeat(32);

function invoice(overrides: Record<string, unknown> = {}) {
  return {
    id: invoiceId,
    supplierId,
    reference: 'FAC-2026-04',
    issuedAt: '2026-04-21T00:00:00.000Z',
    amount: '125000.00',
    amountHt: null,
    taxAmount: null,
    taxDeductible: false,
    currency: 'XOF',
    fileName: 'facture.pdf',
    mimeType: 'application/pdf',
    sizeBytes: pdf.size,
    sha256,
    uploadedByName: 'Administrateur',
    uploadedAt: '2026-04-22T12:00:00.000Z',
    ...overrides,
  };
}

const paymentId = '44444444-4444-4444-8444-444444444444';

function listed(overrides: Record<string, unknown> = {}) {
  return invoice({
    paid: '25000.00',
    credited: '10000.00',
    remaining: '90000.00',
    payments: [
      {
        id: paymentId,
        amount: '25000.00',
        method: 'BANK_TRANSFER',
        reference: 'VIR-1',
        paidAt: '2026-04-23T10:00:00.000Z',
        reversedAt: null,
        reversalReason: null,
      },
    ],
    ...overrides,
  });
}

const summary = { invoiced: '125000.00', paid: '25000.00', credits: '10000.00', balance: '90000.00' };
const onePage = (item: unknown, totals: unknown = summary) => ({
  items: [item],
  pagination: { page: 1, limit: 10, total: 1, pages: 1 },
  summary: totals,
});

describe('supplier invoice contract', () => {
  it('parses historical invoice metadata and its page without changing the source values', () => {
    const result = parseSupplierInvoicePage(onePage(listed()), supplierId);
    expect(result.items[0]?.reference).toBe('FAC-2026-04');
    expect(result.items[0]?.amount).toBe('125000.00');
    expect(result.items[0]?.sizeBytes).toBe(pdf.size);
  });

  it('keeps what was paid, credited and still due', () => {
    const result = parseSupplierInvoicePage(onePage(listed()), supplierId);
    expect(result.items[0]?.remaining).toBe('90000.00');
    expect(result.items[0]?.payments[0]?.reference).toBe('VIR-1');
    expect(result.summary.balance).toBe('90000.00');
  });

  it('rejects settlement amounts that do not add up', () => {
    expect(() => parseSupplierInvoicePage(onePage(listed({ remaining: '90000.01' })), supplierId)).toThrow();
    expect(() => parseSupplierInvoicePage(onePage(listed({ paid: '24000.00' })), supplierId)).toThrow();
    expect(() =>
      parseSupplierInvoicePage(onePage(listed(), { ...summary, balance: '1.00' }), supplierId),
    ).toThrow();
  });

  it('rejects an invoice associated with a different supplier', () => {
    expect(() =>
      parseSupplierInvoice(invoice({ supplierId: '22222222-2222-4222-8222-222222222222' }), supplierId),
    ).toThrow('Archive des factures fournisseur invalide.');
  });

  it('uses a safe generated PDF filename for downloads', () => {
    expect(
      supplierInvoiceFilename(parseSupplierInvoice(invoice({ reference: '../../private' }), supplierId)),
    ).toBe(`facture-fournisseur-${invoiceId}.pdf`);
  });

  it('checks the PDF bytes and checksum before accepting a download', async () => {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', await pdf.arrayBuffer());
    const expected = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(
      '',
    );
    const archived = parseSupplierInvoice(invoice({ sha256: expected }), supplierId);
    await expect(verifySupplierInvoicePdf(pdf, archived)).resolves.toBe(pdf);
    await expect(
      verifySupplierInvoicePdf(new Blob(['corrupted'], { type: 'application/pdf' }), archived),
    ).rejects.toThrow('Le fichier téléchargé ne correspond pas à l’archive enregistrée.');
  });
});
