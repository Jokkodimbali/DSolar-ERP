-- Never present a period as fully closed while stock valuation or cash variances
-- are outside the accounting source registry.
CREATE FUNCTION ledger_require_supported_coverage_on_close() RETURNS trigger LANGUAGE plpgsql AS $$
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
      SELECT 1 FROM "CashSession"
      WHERE "closedAt" IS NOT NULL AND "closedAt"::date <= NEW."endsAt"
        AND ("counted" IS NULL OR "expected" IS NULL OR "counted" <> "expected")
    ) THEN
      RAISE EXCEPTION 'Cash session variances require accounting before ledger closure';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER ledger_period_coverage_guard
BEFORE UPDATE OF "closedAt" ON "LedgerPeriod"
FOR EACH ROW EXECUTE FUNCTION ledger_require_supported_coverage_on_close();
