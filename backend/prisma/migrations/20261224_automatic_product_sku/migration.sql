CREATE SEQUENCE "ProductSkuSequence" START WITH 1 INCREMENT BY 1 NO CYCLE;

WITH numbered_products AS (
  SELECT id, row_number() OVER (ORDER BY "createdAt", id) AS sequence_number
  FROM "Product"
)
UPDATE "Product" AS product
SET sku = 'DSA-' || lpad(numbered_products.sequence_number::text, 8, '0')
FROM numbered_products
WHERE product.id = numbered_products.id;

SELECT setval(
  '"ProductSkuSequence"',
  (SELECT count(*) + 1 FROM "Product"),
  false
);

CREATE FUNCTION generate_product_sku() RETURNS text
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
WITH next_value AS (
  SELECT nextval('"ProductSkuSequence"')::text AS sequence_number
)
SELECT 'DSA-' || lpad(sequence_number, GREATEST(8, length(sequence_number)), '0')
FROM next_value
$$;

ALTER TABLE "Product"
  ALTER COLUMN sku SET DEFAULT generate_product_sku();

