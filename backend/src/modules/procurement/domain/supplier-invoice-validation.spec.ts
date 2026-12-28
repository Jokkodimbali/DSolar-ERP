import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { MAX_SUPPLIER_INVOICE_BYTES, validateSupplierInvoiceFile } from './supplier-invoice-validation';

function pdf(): Buffer {
  return Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'ascii');
}

describe('validateSupplierInvoiceFile', () => {
  it('keeps the original PDF and strips path components from its displayed name', () => {
    const result = validateSupplierInvoiceFile({
      originalname: 'C:\\documents\\facture-été.pdf',
      buffer: pdf(),
    });
    expect(result.fileName).toBe('facture-été.pdf');
    expect(result.data.toString('ascii')).toContain('%%EOF');
    expect(result.sizeBytes).toBe(result.data.length);
  });

  it('rétablit les accents d’un nom de fichier transmis en UTF-8', () => {
    const received = Buffer.from('facture été n°3.pdf', 'utf8').toString('latin1');
    expect(validateSupplierInvoiceFile({ originalname: received, buffer: pdf() }).fileName).toBe(
      'facture été n°3.pdf',
    );
  });

  it('rejects non-PDF content even when the file name says PDF', () => {
    expect(() =>
      validateSupplierInvoiceFile({ originalname: 'facture.pdf', buffer: Buffer.from('not a PDF') }),
    ).toThrow(BadRequestException);
  });

  it('rejects a PDF without an end marker', () => {
    expect(() =>
      validateSupplierInvoiceFile({
        originalname: 'facture.pdf',
        buffer: Buffer.from('%PDF-1.7\nno trailer here........', 'ascii'),
      }),
    ).toThrow('ne contient pas un PDF valide');
  });

  it('rejects documents above the upload limit', () => {
    expect(() =>
      validateSupplierInvoiceFile({
        originalname: 'facture.pdf',
        buffer: Buffer.alloc(MAX_SUPPLIER_INVOICE_BYTES + 1),
      }),
    ).toThrow(PayloadTooLargeException);
  });
});
