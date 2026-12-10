INSERT INTO "TaxRegime" (id, code, name, rate, "legalBasis")
VALUES (
  '76a662d9-8a84-4fcb-9ec8-4e194824ab19'::uuid,
  'TVA-0',
  'TVA 0 % — matériel solaire exonéré',
  0,
  'Arrêté interministériel n° 010158 du 28 mai 2020 ; classement des supports selon décision de l’entreprise.'
)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  "legalBasis" = CASE WHEN "TaxRegime"."legalBasis" IS NULL OR "TaxRegime"."legalBasis" = ''
    THEN EXCLUDED."legalBasis" ELSE "TaxRegime"."legalBasis" END;

UPDATE "Product" p
SET "taxRegimeId" = (
  SELECT id FROM "TaxRegime"
  WHERE code = CASE
    WHEN p.name !~* 'control box' AND (
      p.name ~* '(batter|panneau|régulateur|regulateur|support)'
      OR EXISTS (
        SELECT 1 FROM "Category" c
        WHERE c.id = p."categoryId" AND c.name ~* '(batter|panneau|régulateur|regulateur|support)'
      )) THEN 'TVA-0'
    ELSE 'TVA-18'
  END
)
WHERE p."taxRegimeId" IS NULL;

ALTER TABLE "SupplierInvoice"
  ADD COLUMN "amountHt" DECIMAL(18,2),
  ADD COLUMN "taxAmount" DECIMAL(18,2),
  ADD COLUMN "taxDeductible" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "SupplierInvoice"
  ADD CONSTRAINT "SupplierInvoice_tax_amounts_check" CHECK (
    ("amountHt" IS NULL AND "taxAmount" IS NULL AND "taxDeductible" = false)
    OR (
      "amountHt" >= 0 AND "taxAmount" >= 0 AND "amount" IS NOT NULL
      AND "amount" = "amountHt" + "taxAmount"
    )
  );

CREATE INDEX "SupplierInvoice_issuedAt_taxDeductible_idx"
  ON "SupplierInvoice" ("issuedAt", "taxDeductible");
