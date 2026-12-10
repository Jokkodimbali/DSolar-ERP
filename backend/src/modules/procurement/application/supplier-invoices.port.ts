export const SUPPLIER_INVOICES = Symbol('SUPPLIER_INVOICES');

export interface SupplierInvoiceMetadata {
  id: string;
  supplierId: string;
  reference: string;
  issuedAt: Date;
  amount: string | null;
  amountHt: string | null;
  taxAmount: string | null;
  taxDeductible: boolean;
  currency: 'XOF';
  fileName: string;
  mimeType: 'application/pdf';
  sizeBytes: number;
  sha256: string;
  uploadedByName: string | null;
  uploadedAt: Date;
}

export interface SupplierInvoiceFile extends SupplierInvoiceMetadata {
  data: Uint8Array;
}

export interface SupplierInvoiceCreateInput {
  reference: string;
  referenceKey: string;
  issuedAt: Date;
  amount: string | null;
  amountHt: string | null;
  taxAmount: string | null;
  taxDeductible: boolean;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  data: Uint8Array;
}

export interface SupplierInvoicesPage {
  items: SupplierInvoiceMetadata[];
  total: number;
}

export interface SupplierInvoicesPort {
  list(supplierId: string, page: number, limit: number): Promise<SupplierInvoicesPage>;
  create(
    supplierId: string,
    actorId: string,
    input: SupplierInvoiceCreateInput,
  ): Promise<SupplierInvoiceMetadata>;
  findForAccess(supplierId: string, invoiceId: string): Promise<SupplierInvoiceFile | null>;
  recordDownload(actorId: string, invoice: SupplierInvoiceMetadata): Promise<void>;
  recordPreview(actorId: string, invoice: SupplierInvoiceMetadata): Promise<void>;
}
