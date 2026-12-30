CREATE TABLE "ExpenseProof" (
  "id" UUID NOT NULL,
  "expenseId" UUID NOT NULL,
  "fileName" VARCHAR(255) NOT NULL,
  "mimeType" VARCHAR(50) NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "sha256" CHAR(64) NOT NULL,
  "data" BYTEA NOT NULL,
  "uploadedBy" UUID NOT NULL,
  "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExpenseProof_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ExpenseProof_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ExpenseProof_uploadedBy_fkey" FOREIGN KEY ("uploadedBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ExpenseProof_mimeType_check" CHECK ("mimeType" IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT "ExpenseProof_file_size_check" CHECK ("sizeBytes" BETWEEN 12 AND 8388608 AND octet_length("data") = "sizeBytes"),
  CONSTRAINT "ExpenseProof_file_signature_check" CHECK (
    ("mimeType" = 'application/pdf'
      AND substring("data" FROM 1 FOR 5) = convert_to('%PDF-', 'UTF8')
      AND position(convert_to('%%EOF', 'UTF8') IN substring("data" FROM GREATEST(octet_length("data") - 2047, 1))) > 0)
    OR ("mimeType" = 'image/jpeg'
      AND substring("data" FROM 1 FOR 3) = decode('ffd8ff', 'hex')
      AND substring("data" FROM GREATEST(octet_length("data") - 1, 1) FOR 2) = decode('ffd9', 'hex'))
    OR ("mimeType" = 'image/png'
      AND substring("data" FROM 1 FOR 8) = decode('89504e470d0a1a0a', 'hex')
      AND substring("data" FROM GREATEST(octet_length("data") - 7, 1) FOR 4) = convert_to('IEND', 'UTF8'))
    OR ("mimeType" = 'image/webp'
      AND substring("data" FROM 1 FOR 4) = convert_to('RIFF', 'UTF8')
      AND substring("data" FROM 9 FOR 4) = convert_to('WEBP', 'UTF8')
      AND get_byte("data", 4)::bigint + get_byte("data", 5)::bigint * 256 +
        get_byte("data", 6)::bigint * 65536 + get_byte("data", 7)::bigint * 16777216 + 8 = octet_length("data"))
  ),
  CONSTRAINT "ExpenseProof_sha256_check" CHECK ("sha256" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "ExpenseProof_file_name_check" CHECK (length(btrim("fileName")) > 0)
);

CREATE UNIQUE INDEX "ExpenseProof_expenseId_sha256_key"
  ON "ExpenseProof"("expenseId", "sha256");
CREATE INDEX "ExpenseProof_expenseId_uploadedAt_id_idx"
  ON "ExpenseProof"("expenseId", "uploadedAt", "id");

CREATE FUNCTION expense_proof_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Expense proof archives are append-only' USING ERRCODE = '23514';
END $$;
CREATE TRIGGER expense_proof_no_mutation BEFORE UPDATE OR DELETE ON "ExpenseProof"
FOR EACH ROW EXECUTE FUNCTION expense_proof_append_only();
CREATE TRIGGER expense_proof_no_truncate BEFORE TRUNCATE ON "ExpenseProof"
FOR EACH STATEMENT EXECUTE FUNCTION expense_proof_append_only();
