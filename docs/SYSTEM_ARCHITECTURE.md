# Code Debt Radar — System Architecture

> Status: **Draft for approval (Phase 01)** · Last updated: 2026-12-07
> Related: [PROJECT_STRUCTURE](./PROJECT_STRUCTURE.md) · [DATABASE_SCHEMA](./DATABASE_SCHEMA.md) · [API_DESIGN](./API_DESIGN.md) · [ANALYSIS_ENGINE_DESIGN](./ANALYSIS_ENGINE_DESIGN.md) · [SECURITY_PLAN](./SECURITY_PLAN.md)

## 1. Architectural summary

Code Debt Radar is a **modular monolith web application** plus a **separately deployed analysis worker tier**, sharing a PostgreSQL database and a set of TypeScript packages in a single monorepo.

```
                         ┌──────────────────────────────────────────────────────────┐
  Browser ──HTTPS──────▶ │ apps/web  (Next.js App Router)                            │
                         │  • Marketing (static)  • App UI (RSC)  • /api/v1 REST     │
  GitHub ──webhooks────▶ │  • Server Actions      • Webhooks (GitHub, Stripe)        │
  Stripe ──webhooks────▶ │  Domain services ── authz ── Prisma ──┐                   │
                         └───────────────────────────────────────┼───────────────────┘
                                                                 │
                                    enqueue jobs (pg-boss)        ▼
                         ┌─────────────────────────┐     ┌────────────────┐
                         │ PostgreSQL              │◀───▶│ Object storage │
                         │ • app data  • job queue │     │ (S3-compatible)│
                         └───────────▲─────────────┘     └───────▲────────┘
                                     │ dequeue / persist         │ results, reports, uploads
                         ┌───────────┴───────────────────────────┴───────────┐
                         │ apps/worker  — Orchestrator (TRUSTED)              │
                         │  • fetches source (GitHub token / upload)          │
                         │  • launches sandbox, enforces limits               │
                         │  • validates sandbox output (Zod), ingests results │
                         │  • dependency advisories (OSV / registries)        │
                         └───────────┬────────────────────────────────────────┘
                                     │ read-only source mount, no network, no secrets
                         ┌───────────▼────────────────────────────────────────┐
                         │ Scanner sandbox (UNTRUSTED INPUT)                  │
                         │  packages/analysis-core + language adapters        │
                         │  ephemeral container · CPU/mem/pid/time limits      │
                         │  writes normalized JSON result → output volume      │
                         └────────────────────────────────────────────────────┘
```

### Why this shape

| Decision | Rationale |
|---|---|
| Modular monolith for the web app | One deployable, one transaction boundary, fast iteration. Modules are separated by folder and import rules, not network hops. Microservices would be premature. |
| Analysis engine as **independent packages** | `analysis-core` and adapters have zero dependency on Next.js, Prisma, or Auth. They run in the sandbox, in a CLI, and in tests identically. |
| Orchestrator / sandbox split | The process that holds DB credentials and GitHub tokens never parses untrusted code. The process that parses untrusted code holds no secrets and has no network. |
| PostgreSQL-backed job queue (pg-boss) | Avoids operating Redis at launch; transactional enqueue (job created in the same transaction as the `AnalysisRun` row); adequate for thousands of jobs/hour. Swap path to BullMQ/SQS is contained in `packages/jobs`. |
| Object storage for bulky artifacts | Raw scanner output, uploaded archives, generated reports, per-file result cache. Keeps Postgres lean. |

## 2. Technology stack

