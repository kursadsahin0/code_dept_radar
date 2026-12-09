-- P08: technical debt detection.

-- AlterEnum
ALTER TYPE "AnalysisStatus" ADD VALUE 'DETECTING_DEBT' BEFORE 'PERSISTING';

-- CreateEnum
CREATE TYPE "IssueCertainty" AS ENUM ('DEFINITE', 'POTENTIAL');

-- CreateEnum
CREATE TYPE "IssueEventType" AS ENUM ('DETECTED', 'REAPPEARED', 'DISAPPEARED', 'STATUS_CHANGED');

-- CreateEnum
CREATE TYPE "DebtScoreStatus" AS ENUM ('OK', 'INSUFFICIENT_DATA');

-- CreateEnum
CREATE TYPE "RuleRunStatus" AS ENUM ('COMPLETED', 'FAILED', 'DISABLED');

-- AlterTable
ALTER TABLE "analysis_issues" ADD COLUMN     "certainty" "IssueCertainty" NOT NULL DEFAULT 'DEFINITE',
ADD COLUMN     "confidence_score" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "evidence" JSONB,
ADD COLUMN     "first_detected_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "rule_version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "scope_line" INTEGER,
ADD COLUMN     "status_changed_at" TIMESTAMPTZ(3),
ADD COLUMN     "status_changed_by_id" TEXT,
ADD COLUMN     "status_note" TEXT,
ADD COLUMN     "symbol_name" TEXT;

-- Issues recorded before this migration only have a confidence band: the score takes the band's
-- representative value, and the first detection is the oldest row of the same fingerprint.
UPDATE "analysis_issues" SET "confidence_score" = CASE "confidence" WHEN 'HIGH' THEN 100 WHEN 'MEDIUM' THEN 70 ELSE 40 END;
UPDATE "analysis_issues" AS i SET "first_detected_at" = f."first_at"
FROM (SELECT "project_id", "fingerprint", MIN("created_at") AS "first_at" FROM "analysis_issues" GROUP BY "project_id", "fingerprint") AS f
WHERE f."project_id" = i."project_id" AND f."fingerprint" = i."fingerprint";

-- CreateTable
CREATE TABLE "issue_events" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "analysis_id" TEXT,
    "type" "IssueEventType" NOT NULL,
    "from_status" "IssueStatus",
    "to_status" "IssueStatus",
    "actor_id" TEXT,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "issue_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "debt_scores" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "analysis_id" TEXT NOT NULL,
    "status" "DebtScoreStatus" NOT NULL,
    "score" INTEGER,
    "confidence" INTEGER NOT NULL,
    "methodology_version" INTEGER NOT NULL,
    "insufficient_reason" TEXT,
    "total_issues" INTEGER NOT NULL,
    "critical_count" INTEGER NOT NULL,
    "high_count" INTEGER NOT NULL,
    "medium_count" INTEGER NOT NULL,
    "low_count" INTEGER NOT NULL,
    "info_count" INTEGER NOT NULL,
    "weighted_points" DOUBLE PRECISION NOT NULL,
    "lines_of_code" INTEGER NOT NULL,
    "affected_files" INTEGER NOT NULL,
    "affected_functions" INTEGER NOT NULL,
    "estimated_effort_minutes" INTEGER NOT NULL,
    "categories" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "debt_scores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "debt_rule_configurations" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "rule_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "thresholds" JSONB NOT NULL DEFAULT '{}',
    "severity_override" "Severity",
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "debt_rule_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analysis_rule_runs" (
    "id" TEXT NOT NULL,
    "analysis_id" TEXT NOT NULL,
    "rule_id" TEXT NOT NULL,
    "rule_version" INTEGER NOT NULL,
    "status" "RuleRunStatus" NOT NULL,
    "issues" INTEGER NOT NULL DEFAULT 0,
    "suppressed" INTEGER NOT NULL DEFAULT 0,
    "dropped" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,

    CONSTRAINT "analysis_rule_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "issue_events_project_id_fingerprint_created_at_idx" ON "issue_events"("project_id", "fingerprint", "created_at");

-- CreateIndex
CREATE INDEX "issue_events_organization_id_idx" ON "issue_events"("organization_id");

-- CreateIndex
CREATE INDEX "issue_events_analysis_id_idx" ON "issue_events"("analysis_id");

-- CreateIndex
CREATE UNIQUE INDEX "debt_scores_analysis_id_key" ON "debt_scores"("analysis_id");

-- CreateIndex
CREATE INDEX "debt_scores_organization_id_project_id_idx" ON "debt_scores"("organization_id", "project_id");

-- CreateIndex
CREATE UNIQUE INDEX "debt_rule_configurations_project_id_rule_id_key" ON "debt_rule_configurations"("project_id", "rule_id");

-- CreateIndex
CREATE INDEX "debt_rule_configurations_organization_id_idx" ON "debt_rule_configurations"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "analysis_rule_runs_analysis_id_rule_id_key" ON "analysis_rule_runs"("analysis_id", "rule_id");

-- AddForeignKey
ALTER TABLE "analysis_issues" ADD CONSTRAINT "analysis_issues_status_changed_by_id_fkey" FOREIGN KEY ("status_changed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_events" ADD CONSTRAINT "issue_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_events" ADD CONSTRAINT "issue_events_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_events" ADD CONSTRAINT "issue_events_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "analyses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_events" ADD CONSTRAINT "issue_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_scores" ADD CONSTRAINT "debt_scores_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_scores" ADD CONSTRAINT "debt_scores_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_scores" ADD CONSTRAINT "debt_scores_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_rule_configurations" ADD CONSTRAINT "debt_rule_configurations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_rule_configurations" ADD CONSTRAINT "debt_rule_configurations_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_rule_runs" ADD CONSTRAINT "analysis_rule_runs_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
