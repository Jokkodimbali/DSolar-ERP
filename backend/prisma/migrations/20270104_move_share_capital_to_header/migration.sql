-- Le capital social était saisi dans le pied de page (migration 20261214). Il passe dans son champ,
-- affiché en en-tête. Les paramètres sont versionnés : on ajoute une révision, sans réécrire
-- celle à laquelle les documents déjà créés restent rattachés.
INSERT INTO "CompanySettings"
SELECT (jsonb_populate_record(
  NULL::"CompanySettings",
  to_jsonb(latest) || jsonb_build_object(
    'id', gen_random_uuid(),
    'revision', latest."revision" + 1,
    'shareCapital', COALESCE(NULLIF(latest."shareCapital", ''), '1000000'),
    'documentFooter', '',
    'createdAt', now()
  )
)).*
FROM (SELECT * FROM "CompanySettings" ORDER BY "revision" DESC LIMIT 1) AS latest
WHERE lower(btrim(latest."documentFooter")) = 'capital social : 1 million fcfa';