| Layer | Choice | Notes |
|---|---|---|
| Language | TypeScript (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) | Shared across all apps/packages |
| Runtime | Node.js 24 LTS | Pinned via `.nvmrc` + `engines` |
| Monorepo | pnpm workspaces + Turborepo | Task caching, dependency graph, enforced boundaries |
| Web framework | Next.js (App Router, current stable major, pinned at scaffold) | RSC for reads, Server Actions for UI mutations, Route Handlers for REST/webhooks |
| UI | React, Tailwind CSS v4, shadcn/ui (Radix), Framer Motion, Recharts, lucide-react | shadcn components vendored into `apps/web/src/components/ui` |
| Validation | Zod (v4) | Every boundary: env, forms, API, webhooks, job payloads, sandbox output, repo config file |
| ORM / DB | Prisma (v7, driver adapter `@prisma/adapter-pg`) + PostgreSQL 16+ | Migrations via Prisma Migrate |
| Auth | **Google sign-in via Firebase Authentication**; Firebase Admin verifies the ID token, the app issues its own database-backed session | Code in `apps/web/src/server/auth`; see [SECURITY_PLAN](SECURITY_PLAN.md) §2 |
| Jobs | pg-boss | Queue lives in its own Postgres schema `pgboss` |
| Parsing | web-tree-sitter (WASM) grammars | Multi-language, error-tolerant, runs in-process without native code |
| Object storage | S3-compatible (AWS S3 / Cloudflare R2 / MinIO in dev) | |
| Billing | Stripe (Checkout, Customer Portal, webhooks) | |
| Email | Transactional provider (Resend or AWS SES — open decision D6) via React Email templates | |
| Logging | pino (JSON) | Correlation IDs across web → job → sandbox |
| Errors/APM | Sentry (web + worker); OpenTelemetry tracing P1 | |
| Testing | Vitest, Testing Library, Playwright, Testcontainers (Postgres) | |
| CI | GitHub Actions | lint, typecheck, test, build, migration check, dependency audit |

> **Auth.js note (significant):** As of late 2025 the Auth.js project was folded into the Better Auth project and Auth.js receives primarily maintenance and security fixes. For a new commercial product this is a long-term maintenance risk. Recommendation: verify the project status at scaffold time; if it is in maintenance mode, use **Better Auth** (also Prisma-native, supports organizations/RBAC plugins). The architecture isolates the auth library behind one module either way. See *Open decision D1*.

## 3. Module map

Each product module maps to a code module with a single owner folder. Modules communicate through their **service** functions, never by reaching into each other's database queries.

| # | Product module | Code location (web) | Worker involvement |
|---|---|---|---|
| 1 | Marketing website | `app/(marketing)` | — |
| 2 | Authentication | `server/auth`, `app/(auth)` | — |
| 3 | User profile | `modules/profile` | — |
| 4 | Organizations & teams | `modules/organizations` | — |
| 5 | Project management | `modules/projects` | — |
| 6 | Repository integration | `modules/integrations` | fetch source |
| 7 | Source code scanner | `modules/analysis` (runs, triggers) | `apps/worker`, `packages/analysis-core` |
| 8–13 | Detection: debt, complexity, duplication, dead code, smells, dependencies | rule metadata only | `packages/analysis-core`, `packages/analyzer-*` |
| 14 | Technical debt scoring | read-only display | `packages/scoring` (used by worker at ingest) |
| 15 | Analysis history | `modules/analysis` | ingest computes lifecycle |
| 16 | Analytics dashboard | `modules/dashboard` | — |
| 17 | Reports & exports | `modules/reports` | `report.generate` job |
| 18 | Notifications | `modules/notifications` | `notification.send` job |
| 19 | Subscription management | `modules/billing` | `billing.*` jobs |
| 20 | Admin & settings | `modules/admin`, `modules/settings` | — |

## 4. Request lifecycle (web)

```
Request
  → middleware (proxy): security headers, request ID, coarse auth redirect for /app routes
  → Route segment (RSC page | Server Action | Route Handler)
      → getRequestContext()        // session user, requestId, logger
      → requireOrgMember(ctx, orgId, permission)   // authz, returns TenantContext
      → zod.parse(input)
      → module service (business rules, entitlements)
          → tenant-scoped data access (always receives TenantContext)
      → map result / AppError → response
```

Rules:
- **Pages and components never import Prisma directly.** They call module query functions (`modules/*/queries.ts`) which take a `TenantContext`.
- **Server Actions and Route Handlers are thin adapters** over the same service functions. Business logic exists once.
- Authorization happens at the service boundary, not only in the UI or middleware. Middleware is a UX convenience, not a security control.

## 5. Multi-tenancy model

