# Code Debt Radar

SaaS platform that helps developers and engineering teams identify, measure, track, and reduce technical debt.

**Status:** Phase 11 — reports and export. A user starts an analysis of a project; a separate worker process reads the linked GitHub repository at a pinned commit, stores per-file and repository-wide code metrics for JavaScript, TypeScript and Vue, and runs 24 rule-based checks on the parsed files: 15 debt checks (complexity, long functions, large files and classes, duplicate functions, dead code, code smells) and 9 security checks (code built from strings, shell commands and SQL built at run time, HTML inserted without escaping, weak cryptography, disabled TLS verification, secrets in the source, predictable random values, CORS open to every origin with credentials). Each issue has a real source location, severity, a 0–100 confidence, evidence, remediation guidance and an estimated effort; each analysis gets an explainable 0–100 debt score, or none when there is too little data. Issues can be acknowledged, resolved or ignored, and keep their status and history across analyses. Repository code is only read as text: it is never unpacked to disk, installed, built or executed. No AI is used and nothing is fixed automatically. The security checks recognise risky patterns in one file's syntax tree; they are not a full security audit (no data flow, no dependency scanning), and security findings are listed with the other issues without changing the debt score ([docs/DEBT_RULES.md](docs/DEBT_RULES.md#security)). The results of an analysis have their own interface: a summary with charts, an issue explorer with server-side filters, search and sorting, an issue panel that shows the code read from the repository at the analyzed commit, a comparison of two analyses, and per-project rule settings ([docs/P09_ANALYSIS_RESULTS.md](docs/P09_ANALYSIS_RESULTS.md)). The debt engine: [docs/P08_TECHNICAL_DEBT_DETECTION.md](docs/P08_TECHNICAL_DEBT_DETECTION.md); the pipeline: [docs/P07_ANALYSIS_PIPELINE.md](docs/P07_ANALYSIS_PIPELINE.md); running the worker: [docs/WORKER_SETUP.md](docs/WORKER_SETUP.md). Each project has an analytics page that shows how it changed over its analyses — score, issues by severity and status, issue lifecycle, complexity, languages, file hotspots and estimated effort — for one branch at a time, read only from stored analyses ([docs/P10_HISTORICAL_ANALYTICS.md](docs/P10_HISTORICAL_ANALYTICS.md)). Each project can generate PDF, CSV and JSON reports (analysis, executive summary, technical debt, historical analytics, remediation progress, comparison) on the server, stored privately and downloaded through an authorized route ([docs/P11_REPORTS_EXPORT.md](docs/P11_REPORTS_EXPORT.md)). Other languages, dependency scanning and billing are **not** implemented yet. Built on Phase 06 project management and the GitHub App integration ([docs/P06_PROJECT_MANAGEMENT.md](docs/P06_PROJECT_MANAGEMENT.md), [docs/GITHUB_INTEGRATION.md](docs/GITHUB_INTEGRATION.md)); the integration needs a GitHub App that you create yourself, and without it public repositories referenced by URL can still be analyzed.

**Languages:** English and Turkish. The language follows the visitor's choice (language switcher, stored in the `cdr.locale` cookie) and otherwise the browser's `Accept-Language`; URLs are the same in both languages. English source strings are the translation keys (`t('…')`), the Turkish dictionary lives in `apps/web/src/lib/i18n/tr/`, and `apps/web/tests/i18n.test.ts` fails when a string has no Turkish entry.

## Getting started

Requires Node.js 24 and Docker (for the local services), plus pnpm via Corepack.

```bash
corepack pnpm install                           # also installs the git hooks (lefthook)
cp .env.example .env                            # fill in the Firebase values; the local-service values are in the comments
corepack pnpm services:up                       # PostgreSQL 16 (dev + test databases), MinIO, Mailpit
corepack pnpm db:migrate                        # apply migrations to DATABASE_URL
corepack pnpm --filter @cdr/web dev --port 3100 # http://localhost:3100
corepack pnpm worker                            # in a second terminal: runs queued analyses
```

### Local services

`docker-compose.yml` starts everything the app needs locally. `corepack pnpm services:down` stops them and keeps the data; `docker compose down -v` also deletes it.

