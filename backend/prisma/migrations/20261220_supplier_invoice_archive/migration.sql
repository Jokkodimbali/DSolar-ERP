-- Archive original supplier-issued invoices as immutable source documents.
CREATE TABLE "SupplierInvoice" (
  "id" UUID NOT NULL,
  "supplierId" UUID NOT NULL,
  "reference" VARCHAR(100) NOT NULL,
  "referenceKey" VARCHAR(300) NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL,
  "amount" DECIMAL(18,2),
  "currency" VARCHAR(3) NOT NULL DEFAULT 'XOF',
  "fileName" VARCHAR(255) NOT NULL,
  "mimeType" VARCHAR(50) NOT NULL DEFAULT 'application/pdf',
  "sizeBytes" INTEGER NOT NULL,
  "sha256" CHAR(64) NOT NULL,
  "data" BYTEA NOT NULL,
  "uploadedBy" UUID NOT NULL,
  "uploadedByName" VARCHAR(180) NOT NULL,
  "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupplierInvoice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SupplierInvoice_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SupplierInvoice_uploadedBy_fkey" FOREIGN KEY ("uploadedBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SupplierInvoice_currency_check" CHECK ("currency" = 'XOF'),
  CONSTRAINT "SupplierInvoice_mimeType_check" CHECK ("mimeType" = 'application/pdf'),
  CONSTRAINT "SupplierInvoice_amount_check" CHECK ("amount" IS NULL OR "amount" > 0),
  CONSTRAINT "SupplierInvoice_pdf_size_check" CHECK ("sizeBytes" BETWEEN 14 AND 8388608 AND octet_length("data") = "sizeBytes"),
  CONSTRAINT "SupplierInvoice_pdf_signature_check" CHECK (substring("data" FROM 1 FOR 5) = convert_to('%PDF-', 'UTF8')),
  CONSTRAINT "SupplierInvoice_pdf_trailer_check" CHECK (position(convert_to('%%EOF', 'UTF8') IN substring("data" FROM GREATEST(octet_length("data") - 2047, 1))) > 0),
  CONSTRAINT "SupplierInvoice_sha256_check" CHECK ("sha256" ~ '^[a-f0-9]{64}$')
);

CREATE UNIQUE INDEX "SupplierInvoice_supplierId_sha256_key"
  ON "SupplierInvoice"("supplierId", "sha256");
CREATE INDEX "SupplierInvoice_supplierId_referenceKey_issuedAt_idx"
  ON "SupplierInvoice"("supplierId", "referenceKey", "issuedAt");
CREATE INDEX "SupplierInvoice_supplierId_issuedAt_uploadedAt_idx"
  ON "SupplierInvoice"("supplierId", "issuedAt", "uploadedAt");

CREATE FUNCTION supplier_invoice_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Supplier invoice archives are append-only' USING ERRCODE = '23514';
END $$;
CREATE TRIGGER supplier_invoice_no_mutation BEFORE UPDATE OR DELETE ON "SupplierInvoice"
FOR EACH ROW EXECUTE FUNCTION supplier_invoice_append_only();
CREATE TRIGGER supplier_invoice_no_truncate BEFORE TRUNCATE ON "SupplierInvoice"
FOR EACH STATEMENT EXECUTE FUNCTION supplier_invoice_append_only();
