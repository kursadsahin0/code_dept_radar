-- CreateEnum
CREATE TYPE "GitConnectionStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REVOKED');

-- CreateEnum
CREATE TYPE "RepositorySyncStatus" AS ENUM ('NOT_SYNCED', 'SYNCING', 'SYNCED', 'FAILED');

-- CreateEnum
CREATE TYPE "RepositoryVisibility" AS ENUM ('PUBLIC', 'PRIVATE', 'INTERNAL');

-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- DropIndex
DROP INDEX "projects_repository_id_idx";

-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "analysis_branch" TEXT,
ADD COLUMN     "ignored_paths" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "status" "ProjectStatus" NOT NULL DEFAULT 'ACTIVE';

-- Backfill: status mirrors archived_at.
UPDATE "projects" SET "status" = 'ARCHIVED' WHERE "archived_at" IS NOT NULL;

-- A repository now belongs to at most one project: keep the oldest link, clear the others.
UPDATE "projects" p SET "repository_id" = NULL
WHERE p."repository_id" IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "projects" o
    WHERE o."repository_id" = p."repository_id"
      AND (o."created_at" < p."created_at" OR (o."created_at" = p."created_at" AND o."id" < p."id"))
  );

-- AlterTable (hand-edited: owner/name/visibility are backfilled from existing rows before the
-- NOT NULL constraints are applied and before is_private is dropped)
ALTER TABLE "repositories"
ADD COLUMN     "access_revoked_at" TIMESTAMPTZ(3),
ADD COLUMN     "connection_id" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "external_id" TEXT,
ADD COLUMN     "last_synced_at" TIMESTAMPTZ(3),
ADD COLUMN     "name" TEXT,
ADD COLUMN     "owner" TEXT,
ADD COLUMN     "primary_language" TEXT,
ADD COLUMN     "sync_error" TEXT,
ADD COLUMN     "sync_status" "RepositorySyncStatus" NOT NULL DEFAULT 'NOT_SYNCED',
ADD COLUMN     "visibility" "RepositoryVisibility" NOT NULL DEFAULT 'PRIVATE';

UPDATE "repositories" SET
  "owner" = CASE WHEN position('/' in "full_name") > 0 THEN split_part("full_name", '/', 1) ELSE '' END,
  "name" = CASE WHEN position('/' in "full_name") > 0 THEN substring("full_name" from position('/' in "full_name") + 1) ELSE "full_name" END,
  "visibility" = CASE WHEN "is_private" THEN 'PRIVATE'::"RepositoryVisibility" ELSE 'PUBLIC'::"RepositoryVisibility" END;

ALTER TABLE "repositories"
ALTER COLUMN "name" SET NOT NULL,
ALTER COLUMN "owner" SET NOT NULL,
DROP COLUMN "is_private";

-- CreateTable
CREATE TABLE "github_connections" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "installation_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "account_login" TEXT NOT NULL,
    "account_type" TEXT NOT NULL,
    "repository_selection" TEXT NOT NULL DEFAULT 'selected',
    "status" "GitConnectionStatus" NOT NULL DEFAULT 'ACTIVE',
    "token_ciphertext" TEXT,
    "token_expires_at" TIMESTAMPTZ(3),
    "connected_by_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "github_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_deliveries" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(3),

    CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "github_connections_installation_id_key" ON "github_connections"("installation_id");

-- CreateIndex
CREATE INDEX "github_connections_organization_id_idx" ON "github_connections"("organization_id");

-- CreateIndex
CREATE INDEX "webhook_deliveries_provider_received_at_idx" ON "webhook_deliveries"("provider", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "projects_repository_id_key" ON "projects"("repository_id");

-- CreateIndex
CREATE UNIQUE INDEX "repositories_connection_id_external_id_key" ON "repositories"("connection_id", "external_id");

-- AddForeignKey
ALTER TABLE "github_connections" ADD CONSTRAINT "github_connections_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_connections" ADD CONSTRAINT "github_connections_connected_by_id_fkey" FOREIGN KEY ("connected_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repositories" ADD CONSTRAINT "repositories_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "github_connections"("id") ON DELETE SET NULL ON UPDATE CASCADE;