- **Tenant = Organization.** Every user gets a `PERSONAL` organization at sign-up; teams/agencies create `TEAM` organizations. One code path for both.
- Every tenant-owned table carries `organizationId` (denormalized onto children such as `Issue`, `AnalysisRun`, `FileMetric`) so that every query can filter by tenant with an index, and so row-level security can be enabled later without joins.
- **Enforcement layers** (defense in depth):
  1. Service layer: `TenantContext` is a required argument to all tenant-scoped data functions; it can only be constructed by `requireOrgMember`.
  2. Data layer: a Prisma client extension (`forTenant(ctx)`) injects `organizationId` into `where` for tenant-scoped models and rejects queries without it.
  3. Database (P1 hardening, open decision D3): PostgreSQL Row-Level Security policies keyed on `current_setting('app.organization_id')`.
  4. Tests: an automated cross-tenant access test suite runs in CI against every service and API route.
- IDs are opaque (cuid2/UUIDv7), never sequential, so enumeration is not useful even if a check were missed.

## 6. Background job processing

### 6.1 Queue and job types

Queue: **pg-boss** on the primary PostgreSQL. All payloads are Zod-validated on enqueue *and* on dequeue. Job type names follow `domain.action`.

| Job | Producer | Consumer | Concurrency | Timeout | Retries |
|---|---|---|---|---|---|
| `analysis.run` | web (manual/push/schedule) | worker | global N, **per-org limit by plan** | plan-based (5–30 min) | 2, exponential backoff, only for infra errors |
| `repository.sync` | web (install/webhook) | worker | 4 | 2 min | 3 |
| `dependency.advisories` | worker after analysis | worker | 4 | 5 min | 3 |
| `report.generate` | web | worker | 2 | 5 min | 2 |
| `notification.send` | web/worker | worker | 8 | 30 s | 5 |
| `analysis.schedule-tick` | cron (pg-boss schedule) | worker | 1 | 1 min | — |
| `maintenance.retention` | cron daily | worker | 1 | 30 min | 1 |
| `maintenance.reap-stale-runs` | cron every 5 min | worker | 1 | 1 min | — |
| `billing.sync-usage` | cron hourly | worker | 1 | 5 min | 3 |

### 6.2 Requirements
- **Transactional enqueue:** the `AnalysisRun` row and its job are created in one DB transaction (pg-boss supports sharing the connection), so there are no orphaned runs or jobs.
- **Idempotency:** each job carries an idempotency key (e.g. `analysis:{projectId}:{commitSha}:{configHash}`); duplicate pushes for the same commit collapse into one run.
- **Fair scheduling:** per-organization concurrency caps so one large customer cannot starve others. Implemented with pg-boss singleton/throttling keys + a run-slot check in the consumer.
- **Cancellation:** user can cancel `QUEUED` or running analyses; the orchestrator polls a cancel flag and kills the sandbox.
- **Stale-run reaper:** runs whose heartbeat is older than timeout + grace are marked `TIMED_OUT`.
- **Dead-letter:** exhausted jobs move to a failed state visible in platform admin with error code and correlation ID.
- **Graceful shutdown:** worker stops fetching on SIGTERM, finishes or re-queues in-flight jobs within a deadline.

### 6.3 Analysis run state machine

```
QUEUED → FETCHING → ANALYZING → INGESTING → COMPLETED
   │         │          │           │
   └─────────┴──────────┴───────────┴──→ FAILED | CANCELLED | TIMED_OUT
```
Each transition is persisted with a timestamp; the UI polls (or subscribes via SSE, P1) to show progress.

## 7. Repository integration strategy

| Source | Mechanism | Auth material | Notes |
|---|---|---|---|
| **GitHub (P0)** | GitHub App installed on user/org account; repos selected at install | App private key (secret manager) → short-lived **installation access tokens** (1h), minted per job by the orchestrator | Permissions: `contents: read`, `metadata: read`; events: `push`, `installation`, `installation_repositories`, `repository` (rename/delete). Optional later: `pull_requests: write` + `checks: write` for PR comments. |
| **Archive upload (P0)** | Browser uploads `.zip`/`.tar.gz` directly to object storage via presigned PUT URL | Presigned URL scoped to one key, 15 min TTL, size-capped | Extraction happens **only in the sandbox stage** with zip-bomb/path-traversal protection. |
| GitLab (P1) | GitLab OAuth app / group access token | Encrypted at rest | Same `RepositoryProvider` interface |
| Bitbucket, Azure DevOps (P2) | Provider apps | Encrypted at rest | |

