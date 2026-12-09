-- CreateIndex
CREATE INDEX "analysis_issues_project_id_fingerprint_idx" ON "analysis_issues"("project_id", "fingerprint");
