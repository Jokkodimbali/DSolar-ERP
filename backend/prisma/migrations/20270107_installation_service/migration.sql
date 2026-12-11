-- Article « Installation » : une prestation saisie par l'administrateur sur le devis.
-- Elle n'a ni stock ni livraison ; son produit est compté au compte 706000.
INSERT INTO "Product" ("id", "sku", "name", "unit", "active", "updatedAt")
VALUES ('f0000000-0000-4000-8000-000000000001', 'INSTALLATION', 'Installation', 'PIECE', true, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