Why a GitHub App over OAuth tokens: fine-grained per-repo permissions, organization-owned (survives employees leaving), short-lived tokens, higher rate limits, built-in webhooks.

**Fetch procedure** (orchestrator): `git clone --depth 1 --single-branch --branch <b> --no-tags` (or fetch exact SHA), with `-c core.hooksPath=/dev/null`, `-c protocol.file.allow=never`, `--no-recurse-submodules`, `GIT_LFS_SKIP_SMUDGE=1`, `GIT_TERMINAL_PROMPT=0`. Enforce max repository size (pre-checked via API where possible) and abort on overflow. Incremental analysis fetches depth sufficient for `git diff` against the previous analyzed SHA when available.

Provider abstraction: `RepositoryProvider` interface in `packages/integrations` (`listRepositories`, `getRepository`, `resolveCommit`, `fetchSource`, `verifyWebhook`, `parseWebhook`). This interface is justified because ≥2 implementations (GitHub, upload) exist from day one.

## 8. Data storage

| Data | Store | Retention |
|---|---|---|
| Users, orgs, projects, runs, issues, metrics, billing | PostgreSQL | Per plan; issues of deleted projects hard-deleted after 30 days |
| Job queue | PostgreSQL (`pgboss` schema) | Completed jobs archived 7 days |
| Uploaded archives | Object storage `uploads/{orgId}/{projectId}/{uploadId}` | Deleted after successful analysis + 24h |
| Raw scanner result JSON | Object storage `runs/{orgId}/{runId}/result.json.gz` | 30 days (debugging, re-ingest) |
| Per-file analysis cache | Object storage `cache/{orgId}/{projectId}/{contentHash}-{analyzerVersion}-{configHash}` | 30 days since last use |
| Generated reports | Object storage `reports/{orgId}/{reportId}` | 90 days; download via short-lived signed URL |
| Cloned source | Ephemeral worker volume | Deleted at end of job, always (`finally`) |

All object keys are prefixed with `organizationId`; bucket is private; access only via the worker IAM role or signed URLs minted after authorization.

## 9. Error handling conventions

### 9.1 Error model
One base class in `packages/shared/errors`:

```ts
type ErrorCode =
  | 'VALIDATION_FAILED' | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_FOUND'
  | 'CONFLICT' | 'RATE_LIMITED' | 'PLAN_LIMIT_EXCEEDED' | 'PRECONDITION_FAILED'
  | 'INTEGRATION_ERROR' | 'ANALYSIS_FAILED' | 'INTERNAL';

class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,                 // safe to show to the user
    readonly options?: { details?: unknown; cause?: unknown; httpStatus?: number },
  ) { super(message, { cause: options?.cause }); }
}
```

- Services **throw `AppError`** for expected failures. Unexpected errors bubble up as-is.
- Boundaries (Route Handlers, Server Actions, job consumers) catch everything and map: `AppError` → its code/status and user-safe message; anything else → `INTERNAL` with a generic message, full error logged and reported to Sentry with the request ID.
- Server Actions return a discriminated result `{ ok: true, data } | { ok: false, error: { code, message, fieldErrors? } }` rather than throwing to the client, so forms can render field errors.
- Never leak stack traces, SQL, file system paths, or token fragments to clients.
- Not-found and forbidden for tenant resources both return **404** to avoid leaking existence.
- React error boundaries (`error.tsx`) per route group, with a "copy error ID" affordance showing the request ID.

### 9.2 Analysis-specific failures
Analysis failures are classified into user-actionable vs internal, stored on `AnalysisRun.errorCode`:
`REPO_TOO_LARGE`, `REPO_ACCESS_REVOKED`, `COMMIT_NOT_FOUND`, `ARCHIVE_INVALID`, `TIMEOUT`, `RESOURCE_LIMIT`, `NO_SUPPORTED_FILES`, `INVALID_CONFIG_FILE`, `SANDBOX_CRASH`, `INTERNAL`.
Per-file parse failures are **not** run failures: they are recorded as diagnostics (file skipped, reason) and surfaced in the run summary.

## 10. Logging and observability

