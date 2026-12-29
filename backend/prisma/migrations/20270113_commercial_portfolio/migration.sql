-- Portefeuille commercial : responsable des clients et des ventes, objectifs, échéances et relances.
ALTER TABLE "Customer" ADD COLUMN "commercialId" UUID;
ALTER TABLE "Proforma" ADD COLUMN "commercialId" UUID;
ALTER TABLE "SalesOrder" ADD COLUMN "commercialId" UUID;
ALTER TABLE "SalesOrder" ADD COLUMN "paymentDueAt" TIMESTAMP(3);
ALTER TABLE "SalesOrder" ADD COLUMN "overdueNotifiedAt" TIMESTAMP(3);
ALTER TABLE "Invoice" ADD COLUMN "commercialId" UUID;
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_commercialId_fkey" FOREIGN KEY ("commercialId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Proforma" ADD CONSTRAINT "Proforma_commercialId_fkey" FOREIGN KEY ("commercialId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SalesOrder" ADD CONSTRAINT "SalesOrder_commercialId_fkey" FOREIGN KEY ("commercialId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_commercialId_fkey" FOREIGN KEY ("commercialId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Customer_commercialId_idx" ON "Customer"("commercialId");
CREATE INDEX "Proforma_commercialId_createdAt_idx" ON "Proforma"("commercialId", "createdAt");
CREATE INDEX "SalesOrder_commercialId_createdAt_idx" ON "SalesOrder"("commercialId", "createdAt");
CREATE INDEX "Invoice_commercialId_issuedAt_idx" ON "Invoice"("commercialId", "issuedAt");

CREATE TABLE "CommercialGoal" (
  "id" UUID NOT NULL PRIMARY KEY,
  "commercialId" UUID NOT NULL,
  "month" DATE NOT NULL,
  "revenueTarget" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "ordersTarget" INTEGER NOT NULL DEFAULT 0,
  "collectionTarget" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CommercialGoal_commercialId_fkey" FOREIGN KEY ("commercialId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CommercialGoal_nonnegative" CHECK ("revenueTarget" >= 0 AND "ordersTarget" >= 0 AND "collectionTarget" >= 0)
);
CREATE UNIQUE INDEX "CommercialGoal_commercialId_month_key" ON "CommercialGoal"("commercialId", "month");

CREATE TABLE "CommercialReminder" (
  "id" UUID NOT NULL PRIMARY KEY,
  "commercialId" UUID NOT NULL,
  "customerId" UUID NOT NULL,
  "orderId" UUID,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "note" VARCHAR(500) NOT NULL,
  "completedAt" TIMESTAMP(3),
  "notifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommercialReminder_commercialId_fkey" FOREIGN KEY ("commercialId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CommercialReminder_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CommercialReminder_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "SalesOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "CommercialReminder_commercialId_dueAt_idx" ON "CommercialReminder"("commercialId", "dueAt");
CREATE INDEX "CommercialReminder_customerId_idx" ON "CommercialReminder"("customerId");
CREATE INDEX "SalesOrder_paymentDueAt_idx" ON "SalesOrder"("paymentDueAt");

-- Une facture émise reste intouchable : seul son responsable commercial peut suivre celui du client.
CREATE OR REPLACE FUNCTION ledger_issued_invoice_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'ISSUED' THEN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Issued invoice is immutable'; END IF;
    IF to_jsonb(OLD) - 'commercialId' IS DISTINCT FROM to_jsonb(NEW) - 'commercialId' THEN
      RAISE EXCEPTION 'Issued invoice is immutable';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

-- Reprise de l’existant à partir du journal : un client revient au commercial qui l’a créé, sinon au
-- dernier commercial qui lui a fait un devis. Ce que seul l’administrateur a saisi reste à attribuer.
CREATE TEMP TABLE commercial_actor ON COMMIT DROP AS
  SELECT ur."userId" AS id FROM "UserRole" ur
  JOIN "Role" r ON r.id = ur."roleId"
  GROUP BY ur."userId"
  HAVING bool_or(r.code = 'COMMERCIAL') AND NOT bool_or(r.code = 'ADMIN');

UPDATE "Proforma" p SET "commercialId" = a."actorId"
FROM "AuditLog" a JOIN commercial_actor c ON c.id = a."actorId"
WHERE a.action = 'PROFORMA_CREATED' AND a."entityId" = p.id::text;

UPDATE "Customer" k SET "commercialId" = a."actorId"
FROM "AuditLog" a JOIN commercial_actor c ON c.id = a."actorId"
WHERE a.action = 'CUSTOMER_CREATED' AND a."entityId" = k.id::text;

UPDATE "Customer" k SET "commercialId" = last."commercialId"
FROM (
  SELECT DISTINCT ON ("customerId") "customerId", "commercialId" FROM "Proforma"
  WHERE "commercialId" IS NOT NULL ORDER BY "customerId", "createdAt" DESC
) last
WHERE k."commercialId" IS NULL AND last."customerId" = k.id;

-- Une vente soldée garde son vendeur ; un devis ou une commande en cours suit le client.
UPDATE "Proforma" p SET "commercialId" = k."commercialId" FROM "Customer" k
WHERE k.id = p."customerId" AND k."commercialId" IS NOT NULL
  AND (p."commercialId" IS NULL OR p.status IN ('DRAFT', 'ISSUED'));

UPDATE "SalesOrder" o SET "commercialId" = CASE
    WHEN p."commercialId" IS NULL OR (o."paymentStatus" <> 'PAID' AND o.status <> 'CANCELLED')
    THEN coalesce(k."commercialId", p."commercialId") ELSE p."commercialId" END
FROM "SalesOrder" source
JOIN "Customer" k ON k.id = source."customerId"
LEFT JOIN "Proforma" p ON p.id = source."proformaId"
WHERE source.id = o.id;

UPDATE "Proforma" p SET "commercialId" = o."commercialId" FROM "SalesOrder" o
WHERE o."proformaId" = p.id AND o.status <> 'CANCELLED' AND o."commercialId" IS DISTINCT FROM p."commercialId";

UPDATE "Invoice" i SET "commercialId" = o."commercialId" FROM "SalesOrder" o
WHERE o.id = i."orderId" AND o."commercialId" IS NOT NULL;
