-- Capital social de l'entreprise, en FCFA, affiché dans l'en-tête des devis.
ALTER TABLE "CompanySettings" ADD COLUMN "shareCapital" VARCHAR(20) NOT NULL DEFAULT '';
