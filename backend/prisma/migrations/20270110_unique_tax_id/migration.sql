-- Un NINEA identifie une seule entreprise : unique parmi les fournisseurs et parmi les clients,
-- sans tenir compte des espaces ni de la casse. Les fiches sans NINEA restent possibles.
DO $$
DECLARE doublons text;
BEGIN
  SELECT string_agg(liste, ' ; ') INTO doublons FROM (
    SELECT 'fournisseurs : ' || string_agg("name", ', ') AS liste FROM "Supplier"
    WHERE btrim("taxId") <> '' GROUP BY upper(regexp_replace("taxId", '\s', '', 'g')) HAVING count(*) > 1
    UNION ALL
    SELECT 'clients : ' || string_agg("name", ', ') FROM "Customer"
    WHERE btrim("taxId") <> '' GROUP BY upper(regexp_replace("taxId", '\s', '', 'g')) HAVING count(*) > 1
  ) AS d;
  IF doublons IS NOT NULL THEN
    RAISE EXCEPTION 'NINEA en double : corrigez ces fiches avant la migration (%)', doublons;
  END IF;
END $$;

CREATE UNIQUE INDEX "Supplier_taxId_unique" ON "Supplier" (upper(regexp_replace("taxId", '\s', '', 'g'))) WHERE btrim("taxId") <> '';
CREATE UNIQUE INDEX "Customer_taxId_unique" ON "Customer" (upper(regexp_replace("taxId", '\s', '', 'g'))) WHERE btrim("taxId") <> '';
