-- Business rule: every quantity in the ERP is a whole number of units.
-- The columns stay Decimal(18,3) (no data rewrite). CHECK constraints guard
-- every quantity that is entered (document lines, transfers, counts, opening
-- stock). Derived values (StoreStock, StockMovement, alert state, count
-- snapshots, period valuation) are sums of those and stay whole by
-- construction; they are left unconstrained so that legacy fractional stock
-- can still be corrected by a physical count.
-- Constraints are created NOT VALID so that a database still holding legacy
-- fractional rows can be deployed; each one is validated immediately when its
-- table is already clean.
DO $$
DECLARE
  target RECORD;
  constraint_name TEXT;
  fractional_rows BIGINT;
BEGIN
  FOR target IN
    SELECT * FROM (VALUES
      ('StockOpeningValuationLine', 'quantity'),
      ('StockTransferLine', 'quantity'),
      ('StockTransferLine', 'receivedQuantity'),
      ('StockTransferLine', 'damagedQuantity'),
      ('StockTransferLine', 'missingQuantity'),
      ('InventoryLine', 'counted'),
      ('PurchaseOrderLine', 'quantity'),
      ('GoodsReceiptLine', 'quantity'),
      ('ProformaLine', 'quantity'),
      ('SalesOrderLine', 'quantity'),
      ('DeliveryLine', 'quantity'),
      ('InvoiceLine', 'quantity'),
      ('SupplierReturnLine', 'quantity')
    ) AS t(table_name, column_name)
  LOOP
    constraint_name := target.table_name || '_' || target.column_name || '_whole';
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = constraint_name) THEN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I CHECK (%I IS NULL OR %I = trunc(%I)) NOT VALID',
        target.table_name, constraint_name,
        target.column_name, target.column_name, target.column_name
      );
    END IF;
    EXECUTE format(
      'SELECT count(*) FROM %I WHERE %I IS NOT NULL AND %I <> trunc(%I)',
      target.table_name, target.column_name, target.column_name, target.column_name
    ) INTO fractional_rows;
    IF fractional_rows = 0 THEN
      EXECUTE format('ALTER TABLE %I VALIDATE CONSTRAINT %I', target.table_name, constraint_name);
    ELSE
      RAISE WARNING '% ligne(s) décimale(s) héritée(s) dans %.% : contrainte appliquée aux nouvelles écritures seulement.',
        fractional_rows, target.table_name, target.column_name;
    END IF;
  END LOOP;
END;
$$;