| Service | Address | Used for |
|---|---|---|
| PostgreSQL 16 | `localhost:5432`, user `cdr`, databases `code_debt_radar_dev` and `code_debt_radar_test` | `DATABASE_URL`, `TEST_DATABASE_URL` (the same values are in `.env.example`) |
| MinIO | API `localhost:9000`, console `http://localhost:9001` (user `cdr_minio`), bucket `cdr-reports` | Report files, when `REPORT_STORAGE_DRIVER=s3` (values in `.env.example`) |
| Mailpit | Web UI `http://localhost:8025`, SMTP `localhost:1025` | Not connected yet: the app sends mail through Resend's HTTP API only |

If a port is already in use, set `CDR_POSTGRES_PORT`, `CDR_MINIO_API_PORT`, `CDR_MINIO_CONSOLE_PORT`, `CDR_MAILPIT_UI_PORT` or `CDR_MAILPIT_SMTP_PORT` before `services:up`, and change the matching value in `.env`.

Without Docker, create the two databases yourself (`createdb code_debt_radar_dev`, `createdb code_debt_radar_test`) and point the variables in `.env` at your PostgreSQL.

### Checks and CI

The same checks run locally and in [GitHub Actions](.github/workflows/ci.yml) on every push to `master` and every pull request:

| Hook or job | Runs |
|---|---|
| pre-commit (lefthook) | gitleaks on the staged changes (needs `brew install gitleaks` locally; CI scans anyway) |
| pre-push (lefthook) | `pnpm typecheck` |
| CI: quality | typecheck, lint, design-token check, tests (against a PostgreSQL service), production build |
| CI: secrets | gitleaks over the full git history |
| CI: dependencies | `pnpm audit --prod --audit-level high` |

Run the checks by hand:

```bash
corepack pnpm typecheck
corepack pnpm --filter @cdr/web lint
corepack pnpm check:tokens
corepack pnpm --filter @cdr/web test            # integration tests against TEST_DATABASE_URL
corepack pnpm --filter @cdr/web build
corepack pnpm db:status
corepack pnpm audit --prod --audit-level high
```

### Authentication and email

