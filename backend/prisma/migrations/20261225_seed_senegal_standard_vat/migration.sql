INSERT INTO "TaxRegime" (id, code, name, rate, "legalBasis")
VALUES (
  '7d49f4c7-3195-4d62-a384-2f521c3c1e18'::uuid,
  'TVA-18',
  'TVA standard — 18 %',
  18.0000,
  'Code général des impôts du Sénégal, article 369 — taux normal de TVA.'
)
ON CONFLICT (code) DO NOTHING;
