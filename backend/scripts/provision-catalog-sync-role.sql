\set ON_ERROR_STOP on
-- Run as the schema owner on the exact database branch used by the Render cron.
-- The login must be dedicated to this catalogue publisher; no password is handled here.
BEGIN;
SELECT set_config('dsolar.catalog_sync_role', :'sync_role', true);

DO $$
DECLARE
  sync_role name := current_setting('dsolar.catalog_sync_role');
  account pg_roles%ROWTYPE;
  relation record;
  readable_tables text[] := ARRAY[
    'Category', 'CompanySettings', 'ImageAsset', 'Product', 'ProductPrice',
    'Store', 'StoreStock', 'TaxRegime'
  ];
BEGIN
  SELECT * INTO account FROM pg_roles WHERE rolname = sync_role;
  IF NOT FOUND OR NOT account.rolcanlogin OR sync_role = current_user THEN
    RAISE EXCEPTION 'A distinct existing catalogue-sync login is required';
  END IF;
  IF account.rolsuper OR account.rolcreaterole OR account.rolcreatedb
     OR account.rolreplication OR account.rolbypassrls
     OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member = account.oid) THEN
    RAISE EXCEPTION 'Catalogue-sync login has elevated attributes or role memberships';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_database WHERE datname = current_database() AND datdba = account.oid)
    OR EXISTS (SELECT 1 FROM pg_namespace WHERE nspowner = account.oid)
    OR EXISTS (SELECT 1 FROM pg_class WHERE relowner = account.oid)
    OR EXISTS (SELECT 1 FROM pg_proc WHERE proowner = account.oid)
    OR EXISTS (SELECT 1 FROM pg_type WHERE typowner = account.oid) THEN
    RAISE EXCEPTION 'Catalogue-sync login owns database objects';
  END IF;

  EXECUTE format('REVOKE ALL PRIVILEGES ON DATABASE %I FROM %I', current_database(), sync_role);
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), sync_role);
  EXECUTE format('REVOKE ALL PRIVILEGES ON SCHEMA public FROM %I', sync_role);
  EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', sync_role);
  EXECUTE format('REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM %I', sync_role);
  EXECUTE format('REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM %I', sync_role);
  EXECUTE format('REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM %I', sync_role);

  EXECUTE format(
    'GRANT SELECT ON TABLE public."Category", public."CompanySettings", public."ImageAsset", public."Product", public."ProductPrice", public."Store", public."StoreStock", public."TaxRegime" TO %I',
    sync_role
  );
  EXECUTE format('GRANT SELECT, INSERT ON TABLE public."AuditLog" TO %I', sync_role);

  FOR relation IN
    SELECT c.oid, c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
  LOOP
    IF relation.relname = ANY(readable_tables) THEN
      IF NOT has_table_privilege(sync_role, relation.oid, 'SELECT')
        OR has_table_privilege(sync_role, relation.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
        RAISE EXCEPTION 'Unexpected catalogue-sync privileges on %', relation.relname;
      END IF;
    ELSIF relation.relname = 'AuditLog' THEN
      IF NOT has_table_privilege(sync_role, relation.oid, 'SELECT, INSERT')
        OR has_table_privilege(sync_role, relation.oid, 'UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
        RAISE EXCEPTION 'Unexpected catalogue-sync privileges on AuditLog';
      END IF;
    ELSIF has_table_privilege(sync_role, relation.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
      RAISE EXCEPTION 'Unexpected catalogue-sync access to %', relation.relname;
    END IF;
  END LOOP;
END $$;

COMMIT;
