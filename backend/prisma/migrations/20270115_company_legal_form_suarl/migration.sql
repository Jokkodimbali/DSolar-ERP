-- La société est une SUARL (société unipersonnelle), et non une SARL.
-- Nouvelle révision de l'identité : les documents déjà émis gardent la leur.
INSERT INTO "CompanySettings" (
  "id", "revision", "legalName", "tradeName", "taxId", "registrationNumber", "legalForm",
  "address", "phone", "additionalPhones", "email", "website", "logoUrl", "stampUrl", "signatureUrl",
  "bankName", "bankAccount", "documentFooter", "shareCapital", "timeZone", "defaultTaxRate",
  "notificationsEnabled", "lowStockThreshold"
)
SELECT
  gen_random_uuid(), "revision" + 1,
  regexp_replace("legalName", '\mSARL\M', 'SUARL', 'gi'),
  regexp_replace("tradeName", '\mSARL\M', 'SUARL', 'gi'),
  "taxId", "registrationNumber", 'SUARL',
  "address", "phone", "additionalPhones", "email", "website", "logoUrl", "stampUrl", "signatureUrl",
  "bankName", "bankAccount",
  regexp_replace("documentFooter", '\mSARL\M', 'SUARL', 'gi'),
  "shareCapital", "timeZone", "defaultTaxRate", "notificationsEnabled", "lowStockThreshold"
FROM (SELECT * FROM "CompanySettings" ORDER BY "revision" DESC LIMIT 1) AS latest
WHERE upper(latest."legalForm") = 'SARL';
