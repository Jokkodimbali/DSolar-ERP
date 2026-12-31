-- Fiches techniques PDF des produits : même table que les photos, règles propres.
ALTER TABLE "ImageAsset"
  DROP CONSTRAINT "ImageAsset_scope_check",
  DROP CONSTRAINT "ImageAsset_mimeType_check",
  DROP CONSTRAINT "ImageAsset_data_check",
  ADD CONSTRAINT "ImageAsset_scope_check" CHECK (
    ("kind" IN ('COMPANY_LOGO', 'COMPANY_STAMP', 'COMPANY_SIGNATURE') AND "productId" IS NULL) OR
    ("kind" IN ('PRODUCT_PHOTO', 'PRODUCT_SHEET') AND "productId" IS NOT NULL)
  ),
  ADD CONSTRAINT "ImageAsset_mimeType_check" CHECK (
    CASE WHEN "kind" = 'PRODUCT_SHEET' THEN "mimeType" = 'application/pdf'
    ELSE "mimeType" IN ('image/png', 'image/jpeg') END
  ),
  ADD CONSTRAINT "ImageAsset_data_check" CHECK (
    octet_length("data") BETWEEN 1 AND CASE WHEN "kind" = 'PRODUCT_SHEET' THEN 4194304 ELSE 2097152 END
  );
