ALTER TABLE "Product"
  ADD COLUMN "attributes" JSONB;

ALTER TABLE "Product"
  ADD CONSTRAINT "Product_attributes_object_check"
  CHECK ("attributes" IS NULL OR jsonb_typeof("attributes") = 'object');
