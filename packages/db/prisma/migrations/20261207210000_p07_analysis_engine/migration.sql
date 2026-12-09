-- CreateEnum
CREATE TYPE "AnalysisJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FileParserStatus" AS ENUM ('PARSED', 'SKIPPED', 'FAILED');

-- AlterEnum
BEGIN;
CREATE TYPE "AnalysisStatus_new" AS ENUM ('PENDING', 'QUEUED', 'FETCHING', 'DISCOVERING_FILES', 'DETECTING_LANGUAGES', 'PARSING', 'COLLECTING_METRICS', 'PERSISTING', 'COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT');
ALTER TABLE "public"."analyses" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "analyses" ALTER COLUMN "status" TYPE "AnalysisStatus_new" USING (
  -- The old coarse phases map onto the closest new stage.
  CASE "status"::text WHEN 'ANALYZING' THEN 'PARSING' WHEN 'INGESTING' THEN 'PERSISTING' ELSE "status"::text END::"AnalysisStatus_new"
);
ALTER TYPE "AnalysisStatus" RENAME TO "AnalysisStatus_old";
ALTER TYPE "AnalysisStatus_new" RENAME TO "AnalysisStatus";
DROP TYPE "public"."AnalysisStatus_old";
ALTER TABLE "analyses" ALTER COLUMN "status" SET DEFAULT 'PENDING';
COMMIT;

-- AlterTable
ALTER TABLE "analyses" ADD COLUMN     "cancel_requested_at" TIMESTAMPTZ(3),
ADD COLUMN     "debt_evaluated_at" TIMESTAMPTZ(3),
ADD COLUMN     "duration_ms" INTEGER,
ADD COLUMN     "error_code" TEXT,
ADD COLUMN     "failed_files" INTEGER,
ADD COLUMN     "repository_full_name" TEXT,
ADD COLUMN     "repository_id" TEXT,
ADD COLUMN     "retry_of_id" TEXT,
ADD COLUMN     "skipped_files" INTEGER,
ADD COLUMN     "total_files" INTEGER,
ALTER COLUMN "status" SET DEFAULT 'PENDING';

-- Analyses completed before this migration were recorded together with their findings.
UPDATE "analyses" SET "debt_evaluated_at" = "finished_at" WHERE "status" = 'COMPLETED' AND "finished_at" IS NOT NULL;

-- CreateTable
CREATE TABLE "analysis_jobs" (
    "id" TEXT NOT NULL,
    "analysis_id" TEXT NOT NULL,
    "status" "AnalysisJobStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "run_after" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_at" TIMESTAMPTZ(3),
    "locked_by" TEXT,
    "started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "analysis_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analysis_files" (
    "id" TEXT NOT NULL,
    "analysis_id" TEXT NOT NULL,
    "file_path" TEXT NOT NULL,
    "language" TEXT,
    "parser_status" "FileParserStatus" NOT NULL,
    "skip_reason" TEXT,
    "parser" TEXT,
    "file_size" INTEGER NOT NULL,
    "total_lines" INTEGER,
    "code_lines" INTEGER,
    "comment_lines" INTEGER,
    "blank_lines" INTEGER,
    "function_count" INTEGER,
    "class_count" INTEGER,
    "import_count" INTEGER,
    "export_count" INTEGER,
    "total_complexity" INTEGER,
    "max_complexity" INTEGER,
    "average_complexity" DOUBLE PRECISION,
    "max_function_length" INTEGER,
    "max_nesting_depth" INTEGER,
    "max_parameter_count" INTEGER,
    "functions" JSONB,
    "error_message" TEXT,

    CONSTRAINT "analysis_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analysis_summaries" (
    "analysis_id" TEXT NOT NULL,
    "total_lines" INTEGER NOT NULL,
    "code_lines" INTEGER NOT NULL,
    "comment_lines" INTEGER NOT NULL,
    "blank_lines" INTEGER NOT NULL,
    "function_count" INTEGER NOT NULL,
    "class_count" INTEGER NOT NULL,
    "import_count" INTEGER NOT NULL,
    "export_count" INTEGER NOT NULL,
    "average_complexity" DOUBLE PRECISION,
    "max_complexity" INTEGER,
    "max_function_length" INTEGER,
    "max_nesting_depth" INTEGER,
    "max_parameter_count" INTEGER,
    "languages" JSONB NOT NULL,
    "skip_reasons" JSONB NOT NULL,
    "unrecorded_skips" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analysis_summaries_pkey" PRIMARY KEY ("analysis_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "analysis_jobs_analysis_id_key" ON "analysis_jobs"("analysis_id");

-- CreateIndex
CREATE INDEX "analysis_jobs_status_run_after_idx" ON "analysis_jobs"("status", "run_after");

-- CreateIndex
CREATE INDEX "analysis_files_analysis_id_parser_status_idx" ON "analysis_files"("analysis_id", "parser_status");

-- CreateIndex
CREATE UNIQUE INDEX "analysis_files_analysis_id_file_path_key" ON "analysis_files"("analysis_id", "file_path");

-- CreateIndex
CREATE INDEX "analyses_repository_id_idx" ON "analyses"("repository_id");

-- CreateIndex
CREATE INDEX "analyses_retry_of_id_idx" ON "analyses"("retry_of_id");

-- AddForeignKey
ALTER TABLE "analyses" ADD CONSTRAINT "analyses_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analyses" ADD CONSTRAINT "analyses_retry_of_id_fkey" FOREIGN KEY ("retry_of_id") REFERENCES "analyses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_jobs" ADD CONSTRAINT "analysis_jobs_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_files" ADD CONSTRAINT "analysis_files_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_summaries" ADD CONSTRAINT "analysis_summaries_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
