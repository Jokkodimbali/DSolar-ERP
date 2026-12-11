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

export interface SupplierInvoicePayment {
  id: string;
  amount: string;
  method: string;
  reference: string | null;
  paidAt: Date;
  reversedAt: Date | null;
  reversalReason: string | null;
}

export interface SupplierInvoiceListItem extends SupplierInvoiceMetadata {
  paid: string;
  credited: string;
  remaining: string;
  payments: SupplierInvoicePayment[];
}

export interface SupplierBalance {
  invoiced: string;
  paid: string;
  credits: string;
  balance: string;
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
  items: SupplierInvoiceListItem[];
  total: number;
  summary: SupplierBalance;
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
