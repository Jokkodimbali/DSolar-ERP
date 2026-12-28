-- Corrige la normalisation du NINEA : [[:space:]] retire les espaces sur PostgreSQL.
-- Les valeurs vides après normalisation ne participent pas à l'unicité.
BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Supplier"
    WHERE regexp_replace("taxId", '[[:space:]]', '', 'g') <> ''
    GROUP BY upper(regexp_replace("taxId", '[[:space:]]', '', 'g'))
    HAVING count(*) > 1
  ) OR EXISTS (
    SELECT 1 FROM "Customer"
    WHERE regexp_replace("taxId", '[[:space:]]', '', 'g') <> ''
    GROUP BY upper(regexp_replace("taxId", '[[:space:]]', '', 'g'))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'NINEA en double après suppression des espaces : corrigez les fiches avant la migration';
  END IF;
END $$;

DROP INDEX IF EXISTS "Supplier_taxId_unique";
DROP INDEX IF EXISTS "Customer_taxId_unique";

CREATE UNIQUE INDEX "Supplier_taxId_unique" ON "Supplier"
  (upper(regexp_replace("taxId", '[[:space:]]', '', 'g')))
  WHERE regexp_replace("taxId", '[[:space:]]', '', 'g') <> '';
CREATE UNIQUE INDEX "Customer_taxId_unique" ON "Customer"
  (upper(regexp_replace("taxId", '[[:space:]]', '', 'g')))
  WHERE regexp_replace("taxId", '[[:space:]]', '', 'g') <> '';

COMMIT;
