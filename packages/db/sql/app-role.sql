-- Application database role. Run once per environment as the owner of the tables, after
-- `prisma migrate deploy`. The application must connect as a role like this one: a superuser or
-- a BYPASSRLS role, or the owner of the tables, skips row-level security entirely.
--
-- Then give it a login and a password, outside version control:
--   ALTER ROLE cdr_app LOGIN PASSWORD '<generated secret>';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cdr_app') THEN
    CREATE ROLE cdr_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO cdr_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cdr_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cdr_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cdr_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO cdr_app;
-- Migrations keep running as the owner; the application role never needs DDL.
REVOKE CREATE ON SCHEMA public FROM cdr_app;
