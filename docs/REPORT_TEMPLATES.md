# Report templates

Every statement in a report is a fixed sentence filled with stored numbers (`apps/web/src/modules/reports/compose.ts`). A value that is missing is shown as "—" or the statement says the data is missing; nothing is estimated or predicted. The score has no rating bands, so none are printed.

## Analysis report
Overview (score, unresolved, critical + high, estimated effort) · issues by severity (bars) · by category (bars) · code metrics (files, lines, functions, complexity, languages) · files with the most issues and most complex functions · main findings (15 most severe matching issues) · recommendations.

Recommendations, in this order when they apply: fix critical issues; plan high issues; the category with the most score points; the file with the most issues; split the most complex function when complexity > 15; otherwise "nothing needs attention".

## Executive summary (plain language, PDF only)
Code health (score explained in one sentence) · technical debt today (what debt means, open problems, effort) · critical risk areas (critical count, top 5 files) · what to fix first · change over time (range insights, or "needs two analyses") · recommended actions.

## Technical debt report
Overview with filters stated · every matching issue as a record: severity, category, confidence, status, location (`path:line–line`), rule (name, id, version), estimated effort, description, why it matters (rule description), suggested fix. The PDF lists the 300 most severe; CSV/JSON list all.

## Historical analytics report
Score per analysis (one line per methodology version; versions are never connected) · unresolved issues by severity (stacked) with rule-change notes · new vs gone issues and manual changes kept apart · complexity per analysis with parser-change notes · hotspots with moves · remaining effort.

## Remediation progress report
Status totals (detected, open, acknowledged, resolved, ignored, resolution rate = marked resolved ÷ detected) · progress over time (effort removed, new effort, issues gone from code) · priority open issues · assessment. "Resolved" by a user and "gone from the code" are always reported separately.

## Comparison report
Compared analyses (number, date, branch, commit, methodology) · score — only when both are scored with the same methodology; otherwise the mismatch is stated · new and resolved issues · severity changes · complexity metrics · assessment. Rules that ran differently are left out and their count is stated.

## Formats
- **PDF:** the document above.
- **CSV:** one table per file — `SUMMARY` (section, metric, value), `FILE_METRICS`, `ISSUES`, `TRENDS`, `PROGRESS`; English snake_case headers.
- **JSON** (`schemaVersion` `1.0`): `schemaVersion, report{id,title,type,requestedAt,parameters}, project{id,name,repository}, analysis, summary, issues[], fileMetrics[], history, comparison, generatedAt`. Keys are always present (null/empty when a type has no such part). Fields are only added within a major version.
