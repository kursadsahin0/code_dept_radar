# Phase 07 — Analysis Engine & Pipeline

> **Update (P08).** Debt detection now runs as part of this pipeline (`DETECTING_DEBT` stage). Statements below that analyses produce no issues or scores describe P07 as it was delivered; see [P08_TECHNICAL_DEBT_DETECTION](P08_TECHNICAL_DEBT_DETECTION.md).


What Phase 07 added: analyses that actually run. A user starts an analysis of a project; a worker process reads the linked GitHub repository at a pinned commit, discovers and filters its files, parses JavaScript, TypeScript and Vue sources, and stores per-file and repository-wide **code metrics**. Running the worker: [WORKER_SETUP.md](WORKER_SETUP.md).

Out of scope, and not built: **debt detection**. No issues, debt minutes, health score or rating are produced. An analysis of this phase has `debt_evaluated_at = NULL`, and every score and issue query reads only debt-evaluated analyses, so the dashboard shows measured figures (files, lines, analysis counts) and an explicit "debt detection is not available yet" state — never an estimate.

## 1. Pipeline

```text
PENDING → QUEUED → FETCHING → DISCOVERING_FILES → DETECTING_LANGUAGES → PARSING → COLLECTING_METRICS → PERSISTING → COMPLETED
                      └──────────── any working phase ────────────┘ → QUEUED (retry) | FAILED | CANCELLED | TIMED_OUT
```

| Stage | Module | What it does |
|---|---|---|
| Queue | `server/analysis/queue.ts` | One job row per analysis. Workers claim with `FOR UPDATE SKIP LOCKED`, heartbeat in `locked_at`, and every write is conditional on holding the lock. |
| Status | `server/analysis/status.ts` | The only place that changes an analysis' status, conditional on the transition map in `@cdr/shared/domain` (`RUN_TRANSITIONS`). Terminal statuses never change. |
| Provider | `server/analysis/provider.ts` | Decides how the repository may be read: an installation token for connected repositories, anonymous for URL-only (public) ones. Looked up through the analysis' own organization. |
| Fetcher | `server/analysis/fetcher.ts` | Resolves branch → commit, streams the archive of that commit to a private temporary file with a size limit. |
| Discovery, filtering, language detection | `@cdr/analysis-engine` (`tar`, `paths`, `ignore`, `discovery`) | Streaming tar reader; path validation; `.gitignore` files, default excluded directories and project `ignoredPaths`; extension → language; size, minified/generated and file-count decisions. |
| Parsing | `@cdr/analysis-engine` (`content`, `parsers`, `analyze-file`) | Content checks (binary, empty, minified, generated, mismatch), then the TypeScript compiler API as a parser only. A syntax error fails that file, not the analysis. |
| Metrics | `@cdr/analysis-engine` (`collector`) | Folds file results into repository metrics one file at a time. |
| Persistence | `server/analysis/persistence.ts` | File rows in batches with live progress counters; summary and completion in one transaction with the job. |
| Orchestrator | `server/analysis/orchestrator.ts` | Sequences the stages, checks for cancellation / timeout / lost lock between steps, classifies failures. |
| Worker | `server/analysis/worker.ts`, `worker/main.ts` | Polling loop with `concurrency` slots, stale-job recovery, graceful shutdown. |

The engine package is pure: bytes and text in, results out. It has no database, network or file system access and never executes the code it analyzes.

## 2. Metrics

Per file (`analysis_files`): language, parser status (`PARSED` / `SKIPPED` / `FAILED`), skip reason, size, total / code / comment / blank lines, function / class / import / export counts, total / max / average cyclomatic complexity, longest function, deepest nesting, most parameters, the 50 most complex functions (`functions` JSON), the total length and the high-complexity count of all functions, and a content hash and a structure hash used to recognise a moved file (P10).

Per analysis (`analysis_summaries`): the same totals and maxima, per-language shares, and the number of files per skip reason.

