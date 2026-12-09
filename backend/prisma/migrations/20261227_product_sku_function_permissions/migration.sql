-- This function is called by the Product.sku column default. Keep it
-- SECURITY INVOKER and grant it only to the explicitly provisioned runtime
-- role; PostgreSQL grants EXECUTE to PUBLIC by default otherwise.
CREATE OR REPLACE FUNCTION public.generate_product_sku() RETURNS text
LANGUAGE sql
VOLATILE
SECURITY INVOKER
AS $$
WITH next_value AS (
  SELECT nextval('public."ProductSkuSequence"'::regclass)::text AS sequence_number
)
SELECT 'DSA-' || lpad(sequence_number, GREATEST(8, length(sequence_number)), '0')
FROM next_value
$$;

REVOKE ALL ON FUNCTION public.generate_product_sku() FROM PUBLIC;
