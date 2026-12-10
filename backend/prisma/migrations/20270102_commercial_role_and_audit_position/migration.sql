-- Rôle commercial : gère les ventes et consulte le stock de tous les magasins.
INSERT INTO "Permission" ("id", "code", "description")
SELECT gen_random_uuid(), code, code
FROM unnest(ARRAY['sales.read', 'sales.manage', 'stores.read', 'products.read', 'inventory.read']) AS code
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "Role" ("id", "code", "name")
VALUES (gen_random_uuid(), 'COMMERCIAL', 'Commercial')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "Role" r
CROSS JOIN "Permission" p
WHERE r."code" = 'COMMERCIAL'
  AND p."code" IN ('sales.read', 'sales.manage', 'stores.read', 'products.read', 'inventory.read')
ON CONFLICT DO NOTHING;

-- Position de la personne au moment de l'action (déclarée par son navigateur).
ALTER TABLE "AuditLog"
  ADD COLUMN "latitude" DOUBLE PRECISION,
  ADD COLUMN "longitude" DOUBLE PRECISION,
  ADD COLUMN "positionAccuracy" DOUBLE PRECISION;

-- L'application dépose « latitude;longitude;précision » dans la transaction ;
-- chaque écriture de journal faite par une personne la reprend.
CREATE FUNCTION stamp_audit_position() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parts text[];
BEGIN
  IF NEW."actorId" IS NULL THEN
    RETURN NEW;
  END IF;
  parts := string_to_array(NULLIF(current_setting('dsolar.client_position', true), ''), ';');
  IF array_length(parts, 1) = 3 THEN
    NEW."latitude" := parts[1]::double precision;
    NEW."longitude" := parts[2]::double precision;
    NEW."positionAccuracy" := parts[3]::double precision;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER audit_log_position BEFORE INSERT ON "AuditLog"
FOR EACH ROW EXECUTE FUNCTION stamp_audit_position();
