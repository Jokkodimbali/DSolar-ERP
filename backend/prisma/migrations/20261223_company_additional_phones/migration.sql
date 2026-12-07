ALTER TABLE "CompanySettings" ADD COLUMN "additionalPhones" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
