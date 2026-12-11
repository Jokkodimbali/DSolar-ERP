-- Conformité SYSCOHADA : comptes, achats, TVA et numérotation des pièces.

ALTER TABLE "Expense" ADD COLUMN "taxAmount" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_tax_check" CHECK ("taxAmount" >= 0 AND "taxAmount" < amount);
ALTER TABLE "SupplierReturnCredit" ADD COLUMN "taxAmount" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "SupplierReturnCredit" ADD CONSTRAINT "SupplierReturnCredit_tax_check" CHECK ("taxAmount" >= 0);

CREATE TABLE "SupplierPayment" (
  id UUID PRIMARY KEY,
  "invoiceId" UUID NOT NULL REFERENCES "SupplierInvoice"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  amount DECIMAL(18,2) NOT NULL CHECK (amount > 0),
  method "PaymentMethod" NOT NULL,
  reference VARCHAR(200),
  "operationKey" UUID NOT NULL UNIQUE,
  "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "paidBy" UUID NOT NULL,
  "cashMovementId" UUID UNIQUE REFERENCES "CashMovement"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "reversedAt" TIMESTAMP(3),
  "reversedBy" UUID,
  "reversalReason" VARCHAR(500),
  "reversalMovementId" UUID UNIQUE REFERENCES "CashMovement"(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "SupplierPayment_invoiceId_idx" ON "SupplierPayment"("invoiceId");
CREATE INDEX "SupplierPayment_paidAt_idx" ON "SupplierPayment"("paidAt");

CREATE TABLE "VatSettlement" (
  id UUID PRIMARY KEY,
  month DATE NOT NULL UNIQUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "VatPayment" (
  id UUID PRIMARY KEY,
  amount DECIMAL(18,2) NOT NULL CHECK (amount > 0),
  method "PaymentMethod" NOT NULL,
  reference VARCHAR(200) NOT NULL,
  "operationKey" UUID NOT NULL UNIQUE,
  "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "paidBy" UUID NOT NULL
);
CREATE INDEX "VatPayment_paidAt_idx" ON "VatPayment"("paidAt");

-- Plan de comptes SYSCOHADA. Un compte déjà mouvementé est immuable : il reste alors
-- tel quel et l’application crée le nouveau compte à côté.
WITH renames(old_code, new_code, new_name) AS (VALUES
  ('445700', '443100', 'État, TVA facturée sur ventes'),
  ('445600', '445200', 'État, TVA récupérable sur achats'),
  ('511000', '513000', 'Chèques à encaisser'),
  ('605900', '605200', 'Fournitures non stockables - Électricité'),
  ('605500', '605500', 'Fournitures de bureau non stockables'),
  ('618100', '618100', 'Voyages et déplacements'),
  ('624300', '624300', 'Maintenance'),
  ('471000', '471000', 'Débiteurs et créditeurs divers (attente)'),
  ('758800', '758800', 'Autres produits divers (écarts de caisse)')
)
UPDATE "LedgerAccount" a SET code = r.new_code, name = r.new_name
FROM renames r
WHERE a.code = r.old_code
  AND NOT EXISTS (SELECT 1 FROM "LedgerAccount" other WHERE other.code = r.new_code AND other.id <> a.id)
  AND NOT EXISTS (
    SELECT 1 FROM "LedgerLine" l JOIN "LedgerEntry" e ON e.id = l."entryId"
    WHERE l."accountId" = a.id AND e."postedAt" IS NOT NULL
  );

-- Immuabilité des nouvelles pièces une fois comptabilisées.
CREATE TRIGGER ledger_supplier_invoice_source BEFORE INSERT OR UPDATE OR DELETE ON "SupplierInvoice"
FOR EACH ROW EXECUTE FUNCTION ledger_guard_source('SUPPLIER_INVOICE','issuedAt','id','id','supplierId','amount','amountHt','taxAmount','taxDeductible','reference');
CREATE TRIGGER ledger_supplier_payment_source BEFORE INSERT OR UPDATE OR DELETE ON "SupplierPayment"
FOR EACH ROW EXECUTE FUNCTION ledger_guard_source('SUPPLIER_PAYMENT','paidAt','id','id','invoiceId','amount','method');
CREATE TRIGGER ledger_supplier_payment_reversal_source BEFORE INSERT OR UPDATE OR DELETE ON "SupplierPayment"
FOR EACH ROW EXECUTE FUNCTION ledger_guard_source('SUPPLIER_PAYMENT_REVERSAL','reversedAt','id','id','reversedBy','reversalReason');
CREATE TRIGGER ledger_supplier_credit_source BEFORE INSERT OR UPDATE OR DELETE ON "SupplierReturnCredit"
FOR EACH ROW EXECUTE FUNCTION ledger_guard_source('SUPPLIER_CREDIT','recordedAt','id','id','returnId','amount','taxAmount','reference');
CREATE TRIGGER ledger_vat_payment_source BEFORE INSERT OR UPDATE OR DELETE ON "VatPayment"
FOR EACH ROW EXECUTE FUNCTION ledger_guard_source('VAT_PAYMENT','paidAt','id','id','amount','method','reference');
DROP TRIGGER ledger_expense_source ON "Expense";
CREATE TRIGGER ledger_expense_source BEFORE INSERT OR UPDATE OR DELETE ON "Expense"
FOR EACH ROW EXECUTE FUNCTION ledger_guard_source('EXPENSE','paidAt','id','id','storeId','categoryId','amount','taxAmount','method','cashMovementId','description');

CREATE OR REPLACE VIEW "LedgerPendingSource" AS
WITH sources AS (
      SELECT 'INVOICE'::text AS type, id, "issuedAt" AS date, 1 AS priority
      FROM "Invoice" WHERE status = 'ISSUED' AND "totalTtc" > 0
      UNION ALL
      SELECT 'PAYMENT', id, "receivedAt", 2 FROM "Payment" WHERE amount > 0
      UNION ALL
      SELECT 'EXPENSE', id, "paidAt", 2 FROM "Expense"
      WHERE status IN ('PAID','REFUNDED') AND amount > 0
      UNION ALL
      SELECT 'GOODS_RECEIPT', r.id, r."receivedAt", 2 FROM "GoodsReceipt" r
      WHERE r.status = 'CONFIRMED' AND EXISTS (
        SELECT 1 FROM "GoodsReceiptLine" l WHERE l."receiptId" = r.id
        AND round(l.quantity * l."unitCost", 2) > 0
      )
      UNION ALL
      SELECT 'CREDIT_NOTE', id, "issuedAt", 3 FROM "CreditNote" WHERE amount > 0
      UNION ALL
      SELECT 'PAYMENT_REVERSAL', id, "createdAt", 3 FROM "PaymentReversal" WHERE amount > 0
      UNION ALL
      SELECT 'EXPENSE_REFUND', id, "endedAt", 3 FROM "Expense" WHERE status = 'REFUNDED' AND amount > 0
      UNION ALL
      SELECT 'SUPPLIER_RETURN', id, "confirmedAt", 3 FROM "SupplierReturn" WHERE status = 'CONFIRMED' AND total > 0
      UNION ALL
      SELECT 'CASH_TRANSFER', "transferKey", coalesce(min("createdAt") FILTER (WHERE amount < 0), min("createdAt")), 2
      FROM "CashMovement" WHERE "transferKey" IS NOT NULL GROUP BY "transferKey"
      UNION ALL
      SELECT 'CASH_MOVEMENT', m.id, m."createdAt", CASE WHEN m."reversalOfId" IS NULL THEN 2 ELSE 3 END
      FROM "CashMovement" m
      LEFT JOIN "CashMovement" original ON original.id = m."reversalOfId"
      WHERE m."transferKey" IS NULL AND m."paymentId" IS NULL AND original."paymentId" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM "Expense" e WHERE e."cashMovementId" IN (m.id, original.id)
          OR e."refundMovementId" = m.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM "SupplierPayment" sp WHERE sp."cashMovementId" IN (m.id, original.id)
          OR sp."reversalMovementId" = m.id
        )
      UNION ALL
      SELECT 'CASH_VARIANCE', id, "closedAt", 4 FROM "CashSession"
      WHERE "closedAt" IS NOT NULL AND "counted" IS NOT NULL AND "expected" IS NOT NULL
        AND "counted" <> "expected"
      UNION ALL
      SELECT 'CASH_SESSION_OPENING', session.id, session."openedAt", 2
      FROM "CashSession" session
      LEFT JOIN LATERAL (
        SELECT previous."counted" FROM "CashSession" previous
        WHERE previous."registerId" = session."registerId" AND previous.id <> session.id
          AND previous."closedAt" IS NOT NULL AND previous."openedAt" < session."openedAt"
        ORDER BY previous."closedAt" DESC, previous."openedAt" DESC LIMIT 1
      ) previous ON true
      WHERE session.opening IS DISTINCT FROM coalesce(previous.counted, 0)
      UNION ALL
      SELECT 'STOCK_OPENING_VALUATION', batch.id, batch."effectiveAt" + 1, 0
      FROM "StockOpeningValuationBatch" batch
      WHERE EXISTS (
        SELECT 1 FROM "StockOpeningValuationLine" line
        WHERE line."batchId" = batch.id AND line."totalValue" > 0
      )
      UNION ALL
      SELECT 'STOCK_PERIODIC_VALUATION', p.id, p."endsAt", 5
      FROM "LedgerPeriod" p
      WHERE p."endsAt" < CURRENT_DATE
        AND NOT EXISTS (SELECT 1 FROM "LedgerStockPeriodValuation" v WHERE v."periodId" = p.id)
        AND (
          EXISTS (SELECT 1 FROM "StockOpeningValuationBatch" b
            WHERE b."effectiveAt" = p."startsAt" - 1)
          OR EXISTS (
            SELECT 1 FROM "LedgerPeriod" previous
            JOIN "LedgerStockPeriodValuation" valuation ON valuation."periodId" = previous.id
            WHERE previous."endsAt" = p."startsAt" - 1
          )
        )
      UNION ALL
      SELECT 'SUPPLIER_INVOICE', id, "issuedAt", 2 FROM "SupplierInvoice"
      WHERE amount > 0 AND "amountHt" IS NOT NULL AND "taxAmount" IS NOT NULL
      UNION ALL
      SELECT 'SUPPLIER_PAYMENT', id, "paidAt", 3 FROM "SupplierPayment"
      UNION ALL
      SELECT 'SUPPLIER_PAYMENT_REVERSAL', id, "reversedAt", 4 FROM "SupplierPayment"
      WHERE "reversedAt" IS NOT NULL
      UNION ALL
      SELECT 'SUPPLIER_CREDIT', id, "recordedAt", 4 FROM "SupplierReturnCredit" WHERE amount > 0
      UNION ALL
      SELECT 'VAT_PAYMENT', id, "paidAt", 3 FROM "VatPayment"
      UNION ALL
      SELECT 'VAT_SETTLEMENT', id, (month + interval '1 month' - interval '1 day')::timestamp, 6
      FROM "VatSettlement"
    )
SELECT s.type, s.id, s.date, s.priority FROM sources s
WHERE NOT EXISTS (
  SELECT 1 FROM "LedgerEntry" e WHERE e."sourceType" = s.type
    AND e."sourceId" = s.id AND e."postedAt" IS NOT NULL
);

-- Numérotation continue : la clé d'opération ne sert plus de numéro d'avoir.
ALTER TABLE "CreditNote" ADD COLUMN "operationKey" UUID;
CREATE UNIQUE INDEX "CreditNote_operationKey_key" ON "CreditNote"("operationKey");