Sign-in is **Google only**, through [Firebase Authentication](https://firebase.google.com/docs/auth). The browser gets a Google ID token via Firebase; `POST /api/auth/firebase/session` verifies it with the Firebase Admin SDK, links or creates the user (by Firebase uid, then verified email), creates a personal workspace on first sign-in and issues an opaque session cookie (`cdr.session_token`). Sessions live in the `sessions` table; only a SHA-256 hash of the token is stored. There are no passwords. The code is in `apps/web/src/server/auth`.

Email is used only for invitations. It is sent through Resend when `RESEND_API_KEY` and `EMAIL_FROM` are set. Without them **no email is sent**: invitations show a link to copy, and in development the link is printed to the server log marked `NOT DELIVERED`.

### Authorization

Every query is scoped to an organization resolved server-side from the session. Roles: `OWNER` (everything, including roles), `ADMIN` (settings, invitations, removing members, deleting projects), `MEMBER` (read, create projects). The matrix lives in `apps/web/src/server/authz/permissions.ts`.

## Architecture documents

| Document | Contents |
|---|---|
| [PRODUCT_REQUIREMENTS](docs/PRODUCT_REQUIREMENTS.md) | Vision, personas, modules with priorities, issue classification, plans, NFRs |
| [SYSTEM_ARCHITECTURE](docs/SYSTEM_ARCHITECTURE.md) | Components, stack, tenancy, jobs, repo integration, errors, logging, testing, deployment |
| [DATABASE_SCHEMA](docs/DATABASE_SCHEMA.md) | Entities, relationships, draft Prisma schema, indexes, RLS plan |
| [DEPLOYMENT](docs/DEPLOYMENT.md) | Production checklist: public URL, Firebase authorized domains, service account secret, proxy and rate limits |
| [API_DESIGN](docs/API_DESIGN.md) | REST conventions, endpoint catalog, Server Actions, webhooks |
| [ANALYSIS_ENGINE_DESIGN](docs/ANALYSIS_ENGINE_DESIGN.md) | Pipeline, adapter architecture, rules, duplication/dead code/deps, scoring, incremental analysis |
| [SECURITY_PLAN](docs/SECURITY_PLAN.md) | Threat model, authn/authz, sandbox isolation, secrets, privacy |
| [DEVELOPMENT_ROADMAP](docs/DEVELOPMENT_ROADMAP.md) | Phases, quality gates, risks, open decisions |
| [PROJECT_STRUCTURE](docs/PROJECT_STRUCTURE.md) | Monorepo layout, folder conventions, naming, tooling |
| [P06_PROJECT_MANAGEMENT](docs/P06_PROJECT_MANAGEMENT.md) | Phase 06: project pages, data model changes, permissions, tests, known gaps |
| [P07_ANALYSIS_PIPELINE](docs/P07_ANALYSIS_PIPELINE.md) | Phase 07: analysis pipeline, metrics, data model, permissions, security, tests, known gaps |
| [P08_TECHNICAL_DEBT_DETECTION](docs/P08_TECHNICAL_DEBT_DETECTION.md) | Phase 08: debt engine architecture, pipeline stage, data model, API, tests, known limits |
| [P09_ANALYSIS_RESULTS](docs/P09_ANALYSIS_RESULTS.md) | Phase 09: results pages, components, API, charts, rule settings, tests, known limits |
| [P10_HISTORICAL_ANALYTICS](docs/P10_HISTORICAL_ANALYTICS.md) | Phase 10: analytics page, filters, API, security, performance, known limits |
| [P11_REPORTS_EXPORT](docs/P11_REPORTS_EXPORT.md) | Phase 11: report types, pages, API, jobs, PDF, storage, env, tests, known limits |
| [REPORT_TEMPLATES](docs/REPORT_TEMPLATES.md) | Sections and fixed statements of every report type; CSV tables and JSON schema |
| [EXPORT_SECURITY](docs/EXPORT_SECURITY.md) | Authorization, downloads, storage, CSV formula injection, limits |
| [TREND_METHODOLOGY](docs/TREND_METHODOLOGY.md) | How each trend and insight is calculated, and when values are not compared |
| [ISSUE_LIFECYCLE_ANALYTICS](docs/ISSUE_LIFECYCLE_ANALYTICS.md) | New, reappeared, persistent and gone issues; manual changes kept apart |
| [HISTORICAL_SNAPSHOTS](docs/HISTORICAL_SNAPSHOTS.md) | The per-analysis trend snapshot: content, when it is written, idempotency, backfill |
| [ISSUE_EXPLORER](docs/ISSUE_EXPLORER.md) | Issue list: URL parameters, filters, search, sorting, paging, detail panel, status actions |
| [CODE_VIEWER](docs/CODE_VIEWER.md) | Where issue code comes from, private-repository access, text-only rendering, limits, GitHub links |
| [ISSUE_COMPARISON](docs/ISSUE_COMPARISON.md) | Comparing two analyses: metrics, issue groups, rules that are left out |
| [DEBT_RULES](docs/DEBT_RULES.md) | Every debt rule: what it measures, thresholds, severity, what is not detected |
| [SEVERITY_METHODOLOGY](docs/SEVERITY_METHODOLOGY.md) | How severity and confidence of an issue are calculated |
| [DEBT_SCORE_METHODOLOGY](docs/DEBT_SCORE_METHODOLOGY.md) | Debt score formula (v2), insufficient data, score confidence, effort estimate |
| [ISSUE_LIFECYCLE](docs/ISSUE_LIFECYCLE.md) | Fingerprints, statuses, carry-over between analyses, history |
| [WORKER_SETUP](docs/WORKER_SETUP.md) | Running the analysis worker: requirements, configuration, failure handling, troubleshooting |
| [GITHUB_INTEGRATION](docs/GITHUB_INTEGRATION.md) | GitHub App setup, connect flow, token handling, sync, webhooks |

## Design system documents

| Document | Contents |
|---|---|
| [DESIGN_SYSTEM](docs/DESIGN_SYSTEM.md) | Principles, typography, spacing, layout, shape, icons, motion, interaction states |
| [COLOR_TOKENS](docs/COLOR_TOKENS.md) | Every color token (dark + light), chart palette, contrast results |
| [COMPONENT_GUIDELINES](docs/COMPONENT_GUIDELINES.md) | Component inventory, usage rules, analysis components |
| [RESPONSIVE_GUIDELINES](docs/RESPONSIVE_GUIDELINES.md) | Breakpoints, layout patterns, touch, testing checklist |
