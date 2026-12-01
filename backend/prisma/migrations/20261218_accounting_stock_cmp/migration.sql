CREATE TABLE "StockOpeningValuationBatch" (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference VARCHAR(100) NOT NULL UNIQUE,
  "effectiveAt" DATE NOT NULL UNIQUE,
  "createdBy" UUID NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lineCount" INTEGER NOT NULL CHECK ("lineCount" >= 0),
  "entryId" UUID UNIQUE REFERENCES "LedgerEntry"(id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "StockOpeningValuationLine" (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "batchId" UUID NOT NULL REFERENCES "StockOpeningValuationBatch"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "storeId" UUID NOT NULL REFERENCES "Store"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "productId" UUID NOT NULL REFERENCES "Product"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  quantity DECIMAL(18,3) NOT NULL CHECK (quantity >= 0),
  "totalValue" DECIMAL(18,2) NOT NULL CHECK ("totalValue" >= 0),
  UNIQUE ("storeId", "productId")
);
CREATE INDEX "StockOpeningValuationLine_batchId_idx" ON "StockOpeningValuationLine"("batchId");

CREATE TABLE "LedgerStockPeriodValuation" (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "periodId" UUID NOT NULL UNIQUE REFERENCES "LedgerPeriod"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "openingBatchId" UUID REFERENCES "StockOpeningValuationBatch"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "entryId" UUID UNIQUE REFERENCES "LedgerEntry"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "openingValue" DECIMAL(18,2) NOT NULL CHECK ("openingValue" >= 0),
  "purchaseValue" DECIMAL(18,2) NOT NULL CHECK ("purchaseValue" >= 0),
  "returnValue" DECIMAL(18,2) NOT NULL CHECK ("returnValue" >= 0),
  "closingValue" DECIMAL(18,2) NOT NULL CHECK ("closingValue" >= 0),
  adjustment DECIMAL(18,2) NOT NULL,
  "lineCount" INTEGER NOT NULL CHECK ("lineCount" >= 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "LedgerStockPeriodValuationLine" (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "valuationId" UUID NOT NULL REFERENCES "LedgerStockPeriodValuation"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "productId" UUID NOT NULL REFERENCES "Product"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "openingQuantity" DECIMAL(18,3) NOT NULL CHECK ("openingQuantity" >= 0),
  "openingValue" DECIMAL(18,2) NOT NULL CHECK ("openingValue" >= 0),
  "purchaseQuantity" DECIMAL(18,3) NOT NULL CHECK ("purchaseQuantity" >= 0),
  "purchaseValue" DECIMAL(18,2) NOT NULL CHECK ("purchaseValue" >= 0),
  "returnQuantity" DECIMAL(18,3) NOT NULL CHECK ("returnQuantity" >= 0),
  "returnValue" DECIMAL(18,2) NOT NULL CHECK ("returnValue" >= 0),
  "closingQuantity" DECIMAL(18,3) NOT NULL CHECK ("closingQuantity" >= 0),
  "averageCost" DECIMAL(18,6) NOT NULL CHECK ("averageCost" >= 0),
  "closingValue" DECIMAL(18,2) NOT NULL CHECK ("closingValue" >= 0),
  UNIQUE ("valuationId", "productId")
);
CREATE INDEX "LedgerStockPeriodValuationLine_productId_idx" ON "LedgerStockPeriodValuationLine"("productId");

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
    )
SELECT s.type, s.id, s.date, s.priority FROM sources s
WHERE NOT EXISTS (
  SELECT 1 FROM "LedgerEntry" e WHERE e."sourceType" = s.type
    AND e."sourceId" = s.id AND e."postedAt" IS NOT NULL
);

CREATE TRIGGER ledger_cash_session_opening_source BEFORE INSERT OR UPDATE OR DELETE ON "CashSession"
FOR EACH ROW EXECUTE FUNCTION ledger_guard_source(
  'CASH_SESSION_OPENING','openedAt','id','id','registerId','openedAt','opening'
);

CREATE OR REPLACE FUNCTION ledger_require_supported_coverage_on_close() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."closedAt" IS NULL AND NEW."closedAt" IS NOT NULL THEN
    IF (
      EXISTS (SELECT 1 FROM "StockMovement" WHERE "createdAt" < NEW."endsAt" + 1)
      OR EXISTS (SELECT 1 FROM "StoreStock" stock WHERE stock.quantity > 0
        AND NOT EXISTS (SELECT 1 FROM "StockMovement" movement
          WHERE movement."storeId" = stock."storeId" AND movement."productId" = stock."productId"
            AND movement."createdAt" >= NEW."endsAt" + 1))
      OR EXISTS (SELECT 1 FROM "StockOpeningValuationLine" line
        JOIN "StockOpeningValuationBatch" batch ON batch.id = line."batchId"
        WHERE batch."effectiveAt" <= NEW."endsAt")
    ) AND NOT EXISTS (
      SELECT 1 FROM "LedgerStockPeriodValuation" WHERE "periodId" = NEW.id
    ) THEN
      RAISE EXCEPTION 'Stock requires an imported opening valuation and periodic CMP valuation before ledger closure';
    END IF;
    IF EXISTS (
      SELECT 1 FROM "LedgerPendingSource"
      WHERE date IS NULL OR (date <= NEW."endsAt" AND type IN ('CASH_VARIANCE','STOCK_PERIODIC_VALUATION'))
    ) THEN
      RAISE EXCEPTION 'Cash variances or stock valuations remain pending';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION ledger_guard_stock_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Stock movement is immutable'; END IF;
  PERFORM ledger_touch_open_period(NEW."createdAt");
  RETURN NEW;
END $$;
CREATE TRIGGER ledger_stock_movement_immutable
BEFORE INSERT OR UPDATE OR DELETE ON "StockMovement"
FOR EACH ROW EXECUTE FUNCTION ledger_guard_stock_movement();

CREATE FUNCTION ledger_guard_stock_opening_batch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Stock opening valuation is immutable'; END IF;
  IF NEW.id <> OLD.id OR NEW.reference <> OLD.reference OR NEW."effectiveAt" <> OLD."effectiveAt"
     OR NEW."createdBy" <> OLD."createdBy" OR NEW."createdAt" <> OLD."createdAt"
     OR NEW."lineCount" <> OLD."lineCount" THEN
    RAISE EXCEPTION 'Stock opening valuation details are immutable';
  END IF;
  IF NEW."entryId" IS DISTINCT FROM OLD."entryId" THEN
    IF OLD."entryId" IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM "LedgerEntry" e WHERE e.id = NEW."entryId"
        AND e."sourceType" = 'STOCK_OPENING_VALUATION' AND e."sourceId" = OLD.id AND e."postedAt" IS NOT NULL
    ) THEN RAISE EXCEPTION 'Invalid stock opening ledger entry'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ledger_stock_opening_batch_immutable
BEFORE UPDATE OR DELETE ON "StockOpeningValuationBatch"
FOR EACH ROW EXECUTE FUNCTION ledger_guard_stock_opening_batch();

CREATE FUNCTION ledger_guard_stock_opening_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE expected integer; actual integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT batch."lineCount" INTO expected
    FROM "StockOpeningValuationBatch" batch WHERE batch.id = NEW."batchId" FOR UPDATE;
    SELECT count(*)::integer INTO actual
    FROM "StockOpeningValuationLine" line WHERE line."batchId" = NEW."batchId";
    IF expected IS NULL OR actual >= expected OR EXISTS (
      SELECT 1 FROM "StockOpeningValuationBatch" batch WHERE batch.id = NEW."batchId" AND batch."entryId" IS NOT NULL
    ) THEN RAISE EXCEPTION 'Stock opening valuation lines are immutable'; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Stock opening valuation lines are immutable';
END $$;
CREATE TRIGGER ledger_stock_opening_line_immutable
BEFORE INSERT OR UPDATE OR DELETE ON "StockOpeningValuationLine"
FOR EACH ROW EXECUTE FUNCTION ledger_guard_stock_opening_line();

CREATE FUNCTION ledger_guard_periodic_stock_valuation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Periodic stock valuation is immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ledger_stock_period_valuation_immutable
BEFORE UPDATE OR DELETE ON "LedgerStockPeriodValuation"
FOR EACH ROW EXECUTE FUNCTION ledger_guard_periodic_stock_valuation();

CREATE FUNCTION ledger_guard_periodic_stock_valuation_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE expected integer; actual integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT valuation."lineCount" INTO expected
    FROM "LedgerStockPeriodValuation" valuation WHERE valuation.id = NEW."valuationId" FOR UPDATE;
    SELECT count(*)::integer INTO actual
    FROM "LedgerStockPeriodValuationLine" line WHERE line."valuationId" = NEW."valuationId";
    IF expected IS NULL OR actual >= expected THEN
      RAISE EXCEPTION 'Periodic stock valuation lines are immutable';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Periodic stock valuation lines are immutable';
END $$;
CREATE TRIGGER ledger_stock_period_valuation_line_immutable
BEFORE INSERT OR UPDATE OR DELETE ON "LedgerStockPeriodValuationLine"
FOR EACH ROW EXECUTE FUNCTION ledger_guard_periodic_stock_valuation_line();
