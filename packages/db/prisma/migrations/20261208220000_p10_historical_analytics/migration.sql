-- DropIndex
DROP INDEX "issue_events_analysis_id_idx";

-- CreateTable
CREATE TABLE "analysis_trend_snapshots" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "analysis_id" TEXT NOT NULL,
    "snapshot_version" INTEGER NOT NULL,
    "branch" TEXT,
    "snapshot_date" TIMESTAMPTZ(3) NOT NULL,
    "previous_analysis_id" TEXT,
    "score_status" "DebtScoreStatus" NOT NULL,
    "technical_debt_score" INTEGER,
    "methodology_version" INTEGER NOT NULL,
    "rules_signature" TEXT NOT NULL,
    "parser_signature" TEXT NOT NULL,
    "excluded_rules" INTEGER NOT NULL DEFAULT 0,
    "total_issues" INTEGER NOT NULL,
    "open_issues" INTEGER NOT NULL,
    "acknowledged_issues" INTEGER NOT NULL,
    "resolved_issues" INTEGER NOT NULL,
    "ignored_issues" INTEGER NOT NULL,
    "critical_issues" INTEGER NOT NULL,
    "high_issues" INTEGER NOT NULL,
    "medium_issues" INTEGER NOT NULL,
    "low_issues" INTEGER NOT NULL,
    "info_issues" INTEGER NOT NULL,
    "new_issues" INTEGER,
    "reappeared_issues" INTEGER,
    "persistent_issues" INTEGER,
    "disappeared_issues" INTEGER,
    "unverified_gone_issues" INTEGER,
    "manually_resolved" INTEGER NOT NULL DEFAULT 0,
    "manually_ignored" INTEGER NOT NULL DEFAULT 0,
    "manually_reopened" INTEGER NOT NULL DEFAULT 0,
    "estimated_effort_minutes" INTEGER NOT NULL,
    "detected_effort_minutes" INTEGER NOT NULL,
    "new_effort_minutes" INTEGER,
    "removed_effort_minutes" INTEGER,
    "total_files" INTEGER NOT NULL,
    "analyzed_files" INTEGER NOT NULL,
    "total_lines" INTEGER NOT NULL,
    "code_lines" INTEGER NOT NULL,
    "function_count" INTEGER NOT NULL,
    "functions_measured" INTEGER NOT NULL,
    "average_complexity" DOUBLE PRECISION,
    "maximum_complexity" INTEGER,
    "average_function_length" DOUBLE PRECISION,
    "high_complexity_functions" INTEGER NOT NULL,
    "large_files" INTEGER NOT NULL,
    "deep_nesting_files" INTEGER NOT NULL,
    "languages" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "analysis_trend_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "analysis_trend_snapshots_analysis_id_key" ON "analysis_trend_snapshots"("analysis_id");

-- CreateIndex
CREATE INDEX "analysis_trend_snapshots_organization_id_project_id_branch__idx" ON "analysis_trend_snapshots"("organization_id", "project_id", "branch", "snapshot_date");

-- CreateIndex
CREATE INDEX "analyses_project_id_branch_finished_at_idx" ON "analyses"("project_id", "branch", "finished_at");

-- CreateIndex
CREATE INDEX "issue_events_analysis_id_type_idx" ON "issue_events"("analysis_id", "type");

-- AddForeignKey
ALTER TABLE "analysis_trend_snapshots" ADD CONSTRAINT "analysis_trend_snapshots_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_trend_snapshots" ADD CONSTRAINT "analysis_trend_snapshots_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_trend_snapshots" ADD CONSTRAINT "analysis_trend_snapshots_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

