# P11 — Reports & Export

Reports turn stored analysis results into files: PDF (to read and share), CSV (spreadsheets) and JSON (other tools). Nothing is recomputed from source code and no source code is ever included.

## Report types

| Type | Formats | Source |
|---|---|---|
| Analysis | PDF, CSV (summary, file metrics), JSON | one analysis |
| Executive summary | PDF | latest analysis + date range |
| Technical debt | PDF, CSV (issues), JSON | one analysis |
| Historical analytics | PDF, CSV (trends), JSON | branch + date range |
| Remediation progress | PDF, CSV (progress), JSON | analysis + date range |
| Comparison | PDF, JSON | two analyses |

The table lives in `REPORT_SPEC` (`apps/web/src/modules/reports/schemas.ts`); the form, validation and generators all read it. Content of each type: [REPORT_TEMPLATES.md](REPORT_TEMPLATES.md).

## Pages

- `/projects/[projectId]/reports` — stats (total, completed, in progress, failed), most recent report, table (name, type, format, created by, date, status, actions), filters (type, format, status, created date range), paging. Refreshes while reports are generated.
- `/projects/[projectId]/reports/new` — type, source (branch, analysis or date range, second analysis), severity/category filters, sections, format (only those of the type), CSV table and separator, title, preview, generate. Validated with the same Zod schema as the server.
- `/projects/[projectId]/reports/[reportId]` — status, progress and stage, content summary (KPIs, sections, pages/rows), file size, checksum, source analyses, parameters; download / retry / delete; queued, generating, waiting-to-retry, completed, failed and expired states.
- `/reports` — latest reports of every project.

## API

| Method | Path | |
|---|---|---|
| GET | `/api/projects/:projectId/reports` | list + stats; query `type, format, status, from, to, page` |
| POST | `/api/projects/:projectId/reports` | create (body: see `createReportSchema`); returns `{ id, created }` |
| POST | `/api/projects/:projectId/reports/preview` | what a request would read; creates nothing |
| GET | `/api/reports/:reportId` | status, progress, parameters, sources, summary |
| DELETE | `/api/reports/:reportId` | delete report and file |
| POST | `/api/reports/:reportId/retry` | re-queue a failed report |
| GET | `/api/reports/:reportId/download` | authenticated file stream |

Mutations require a same-origin `Origin` header. Other organizations' reports answer 404.

## Data model

`Report` (`reports`): organization, project, creator (set null on user deletion), title, type, format, status, `parameters` (the validated request with every default resolved and the source analysis pinned), `sourceAnalysisIds`, `methodologyVersion`, `summary`, `storageKey`, `fileName`, `fileSize`, `checksum` (SHA-256), `errorCode`/`errorMessage`, `progress`, `stage`, `idempotencyKey` (unique per organization), job fields (`attempts`, `maxAttempts`, `runAfter`, `lockedAt`, `lockedBy`, `startedAt`), `completedAt`, `expiresAt`. Cascade-deleted with its organization or project (project deletion removes stored files first). Migration `20261209090000_p11_reports`.

The job state lives on the report row instead of a separate job table: a report is generated exactly once, so one row keeps status, progress and result consistent without a join.

**Immutability:** a completed report is never regenerated. Its parameters pin the analysis ids and the request time; the stored file is the snapshot. Later analyses, status changes or deleted analyses do not change it.

## Jobs

Statuses: `QUEUED` → `GENERATING` → `COMPLETED`; temporary failure → `PENDING` (waiting for an automatic retry, exponential backoff from 15 s) → back to `GENERATING`; out of attempts or permanent error → `FAILED`; past retention → `EXPIRED` (file deleted).

