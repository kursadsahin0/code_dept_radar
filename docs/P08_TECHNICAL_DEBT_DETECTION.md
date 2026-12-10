# P08 — Technical Debt Detection Engine

What this phase added: rule-based detection of technical debt on top of the P07 analysis pipeline, with issues, severity, confidence, remediation guidance, effort estimates, a debt score, issue lifecycle and an API.

Companion documents: [DEBT_RULES](DEBT_RULES.md) · [SEVERITY_METHODOLOGY](SEVERITY_METHODOLOGY.md) · [DEBT_SCORE_METHODOLOGY](DEBT_SCORE_METHODOLOGY.md) · [ISSUE_LIFECYCLE](ISSUE_LIFECYCLE.md)

**Not in this phase:** the analysis-results user interface — added in P09, see [P09_ANALYSIS_RESULTS.md](P09_ANALYSIS_RESULTS.md). Existing pages only had statements corrected that had become false. No AI is used anywhere, no code is modified, and no finding is a security finding.

## What existed, and what that meant

P07 parses TypeScript, JavaScript and Vue scripts with the TypeScript compiler and stores **metrics only** — the syntax tree is discarded after each file, and only the 50 most complex functions per file are kept. Detection therefore could not run later from the database. The design that follows from this:

- The parser emits language-neutral **facts** (`SourceFacts`) in the same pass that measures the file: every function with its metrics and body signature, classes, conditions, numeric literals, comment markers, unused imports and locals, unreachable statements.
- Rules read facts. They never see source text and never touch a syntax tree, so a rule cannot execute, import or leak repository code.
- Detection runs in the worker while each file is in memory. Facts are not stored.

## Architecture

```
packages/analysis-engine/src/
  parsers/ecma-facts.ts     syntax tree → SourceFacts
  debt/
    types.ts                rule, finding, issue and report types
    registry.ts             Rule Registry — DEBT_RULES, settings resolution
    rules/*.ts              15 debt rules, one module each; security.ts holds the 9 security rules
    detector.ts             Debt Detection Engine + Rule Executor + Duplicate Issue Detector
    severity.ts             Severity Calculator
    confidence.ts           Confidence Calculator
    effort.ts               effort estimate, overlap handling
    fingerprint.ts          issue identity
    score.ts                Debt Aggregator + Debt Score Calculator   (also exported as @cdr/analysis-engine/debt-score)

apps/web/src/
  server/analysis/debt.ts          persistence, status carry-over, history
  server/analysis/orchestrator.ts  DETECTING_DEBT stage
  modules/issues/                  list, detail, status changes
  modules/debt/                    debt score, rule configuration
  server/api.ts                    route boundary: session, origin, input, errors
  app/api/…                        route handlers
```

| Spec component | Where |
|---|---|
| Debt Detection Engine, Rule Executor | `createDebtDetector` in `detector.ts` |
| Rule Registry | `registry.ts` |
| Issue Classifier | each rule's `category` and `certainty`; mapped to the `IssueCategory` enum |
| Severity / Confidence Calculator | `severity.ts`, `confidence.ts` |
| Remediation Generator | each rule's `remediation` steps, joined by the detector — fixed text, no generation |
| Duplicate Issue Detector | `SUPPRESSIONS` in `detector.ts`, plus fingerprint de-duplication on write |
| Debt Aggregator, Debt Score Calculator | `computeDebtScore` in `score.ts` |

**Determinism.** Findings are sorted by path, line and rule before ordinals and fingerprints are assigned, so the report is identical whatever order the files arrive in. Nothing uses time, randomness or iteration order of unsorted data.

**A rule cannot stop an analysis.** Each rule runs in its own `try`. A rule that throws is switched off for the rest of the analysis, its findings are discarded, and it is recorded as `FAILED` with the error message; the other rules continue. If the detector itself fails, the analysis still completes: every rule is recorded as failed and the score is `INSUFFICIENT_DATA`. `analysis_rule_runs` holds, per analysis and rule: version, status (`COMPLETED`, `FAILED`, `DISABLED`), issues, suppressed and dropped counts.

**Overlap between rules.** A broader finding makes a narrower one redundant: god class suppresses large class for the same class; a reported class spanning ≥ 80% of its file suppresses large file; a high-complexity function suppresses complex-condition issues inside it. Suppressed findings are counted per rule.

**Bounds.** At most 1,000 facts of each kind per file and 2,000 issues per rule per analysis (the most severe are kept; the rest are counted as dropped).

## Pipeline

```
… → PARSING → COLLECTING_METRICS → DETECTING_DEBT → PERSISTING → COMPLETED
```

`DETECTING_DEBT` is a new analysis status. File rules run during `PARSING`, as each file is read; repository rules (duplicates), suppression and rating happen in `DETECTING_DEBT`. In `PERSISTING`, one transaction writes the summary, issues, events, rule runs and score and completes the analysis — an analysis is never visible with part of its findings. It sets `debt_evaluated_at`, `health_score` (the debt score, or null), and `debt_minutes` (estimated effort). `rating` stays null: no rating scale is defined.

A retried analysis clears its debt results with its other results.

## Data model

Migration `20261208100000_p08_debt_detection` (additive; no existing column changed or removed).

