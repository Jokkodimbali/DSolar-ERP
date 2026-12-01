-- Make a closed-session cash variance a first-class, automatically posted source.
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
      UNION ALL
      SELECT 'CASH_VARIANCE', id, "closedAt", 4 FROM "CashSession"
      WHERE "closedAt" IS NOT NULL AND "counted" IS NOT NULL AND "expected" IS NOT NULL
        AND "counted" <> "expected"
    )
SELECT s.type, s.id, s.date, s.priority FROM sources s
WHERE NOT EXISTS (
  SELECT 1 FROM "LedgerEntry" e WHERE e."sourceType" = s.type
    AND e."sourceId" = s.id AND e."postedAt" IS NOT NULL
);

DROP TRIGGER IF EXISTS ledger_cash_session_variance_source ON "CashSession";
CREATE TRIGGER ledger_cash_session_variance_source BEFORE INSERT OR UPDATE OR DELETE ON "CashSession"
FOR EACH ROW EXECUTE FUNCTION ledger_guard_source(
  'CASH_VARIANCE','closedAt','id','id','closedAt','closedBy','counted','expected'
);

CREATE OR REPLACE FUNCTION ledger_require_supported_coverage_on_close() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."closedAt" IS NULL AND NEW."closedAt" IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM "StockMovement" WHERE "createdAt" < NEW."endsAt" + 1
    ) OR EXISTS (
      SELECT 1 FROM "StoreStock" stock
      WHERE stock.quantity > 0 AND NOT EXISTS (
        SELECT 1 FROM "StockMovement" movement
        WHERE movement."storeId" = stock."storeId" AND movement."productId" = stock."productId"
          AND movement."createdAt" < NEW."endsAt" + 1
      )
    ) THEN
      RAISE EXCEPTION 'Stock movements require periodic valuation before ledger closure';
    END IF;
    IF EXISTS (
      SELECT 1 FROM "LedgerPendingSource"
      WHERE type = 'CASH_VARIANCE' AND date <= NEW."endsAt"
    ) THEN
      RAISE EXCEPTION 'Cash session variances require accounting before ledger closure';
    END IF;
  END IF;
  RETURN NEW;
END $$;
