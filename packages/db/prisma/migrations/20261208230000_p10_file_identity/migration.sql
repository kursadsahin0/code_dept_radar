-- AlterTable
ALTER TABLE "analysis_files" ADD COLUMN     "content_hash" TEXT,
ADD COLUMN     "high_complexity_functions" INTEGER,
ADD COLUMN     "structure_hash" TEXT,
ADD COLUMN     "total_function_length" INTEGER;

-- CreateIndex
CREATE INDEX "analysis_files_analysis_id_content_hash_idx" ON "analysis_files"("analysis_id", "content_hash");

-- CreateIndex
CREATE INDEX "analysis_files_analysis_id_structure_hash_idx" ON "analysis_files"("analysis_id", "structure_hash");

