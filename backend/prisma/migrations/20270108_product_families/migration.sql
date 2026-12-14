INSERT INTO "Category" (id, code, name)
VALUES
  ('00000000-0000-4000-8000-000000000101'::uuid, 'DSOLAR-FAMILY-SOLAR', 'Matériel solaire'),
  ('00000000-0000-4000-8000-000000000102'::uuid, 'DSOLAR-FAMILY-AGRICULTURE', 'Matériel agricole'),
  ('00000000-0000-4000-8000-000000000103'::uuid, 'DSOLAR-FAMILY-PLUMBING', 'Matériel plomberie'),
  ('00000000-0000-4000-8000-000000000104'::uuid, 'DSOLAR-FAMILY-ELECTRICITY', 'Électricité')
ON CONFLICT (code) DO NOTHING;

WITH family_rules(code, category_pattern) AS (
  VALUES
    ('DSOLAR-FAMILY-SOLAR', '(solaire|solar|batter|panneau|panel|onduleur|inverter|kit)'),
    ('DSOLAR-FAMILY-AGRICULTURE', '(agric|agro|irrig|semence|engrais|tracteur|motoculteur|motopompe|pulverisateur|pulvérisateur|elevage|élevage|jardin)'),
    ('DSOLAR-FAMILY-PLUMBING', '(plomb|sanitaire|robinet|tuyau|raccord|canalisation|lavabo|douche|pipe|fitting)'),
    ('DSOLAR-FAMILY-ELECTRICITY', '(electric|électric|cable|câble|wire|disjonct|breaker|interrupteur|switch|prise|ampoule|luminaire|eclairage|éclairage)')
)
UPDATE "Category" category
SET "parentId" = family.id
FROM family_rules rule
JOIN "Category" family ON family.code = rule.code
WHERE category."parentId" IS NULL
  AND category.id <> family.id
  AND category.name ~* rule.category_pattern;