A metric is `NULL` when it was not measured: skipped files have no AST metrics, a file that failed to parse keeps only its line counts, a file without functions has no complexity, and languages without a parser (Python, Java, Go, PHP, Ruby, C#) are counted but not measured.

Cyclomatic complexity per function: 1, plus one for each `if`, loop, `case`, `catch`, `?:`, `&&`, `||`, `??`. A nested function is measured on its own.

Skip reasons: excluded directory, ignored by `.gitignore`, ignored by project settings, unsupported file type, no parser for the language, content/extension mismatch, too large, empty, binary, minified, generated, symbolic link, unsafe path, over the file limit. Ignore precedence (last match wins): repository `.gitignore` files, then the default excluded directories, then the project's patterns — a repository cannot un-ignore `node_modules`, project settings can.

## 3. Data model

Migration `20261207210000_p07_analysis_engine`.

- **`AnalysisStatus`** — the coarse phases became the pipeline stages above (`ANALYZING` → `PARSING`, `INGESTING` → `PERSISTING` for existing rows).
- **Analysis** — added `repositoryId`, `repositoryFullName` (kept for display after an unlink), `retryOfId`, `totalFiles`, `skippedFiles`, `failedFiles`, `durationMs`, `errorCode`, `cancelRequestedAt`, `debtEvaluatedAt`. Analyses completed before this migration were backfilled as debt-evaluated.
- **AnalysisJob** (`analysis_jobs`) — unique per analysis: `status`, `attempts`, `maxAttempts`, `runAfter`, `lockedAt`, `lockedBy`, `lastError`.
- **AnalysisFile** (`analysis_files`) — one row per recorded file, unique on `[analysisId, filePath]`.
- **AnalysisSummary** (`analysis_summaries`) — one row per completed analysis.

All three cascade from the analysis.

## 4. Backend

| Operation | Service function (`modules/analysis/service.ts`) | Permission |
|---|---|---|
| Start | `startAnalysis` | `analysis:run` |
| Cancel | `cancelAnalysis` | `analysis:run` |
| Retry (failed / timed out / cancelled) | `retryAnalysis` | `analysis:run` |
| Detail, live progress | `getAnalysis`, `getAnalysisProgress` | `project:read` |
| Files (paged, filter, search) | `listAnalysisFiles` | `project:read` |
| Dashboard figures | `getAnalysisActivity` | `project:read` |

`analysis:run` — owner, admin, member. Server actions: `startAnalysisAction`, `cancelAnalysisAction`, `retryAnalysisAction`. HTTP: `GET /api/analyses/[analysisId]` returns the recorded progress for polling (200 / 401 / 403 / 404, `no-store`).

Rules:

- **One analysis in progress per project**, enforced with a transaction-scoped advisory lock so two simultaneous starts cannot both pass.
- **Branch**: the one given at start, else the project's `analysisBranch`, else the repository's default branch read from GitHub at run time. The commit is pinned before the download.
- **Failures** carry a code and a user-safe message that is also the translation key (`ANALYSIS_ERROR_MESSAGE`). Stack traces and raw GitHub responses are not stored.

## 5. Pages

| Route | Content |
|---|---|
| `/projects/[projectId]/analyses` | Run analysis (optional branch), history table with status, branch, commit, file counts, duration. |
| `/projects/[projectId]/analyses/[analysisId]` | Live progress (polled), cancel / retry, failure reason, file counts, code metrics, languages, skip reasons, file list with filter, search and pagination. |
| `/analyses` | All analyses of the organization. |
| `/dashboard`, `/projects/[projectId]` | Analysis activity and measured figures; score and issue cards state that debt detection is not available yet. |

## 6. Security

- Repository content is treated as untrusted data: read as text, never unpacked to disk, installed, built, imported or executed. Symbolic and hard links are recorded and skipped, never followed.
- Archive paths are validated (no absolute paths, `..`, backslashes, control characters, overlong paths); rejected entries are recorded as *Unsafe file path* and not read.
- Limits on archive size, decompressed size, entry count, file size and file count guard against oversized and hostile archives.
- Owner and repository names are validated before a GitHub URL is built; only `api.github.com` repository paths can be requested.
- Tenant isolation: every query filters by the organization of the server-side context; an analysis of another organization is "not found". The worker resolves the repository through the analysis' own organization.

## 7. Tests

`corepack pnpm --filter @cdr/web test` — 203 tests in 12 files (35 new). GitHub is never called: `tests/analysis-fixtures.ts` builds real gzip-compressed tar archives in memory and substitutes the source adapter.

`analysis.test.ts`:

- **Starting** — queued with one job and no work in the request; second start refused (also when simultaneous); needs a repository, an active project and a valid branch; branch precedence; branch name validation.
- **Running** — every file outcome and skip reason on a mixed archive, exact metrics of a known source file, summary, anonymous read, temporary archive removed; progress, file lists and dashboard figures; recorded-skip limit; file limit.
- **Failures and retries** — permanent errors by cause; transient error requeued with backoff then completed; attempts exhausted; near and far rate-limit resets; archive too large / not gzip / not tar / too many entries; timeout; retry creates a linked analysis.
- **Cancelling** — queued, running (mid-download) and with a dead worker.
- **Queue** — one worker per job, oldest first, stale-job recovery, no attempts left, a taken-over worker writes nothing.
- **Isolation and authorization** — other organizations get "not found" for every operation; members can run, cancel and retry; a job pointed at another organization's repository reads nothing.
- **Engine** — tar reading and limits, export counting, ignore precedence.

Also in this phase: `dashboard.test.ts` and `isolation.test.ts` fixtures were moved to the new statuses and mark their completed analyses as debt-evaluated; `i18n.test.ts` now also covers failure messages and skip-reason labels (Turkish dictionary: `lib/i18n/tr/analysis.ts`).

A bug found by the new tests and fixed: exported function declarations (`export function f() {}`, `export default function`) were not counted as exports.

## 8. Known gaps

- Not run against github.com: the pipeline is tested with in-memory archives and a substituted source adapter.
- Debt detection, issues, scoring and ratings are not implemented (see the top of this document).
- Only JavaScript, TypeScript and Vue are parsed.
- Analyses are started manually. Webhook pushes do not start one, and there is no schedule.
- Progress is polled; there are no server-sent events.
- Repository bytes are read and parsed in a separate process with no secrets and no write access (see [SECURITY_PLAN.md § 5.3](SECURITY_PLAN.md#53-process-sandbox-implemented-development-and-current-deployments)). Network access is not restricted by that process; the container boundary required before production is not built yet.
- Every analysis is a full analysis; there is no incremental mode and no retention policy for `analysis_files`.