- **pino** structured JSON logs everywhere; pretty-printing only in local dev.
- Standard fields: `level`, `time`, `service` (`web`|`worker`|`sandbox`), `env`, `requestId`, `jobId`, `runId`, `organizationId`, `userId` (ID only), `module`, `msg`, `err`.
- **Correlation:** `requestId` generated in middleware (or accepted from a trusted proxy header), propagated into enqueued job payloads as `correlationId`, then into sandbox environment as a plain value. A single ID traces a click through to scanner output.
- **Redaction:** pino `redact` paths for `authorization`, `cookie`, `token`, `accessToken`, `password`, `secret`, `apiKey`, `*.privateKey`, `email` (hashed in logs). Source code content is never logged; file paths only at debug level.
- Log levels: `error` = needs attention; `warn` = degraded but handled; `info` = business events (run started/completed, member invited); `debug` = development only.
- **Audit log** (business-level, in DB, separate from app logs): membership changes, role changes, project deletion, integration install/uninstall, billing changes, API key creation, data exports, platform-admin actions.
- Metrics (P1 via OpenTelemetry): queue depth, run duration by LOC bucket, failure rate by error code, sandbox OOM/timeout counts, per-adapter parse error rate.

## 11. Testing strategy (summary)

Detailed per-package expectations live in [DEVELOPMENT_ROADMAP §Quality gates](./DEVELOPMENT_ROADMAP.md#quality-gates).

| Level | Tooling | Scope |
|---|---|---|
| Static | `tsc --noEmit` strict, ESLint (typescript-eslint strict-type-checked, import boundaries), Prettier | All packages; CI-blocking |
| Unit | Vitest | Services (with in-memory fakes where cheap), scoring math, rule logic, Zod schemas, utilities |
| Analyzer golden tests | Vitest + fixture repos | Each rule: fixture source files → expected normalized issues snapshot. Each adapter: parse-failure and pathological input fixtures (huge files, deep nesting, binary, invalid UTF-8) |
| Integration | Vitest + Testcontainers PostgreSQL | Services against real Postgres, migrations, job enqueue/consume, ingest pipeline, **tenant-isolation suite** |
| Contract | Zod schemas shared by sandbox and orchestrator | Sandbox output schema versioned; orchestrator rejects unknown versions |
| E2E | Playwright | Critical flows: sign-up → create org → upload archive → see results; invite member; role restrictions; billing upgrade (Stripe test mode) |
| Security | CI: `pnpm audit`/OSV scan, secret scanning (gitleaks), sandbox escape regression tests (symlinks, path traversal, zip bombs, fork bombs) | |
| Performance | Benchmark harness over pinned open-source repos | Tracks analysis time and memory per adapter version; regressions > 20% fail the benchmark job |

Coverage targets: `analysis-core`, `scoring`, adapters ≥ 90% lines; services ≥ 80%; UI components tested where they contain logic.

## 12. Deployment topology (proposed — open decision D4)

| Component | Proposed | Alternative |
|---|---|---|
| `apps/web` | Vercel (or container on the same platform as workers) | Container on Fly.io / AWS ECS |
| `apps/worker` orchestrator | Containers on a platform that can launch isolated sandboxes (AWS ECS on EC2 with gVisor, or Fly Machines) | Kubernetes with gVisor `RuntimeClass` (later scale) |
| Sandbox | Ephemeral container per analysis, gVisor (`runsc`) runtime, `--network none` | Firecracker microVMs (Fly Machines / Fargate) |
| PostgreSQL | Managed (Neon, Supabase, RDS) with PITR | |
| Object storage | S3 or R2 | |

Environments: `local` (Docker Compose: Postgres, MinIO, Mailpit, worker with process-sandbox driver), `preview` (per-PR web + shared staging DB branch), `staging`, `production`.

## 13. Scalability path (without premature complexity)

| Pressure | First response | Later response |
|---|---|---|
| Analysis volume | Scale worker replicas; per-org caps | Move queue to SQS/BullMQ behind `packages/jobs` |
| Issue table size | Composite indexes on `(projectId, status, severity)`; retention | Partition `Issue`/`FileMetric` by `organizationId` hash or time |
| Dashboard query cost | Precomputed run summaries (`AnalysisRun.summary`), materialized trend rows | Read replica for analytics queries |
| Large monorepos | Subdirectory projects; incremental analysis | Sharded analysis per directory, merged at ingest |
