CREATE TABLE "StockAlertState" (
  "storeId" UUID NOT NULL,
  "productId" UUID NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT FALSE,
  "severity" VARCHAR(20),
  "available" DECIMAL(18,3) NOT NULL DEFAULT 0,
  "threshold" INTEGER NOT NULL DEFAULT 5,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StockAlertState_pkey" PRIMARY KEY ("storeId", "productId"),
  CONSTRAINT "StockAlertState_storeId_fkey"
    FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StockAlertState_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "StockAlertState_active_updatedAt_idx"
  ON "StockAlertState" ("active", "updatedAt");

CREATE OR REPLACE FUNCTION sync_stock_alert_state(p_store_id UUID, p_product_id UUID)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v_stock_id UUID;
  v_quantity DECIMAL(18,3);
  v_reserved DECIMAL(18,3);
  v_available DECIMAL(18,3);
  v_threshold INTEGER;
  v_active BOOLEAN;
  v_severity VARCHAR(20);
  v_was_active BOOLEAN;
  v_previous_severity VARCHAR(20);
  v_product_name TEXT;
  v_sku TEXT;
  v_unit TEXT;
  v_store_name TEXT;
BEGIN
  SELECT stock."id", stock."quantity", stock."reserved",
         product."name", product."sku", product."unit", store."name"
    INTO v_stock_id, v_quantity, v_reserved,
         v_product_name, v_sku, v_unit, v_store_name
  FROM "StoreStock" AS stock
  INNER JOIN "Product" AS product ON product."id" = stock."productId"
  INNER JOIN "Store" AS store ON store."id" = stock."storeId"
  WHERE stock."storeId" = p_store_id AND stock."productId" = p_product_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT settings."lowStockThreshold"
    INTO v_threshold
  FROM "CompanySettings" AS settings
  ORDER BY settings."revision" DESC
  LIMIT 1;
  v_threshold := COALESCE(v_threshold, 5);
  v_available := v_quantity - v_reserved;
  v_active := v_available <= v_threshold;
  v_severity := CASE WHEN v_available <= 0 THEN 'OUT_OF_STOCK' ELSE 'LOW_STOCK' END;

  INSERT INTO "StockAlertState" ("storeId", "productId", "active", "severity", "available", "threshold")
  VALUES (p_store_id, p_product_id, FALSE, NULL, 0, v_threshold)
  ON CONFLICT ("storeId", "productId") DO NOTHING;

  SELECT state."active", state."severity"
    INTO v_was_active, v_previous_severity
  FROM "StockAlertState" AS state
  WHERE state."storeId" = p_store_id AND state."productId" = p_product_id
  FOR UPDATE;

  IF v_active AND (NOT COALESCE(v_was_active, FALSE) OR v_previous_severity IS DISTINCT FROM v_severity) THEN
    INSERT INTO "AuditLog" ("id", "actorId", "action", "entityType", "entityId", "storeId", "payload", "createdAt")
    VALUES (
      gen_random_uuid(),
      NULL,
      v_severity,
      'StoreStock',
      v_stock_id::TEXT,
      p_store_id,
      jsonb_build_object(
        'productId', p_product_id,
        'productName', v_product_name,
        'sku', v_sku,
        'unit', v_unit,
        'storeName', v_store_name,
        'available', rtrim(rtrim(v_available::TEXT, '0'), '.'),
        'threshold', v_threshold,
        'severity', v_severity
      ),
      CURRENT_TIMESTAMP
    );
  ELSIF NOT v_active AND COALESCE(v_was_active, FALSE) THEN
    INSERT INTO "AuditLog" ("id", "actorId", "action", "entityType", "entityId", "storeId", "payload", "createdAt")
    VALUES (
      gen_random_uuid(),
      NULL,
      'STOCK_REPLENISHED',
      'StoreStock',
      v_stock_id::TEXT,
      p_store_id,
      jsonb_build_object(
        'productId', p_product_id,
        'productName', v_product_name,
        'sku', v_sku,
        'unit', v_unit,
        'storeName', v_store_name,
        'available', rtrim(rtrim(v_available::TEXT, '0'), '.'),
        'threshold', v_threshold,
        'severity', NULL
      ),
      CURRENT_TIMESTAMP
    );
  END IF;

  UPDATE "StockAlertState"
  SET "active" = v_active,
      "severity" = CASE WHEN v_active THEN v_severity ELSE NULL END,
      "available" = v_available,
      "threshold" = v_threshold,
      "updatedAt" = CURRENT_TIMESTAMP
  WHERE "storeId" = p_store_id AND "productId" = p_product_id;
END;
$$;

CREATE OR REPLACE FUNCTION stock_alert_after_store_stock_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM sync_stock_alert_state(NEW."storeId", NEW."productId");
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "StoreStock_persistent_alert_after_change"
AFTER INSERT OR UPDATE ON "StoreStock"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION stock_alert_after_store_stock_change();

CREATE OR REPLACE FUNCTION stock_alert_after_settings_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_stock RECORD;
BEGIN
  FOR v_stock IN SELECT "storeId", "productId" FROM "StoreStock" LOOP
    PERFORM sync_stock_alert_state(v_stock."storeId", v_stock."productId");
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "CompanySettings_stock_alert_after_insert"
AFTER INSERT ON "CompanySettings"
FOR EACH ROW EXECUTE FUNCTION stock_alert_after_settings_change();

CREATE TRIGGER "CompanySettings_stock_alert_after_threshold_change"
AFTER UPDATE OF "lowStockThreshold" ON "CompanySettings"
FOR EACH ROW
WHEN (OLD."lowStockThreshold" IS DISTINCT FROM NEW."lowStockThreshold")
EXECUTE FUNCTION stock_alert_after_settings_change();

DO $$
DECLARE
  v_stock RECORD;
BEGIN
  FOR v_stock IN SELECT "storeId", "productId" FROM "StoreStock" LOOP
    PERFORM sync_stock_alert_state(v_stock."storeId", v_stock."productId");
  END LOOP;
END;
$$;
