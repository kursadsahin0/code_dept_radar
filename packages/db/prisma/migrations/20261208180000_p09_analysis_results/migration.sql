-- P09: analysis results and issue explorer.

-- AlterTable
ALTER TABLE "analysis_issues" ADD COLUMN     "language" TEXT;

-- AlterTable
ALTER TABLE "analysis_rule_runs" ADD COLUMN     "severity_override" "Severity",
ADD COLUMN     "thresholds" JSONB;

-- The language of an existing issue is that of its file in the same analysis.
UPDATE "analysis_issues" AS i SET "language" = f."language"
FROM "analysis_files" AS f
WHERE f."analysis_id" = i."analysis_id" AND f."file_path" = i."file_path" AND f."language" IS NOT NULL;

-- CreateIndex
CREATE INDEX "analysis_issues_analysis_id_severity_confidence_score_idx" ON "analysis_issues"("analysis_id", "severity", "confidence_score");

-- CreateIndex
CREATE INDEX "analysis_issues_analysis_id_file_path_idx" ON "analysis_issues"("analysis_id", "file_path");