- Claim with `FOR UPDATE SKIP LOCKED`; every later write is conditional on still holding the lock (`locked_by`), so a runner that lost its report cannot overwrite it and removes its own file.
- Heartbeat every 10 s; reports without a heartbeat for 60 s are re-queued or failed (`RUNNER_LOST`).
- Stages and progress: `COLLECTING` 10 %, `RENDERING` 50 %, `STORING` 85 %, done 100 %.
- Timeout per attempt (`REPORT_TIMEOUT_SECONDS`, default 300) → `TIMED_OUT`, not retried.
- Permanent errors (`SOURCE_MISSING`, `SOURCE_NOT_READY`, `NO_DATA`, `NOT_COMPARABLE`, `TOO_LARGE`, `STORAGE_NOT_CONFIGURED`) are not retried; storage and unexpected errors are.
- Only user-safe messages are stored; internal errors are logged without details.
- Idempotency: a repeated create with the same `idempotencyKey` returns the first report.
- Runners: the worker (`npm run worker`) has a dedicated report slot, also sweeping stale and expired reports; the web process starts the report it just accepted with Next `after()` unless `REPORT_INLINE_RUNNER=false`. Both use the same claim.
- Limits: PDF lists at most 300 issues (CSV/JSON have all); exports stop at 100 000 rows (`TOO_LARGE`); PDF at most 600 pages. Issues and files are read in batches of 500.

## PDF

PDFKit 0.17 (server-side, no browser, no HTML). Font: Geist (sans + mono) from the `geist` package, embedded and subset — covers Turkish. Colors come from `tokens.css` (dark cover, light pages). A4 with cover (title, type, project, repository, branch, analyses, generation time and zone), table of contents with page numbers and links, PDF outline, numbered chapters, header (title/type) and footer (project, date, "page n of m") on every page, KPI boxes, tables that repeat their header and never split a row, bar, line and stacked charts drawn from the stored values, notes, empty-data text. Characters the font lacks become `?`; cells are capped at 1 500 characters. The result is checked (`%PDF-`, `%%EOF`, a page object) before it is stored.

## Storage

See [EXPORT_SECURITY.md](EXPORT_SECURITY.md). `REPORT_STORAGE_DRIVER=local|s3`. Development without configuration uses `apps/web/.data/reports` (ignored by git, never served). In production without configuration nothing falls back: creating a report answers 503 and the pages say storage is not configured.

## Environment

| Variable | Default | |
|---|---|---|
| `REPORT_STORAGE_DRIVER` | `local` | `local` or `s3` |
| `REPORT_STORAGE_DIR` | dev: `.data/reports` | local directory (required in production for `local`) |
| `REPORT_S3_ENDPOINT` | AWS | any S3-compatible endpoint (MinIO, R2…) |
| `REPORT_S3_REGION`, `REPORT_S3_BUCKET`, `REPORT_S3_ACCESS_KEY_ID`, `REPORT_S3_SECRET_ACCESS_KEY` | — | required for `s3` |
| `REPORT_S3_FORCE_PATH_STYLE` | `false` | `true` for MinIO-style URLs |
| `REPORT_RETENTION_DAYS` | 30 | download availability |
| `REPORT_TIMEOUT_SECONDS` | 300 | per attempt |
| `REPORT_MAX_ATTEMPTS` | 3 | |
| `REPORT_INLINE_RUNNER` | `true` | `false` to generate only in the worker |

## Tests

`tests/reports.test.ts` (generation of every type × format, JSON fields, CSV safety, Turkish PDF with embedded font and ToUnicode, long and empty PDF, pinned sources, methodology mismatch, validation, preview, idempotency, list filters, claim/progress, retry/fail, missing source, timeout, missing storage, stale runner, expiry, cross-org, member delete rules, project deletion), `tests/report-exports.test.ts` (CSV escaping/Turkish/injection/100k rows, storage keys, local file modes, SigV4 against the AWS example, S3 adapter, production storage status, Content-Disposition, Turkish rule texts), `tests/reports-api.test.ts` (401 everywhere, download headers, cross-org 404, origin check, 400, 409/410/404, 503), `tests/reports-components.test.ts` (empty, active, completed, failed, expired, filters, delete permission, Turkish, form).

## Known limits

- No public sharing, scheduled or emailed reports.
- Reports never include source code; there is no option to include snippets.
- Issues have no separate "impact" field; the rule's own description is shown as "why it matters".
- Report text is localized at generation time (English or Turkish); CSV headers and JSON keys are stable English.
- Inline generation runs inside the web process; on serverless hosting, use the worker (`REPORT_INLINE_RUNNER=false`).
- Interaction in a real browser (download click, polling) is covered by API and render tests, not by browser tests.
