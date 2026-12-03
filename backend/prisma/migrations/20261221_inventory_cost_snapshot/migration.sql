CREATE TYPE "InventoryCostSource" AS ENUM ('PERIOD_CMP', 'CURRENT_CMP', 'OPENING_IMPORT');

ALTER TABLE "InventoryLine"
  ADD COLUMN "unitCost" DECIMAL(18,6),
  ADD COLUMN "costSource" "InventoryCostSource",
  ADD COLUMN "costEffectiveAt" DATE,
  ADD CONSTRAINT "InventoryLine_cost_snapshot_complete"
    CHECK (("unitCost" IS NULL AND "costSource" IS NULL AND "costEffectiveAt" IS NULL)
      OR ("unitCost" >= 0 AND "costSource" IS NOT NULL AND "costEffectiveAt" IS NOT NULL));

CREATE INDEX "GoodsReceiptLine_productId_receiptId_idx"
  ON "GoodsReceiptLine" ("productId", "receiptId");
CREATE INDEX "SupplierReturnLine_receiptLineId_returnId_idx"
  ON "SupplierReturnLine" ("receiptLineId", "returnId");

CREATE FUNCTION dsolar_inventory_cost_snapshot_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."unitCost" IS DISTINCT FROM OLD."unitCost"
    OR NEW."costSource" IS DISTINCT FROM OLD."costSource"
    OR NEW."costEffectiveAt" IS DISTINCT FROM OLD."costEffectiveAt" THEN
    RAISE EXCEPTION 'Inventory cost snapshots are immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER dsolar_inventory_cost_snapshot_immutable
BEFORE UPDATE ON "InventoryLine"
FOR EACH ROW EXECUTE FUNCTION dsolar_inventory_cost_snapshot_immutable();