- **`analysis_issues`** (existing, extended): `rule_version`, `confidence_score` (0–100; the existing `confidence` enum now holds its band), `certainty`, `symbol_name`, `scope_line`, `evidence` (JSON), `first_detected_at`, `status_changed_at`, `status_changed_by_id`, `status_note`. Existing columns are reused: `suggestion` = remediation, `effort_minutes` = estimated effort. Rows from before the migration get a confidence score from their band (100 / 70 / 40).
- **`debt_scores`** (new): one row per analysis — status, score, confidence, methodology version, counts, points, code lines, affected files and functions, estimated effort, per-category breakdown, insufficient-data reason.
- **`debt_rule_configurations`** (new): per project and rule — enabled, threshold overrides, severity override. Unique on `(project_id, rule_id)`.
- **`analysis_rule_runs`** (new): which rules ran in an analysis, and how.
- **`issue_events`** (new): issue history across analyses.
- Enums: `AnalysisStatus` + `DETECTING_DEBT`; new `IssueCertainty`, `IssueEventType`, `DebtScoreStatus`, `RuleRunStatus`.

Every new table that holds tenant data carries `organization_id`; all cascade from their project or analysis.

## Rule configuration

Thresholds are defined once, in each rule (`thresholds: { key: { default, min, max, unit, description } }`), and resolved centrally (`resolveRuleSettings`). A project can, per rule: disable it, override thresholds within their range, and fix its severity. Only overrides are stored — a rule without a row runs with its defaults, and a change back to the defaults deletes the row. Changes apply from the next analysis; past analyses are not rewritten.

The defaults are a starting configuration, not universal standards.

## API

JSON route handlers. All require a session; the organization and role come from the session, never from the request. Resources of another organization answer `404`, the same as missing ones.

| Method and path | Purpose | Permission |
|---|---|---|
| `GET /api/analyses/{analysisId}/issues` | List issues. Query: `severity`, `status`, `category` (repeatable), `ruleId`, `path`, `page`, `pageSize` (≤ 200). | `project:read` |
| `GET /api/issues/{issueId}` | Issue detail: evidence, remediation, estimated effort, rule, history. | `project:read` |
| `PATCH /api/issues/{issueId}` | Change status: `{ status, note? }`. | `issue:triage` |
| `POST /api/issues/{issueId}/acknowledge` | `{ note? }` | `issue:triage` |
| `POST /api/issues/{issueId}/ignore` | `{ reason?: "WONT_FIX" \| "FALSE_POSITIVE", note? }` | `issue:triage` |
| `GET /api/analyses/{analysisId}/debt-score` | Recorded and current score, rule runs. | `project:read` |
| `GET /api/projects/{projectId}/debt-rules` | Every rule with the project's effective settings. | `project:read` |
| `PATCH /api/projects/{projectId}/debt-rules` | Change one rule: `{ ruleId, enabled?, thresholds?, severityOverride? }`. | `debt-rules:manage` |

`issue:triage`: owner, admin, member. `debt-rules:manage`: owner, admin.

Status codes: `200`, `400` (invalid input), `401` (no session), `403` (not permitted, or wrong origin), `404`, `409` (status change not allowed). Responses are `no-store`.

State-changing requests must carry an `Origin` equal to the application's own origin and a JSON content type, bodies are limited to 16 KB, and all input is validated with Zod — unknown filter values, statuses, thresholds and rule ids are rejected, not ignored. The same operations are available to the application's own pages as server actions (`updateIssueStatusAction`, `updateRuleConfigurationAction`).

## Tests

`apps/web/tests/` — run with `npm run test`. The suite has 265 tests in 15 files; 62 are new in this phase (38 engine, 19 pipeline and lifecycle, 5 API), and two P07 tests were updated because analyses now produce debt results.

| File | Covers |
|---|---|
| `debt-engine.test.ts` | Every rule: reported, not reported, exactly at the threshold, syntax-error file, unsupported language. Registry, determinism, fingerprints, suppression, settings, failing rule, caps. Severity, confidence, effort. Scoring: small and large project, no issues, only low, many critical, confidence differences, insufficient data. |
| `debt.test.ts` | Pipeline end to end; insufficient data; coverage; rule configuration. Lifecycle: acknowledge, ignore, resolve, reopen; carry-over; disappearing and reappearing issues; duplicate fingerprint. Organization isolation, permissions. |
| `debt-api.test.ts` | Route handlers with real sessions: authentication, origin check, input validation, isolation, roles. |

## Known limits

- **Languages:** TypeScript, JavaScript and Vue `<script>` blocks only. Everything else is counted, never checked.
- **No type information.** Rules that would need it are not implemented ([DEBT_RULES § Not implemented](DEBT_RULES.md#not-implemented)); the two name-based rules say so in their confidence.
- **Single-file view.** Apart from duplicate functions, no rule looks across files: no unused exports, no dependency cycles, no afferent coupling.
- **Duplicates:** whole functions that are identical up to local names and literals. No fragments, no near-duplicates.
- **Vue templates are not read**; unused-import and unused-variable rules do not run on Vue files.
- **Past analyses cannot be re-evaluated:** facts are not stored, so new or changed rules apply from the next analysis.
- **No rename detection:** a moved or renamed function is a new issue.
- **The recorded score is a snapshot**; the current score is computed on request.
- The results UI for issues, rule settings and score details was added in P09 ([P09_ANALYSIS_RESULTS.md](P09_ANALYSIS_RESULTS.md)).
- Organization-level rule defaults, suppression comments in code, and re-evaluation on configuration change do not exist.
