-- Runs once, when the PostgreSQL volume is first created (docker-entrypoint-initdb.d).
-- The development database is created by POSTGRES_DB in docker-compose.yml; the integration
-- test suite needs its own database because it is wiped between tests.
CREATE DATABASE code_debt_radar_test OWNER cdr;
