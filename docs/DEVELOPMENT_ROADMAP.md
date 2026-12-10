# Code Debt Radar — Development Roadmap

> Status: **Draft for approval (Phase 01)** · Last updated: 2026-12-07
> Every phase ends at an **approval gate**: demo, docs updated, quality gates green, explicit sign-off before the next phase starts.

> **Phase numbering update (2026-12-07):** the design system was delivered as Phase 02 at the owner's request. The phases below keep their original numbering for reference; "Foundation" (originally 02) is now the next phase after approval, and later phases shift by one.

## Sequencing principles

1. **Riskiest technology first, polish last.** The analysis engine and sandbox are the product's core risk; they come before dashboards and billing.
2. **Vertical slices.** Each phase ends in something runnable end-to-end, not a layer in isolation.
3. **One language done well** (TypeScript/JavaScript) before adding a second.
4. **Tenancy and security from the first migration** — never retrofitted.

## Phase overview

| Phase | Name | Outcome | Depends on |
|---|---|---|---|
| 01 | Product architecture | These documents, approved | — |
| 02 | Foundation | Monorepo, tooling, CI, DB, auth, orgs/memberships, app shell | 01 |
| 03 | Analysis engine core (JS/TS) | `scanner-cli` analyzes a local repo → valid `ScanResult` JSON | 02 (tooling only) |
| 04 | Projects & source acquisition | Projects, archive upload, GitHub App, webhook intake | 02 |
| 05 | Analysis pipeline | Jobs, orchestrator, sandbox, ingest, issue lifecycle, run history | 03, 04 |
| 06 | Advanced detection & scoring | Duplication, dead code, dependency analysis + advisories, scoring calibration | 05 |
| 07 | Product experience | Dashboards, issue explorer, file view, trends, triage | 06 |
| 08 | Reports & notifications | CSV/JSON/PDF exports, in-app + email notifications | 07 |
| 09 | Billing & entitlements | Stripe, plans, limits, usage | 05 (enforcement points), 07 |
| 10 | Admin, hardening, launch | Platform admin, RLS, pen test, marketing site, docs, beta → GA | all |
| 11+ | Expansion | Python → Vue → Go → Java → PHP; GitLab; teams; PR analysis | 10 |

Phases 03 and 04 can proceed in parallel after 02 (engine packages don't depend on web/DB).

---

## Phase 02 — Foundation

**Scope**
- npm workspaces + Turborepo monorepo per [PROJECT_STRUCTURE](./PROJECT_STRUCTURE.md); shared tsconfig/eslint/prettier; lefthook + gitleaks.
- Docker Compose for Postgres, MinIO, Mailpit.
- `packages/config` env schemas; `packages/logger`; `packages/shared` (AppError, ids).
- `packages/db`: Prisma schema for identity, tenancy, audit (users, accounts, sessions, organizations, memberships, invitations, audit_logs, plans, subscriptions skeleton); tenant extension; seed for plans.
- Auth: Google sign-in via Firebase (replaced the earlier email + password flow); personal org auto-created on first sign-in.
- Authorization: permissions map, `requireOrgMember`, `TenantContext`, `apiHandler`, `action` helpers.
- App shell: layout, sidebar, org switcher, empty dashboard, account page, org settings (members + invitations).
- Next.js security headers + CSP, request ID middleware, error boundaries.
- CI: lint, typecheck, unit + integration tests (Testcontainers), build, migration drift, gitleaks, dependency audit.
- ADRs 0001–0007.

**Exit criteria:** sign in → personal org exists → create team org → invite second user → role restrictions verified by automated tests, including the first tenant-isolation tests.

## Phase 03 — Analysis engine core (JS/TS)

**Scope**
- `analysis-core`: discovery (exclusions, generated detection, limits, symlink policy), classification, adapter contract, language profile, metrics (LOC, cyclomatic, cognitive, nesting), rule engine, normalization, fingerprints, `ScanResult` Zod schema.
- `analyzer-javascript`: tree-sitter JS/TS/TSX grammars, model builder, core rules (complexity, size, params, nesting, naming, empty catch, nested ternary, unreachable code), React rule pack.
- `scanner-cli`: `cdr-scan <dir> --config <json> --out <dir>`, per-file timeouts, worker-thread pool.
- Golden fixtures for every rule, pathological-input suite, determinism test, first benchmark repos.

**Exit criteria:** analyzing 3 pinned OSS TypeScript repos produces deterministic, schema-valid results within performance targets; manual review of a sample of findings shows no systematic false positives in HIGH-confidence rules.

## Phase 04 — Projects & source acquisition

**Scope**
- Projects CRUD, `AnalysisConfig` versioning + settings UI (exclusions, thresholds, rule toggles).
- Archive upload via presigned URLs; `SourceUpload` lifecycle.
- GitHub App: install flow with signed state, installation/repository sync, repository picker, webhook endpoint with signature verification and delivery dedupe, push → (queued) trigger record.
- `packages/integrations` `RepositoryProvider` (GitHub + upload).

**Exit criteria:** user installs the GitHub App, creates a project from a repo, and pushes trigger an enqueue request (consumed in Phase 05); uploads land in storage scoped to the org.

## Phase 05 — Analysis pipeline

**Scope**
- `packages/jobs` (pg-boss), transactional enqueue, idempotency, per-org concurrency.
- `apps/worker` orchestrator: run state machine, source fetch (hardened git clone / archive retrieval), sandbox drivers (process for dev; Docker + gVisor for staging/prod), timeouts, cancellation, stale-run reaper.
- `scanner.Dockerfile` (distroless, digest-pinned) and sandbox escape regression tests.
- Ingest: strict validation, bulk upsert of issues by fingerprint, lifecycle events (detected/resolved/reopened), file metrics, diagnostics, run summary.
- Minimal UI: run list, run status (polling), issue list (unstyled-but-functional), diagnostics view.
- Incremental analysis cache (per-file cache keyed by content hash).

**Exit criteria:** push to GitHub → analysis runs in an isolated sandbox → issues appear; second push resolves fixed issues and keeps triage status on unchanged ones; killing a worker mid-run leads to a correct retry or `TIMED_OUT`.

## Phase 06 — Advanced detection & scoring

**Scope**
- Duplicate code detection (token-normalized Rabin–Karp, clone classes).
- Dead code: module graph, resolver (tsconfig paths, workspaces, package exports), entrypoint conventions, confidence downgrade logic.
- Dependency extraction (npm lockfiles first) in sandbox; OSV + npm registry enrichment in orchestrator with caching.
- `packages/scoring` v1: effort models, TDR, rating, health score; calibration on benchmark corpus, then frozen.
- Rule catalog sync to `rule_definitions`; rule documentation pages.

**Exit criteria:** score is explainable down to issues; calibration report committed to `docs/`; dead-code false-positive rate on benchmark repos documented.

## Phase 07 — Product experience

**Scope**
- Org dashboard (projects, ratings, deltas), project overview (score, trend chart, category breakdown, hotspots, new/resolved since last run), issue explorer (filters, sort, search, group-by, bulk triage), issue detail (rule docs, events, related locations, GitHub deep links), file view, dependencies view, run comparison.
- Design system pass with shadcn/ui, Framer Motion transitions, Recharts, empty/loading/error states, accessibility audit (axe + manual keyboard).
- Onboarding flow targeting < 5 min to first result.

**Exit criteria:** Playwright E2E of the core journey; Lighthouse/axe checks pass; usability review on 3+ real repositories.

## Phase 08 — Reports & notifications

**Scope:** CSV/JSON export (sync + async), PDF executive report (headless rendering in worker), in-app notifications, email notifications + preferences (provider per D6), SSE for live run status (optional).

## Phase 09 — Billing & entitlements

**Scope:** Stripe products/prices, Checkout, Customer Portal, webhook-driven `Subscription` sync, entitlement checks at all enforcement points (project create, member invite, analysis trigger, LOC, retention, exports), usage counters & display, trial, downgrade behavior (read-only over-limit projects rather than deletion).

## Phase 10 — Admin, hardening, launch

**Scope:** platform admin (user/org lookup, run failure inspector, queue health, plan overrides, audit viewer), RLS enablement (D3), retention jobs, backups/restore drill, observability dashboards and alerts, external penetration test, marketing site + pricing + language matrix + docs + legal, status page, private beta → public launch.

## Phase 11+ — Expansion (ordered by expected demand)

1. Python adapter · 2. Vue adapter (reuses JS/TS) · 3. GitLab integration · 4. Go adapter · 5. Java adapter · 6. PHP adapter · 7. Teams within orgs (P2 schema already present) · 8. Scheduled analyses & weekly digest · 9. Pull-request analysis with GitHub Checks/comments · 10. Public API docs + API keys GA · 11. Agency white-label reports.

---

## Quality gates

Applied at every phase gate; CI enforces the automatable ones.

| Gate | Requirement |
|---|---|
| Types | `tsc --noEmit` passes in strict mode across the workspace; no `any` |
| Lint | ESLint strict-type-checked + import-boundary rules pass; no disabled rules without justification comment |
| Unit tests | `analysis-core`, `scoring`, adapters ≥ 90% line coverage; services ≥ 80% |
| Integration | Service tests against real Postgres pass; **tenant-isolation suite covers 100% of `/api/v1` routes and services** |
| Analyzer quality | All rule golden fixtures pass; determinism test passes; benchmark regressions ≤ 20% |
| E2E | Critical journeys green in Playwright (from Phase 07) |
| Security | gitleaks clean; no high/critical dependency advisories unaddressed; sandbox escape suite green (from Phase 05) |
| Docs | Affected design docs and ADRs updated in the same PR as the change |
| Data | Migrations reviewed; expand/contract respected; seed refuses production |
| No fake functionality | No mocked data in production code paths; unfinished features hidden behind real feature flags, not stubs that pretend to work |

## Testing strategy by layer

| Package/app | What is tested | How |
|---|---|---|
| `analysis-core` | discovery limits, exclusions, metrics math, normalization, fingerprint stability | Vitest, fixture directories, property tests for fingerprint stability under line shifts |
| `analyzer-*` | every rule positive/negative, parse error tolerance, pathological inputs | Golden snapshots |
| `scoring` | formula, boundaries between ratings, explainability sums | Table-driven tests |
| `dependency-analysis` | each lockfile format, malformed files | Fixtures |
| `apps/worker` | state machine, cancellation, timeouts, ingest lifecycle (new/resolved/reopened/triage preserved), idempotent retries | Integration with Testcontainers + process sandbox driver |
| `apps/web` services | business rules, authz, entitlements | Integration (real DB) |
| `apps/web` UI | components with logic (filters, forms) | Testing Library |
| End to end | user journeys | Playwright against Compose stack |
| Security | tenant isolation, sandbox escape, webhook signatures, CSRF/origin checks | Dedicated suites in CI |

## Risk register

| # | Risk | Impact | Likelihood | Mitigation |
|---|---|---|---|---|
| R1 | Sandbox escape via parser/runtime vulnerability | Critical | Low | No-network/no-secrets sandbox, gVisor/microVM, dedicated nodes, WASM parsers, pen test |
| R2 | Cross-tenant data leak through a missed filter | Critical | Medium | `TenantContext` types, Prisma tenant extension, isolation test suite generated from route list, RLS |
| R3 | False positives erode trust (esp. dead code, naming) | High | High | Confidence levels, LOW excluded from score, false-positive feedback loop, benchmark review per release |
| R4 | Analysis too slow/expensive for large monorepos | High | Medium | Incremental cache, worker pools, limits per plan, subdirectory projects |
| R5 | Auth library maintenance status (Auth.js) | Medium | Medium | Decision D1; auth isolated behind one module |
| R6 | Scores perceived as arbitrary | High | Medium | Explainable decomposition, published methodology, versioned model, calibration |
| R7 | Tree-sitter grammar gaps for newer syntax | Medium | Medium | Pinned grammars with upgrade tests; error-tolerant parsing + diagnostics; per-language fallback to file-level metrics |
| R8 | pg-boss throughput limits at scale | Medium | Low (near term) | Queue isolated in `packages/jobs`; migration path to SQS/BullMQ |
| R9 | Storing code snippets creates liability | Medium | Medium | Opt-in (D5), retention limits, deep links instead |
| R10 | GitHub API rate limits / webhook storms | Medium | Medium | Installation tokens (higher limits), dedupe by commit, debounce pushes per branch |
| R11 | Scope creep across 20 modules | High | High | Strict P0/P1/P2 tiers; phase gates; one language first |

## Open decisions (need owner input)

| ID | Decision | Recommendation |
|---|---|---|
| D1 | Auth provider | **Superseded: Google sign-in via Firebase Authentication.** Better Auth (email + password) was removed; the app keeps its own database-backed sessions |
| D2 | ID format: cuid2 vs UUIDv7 | **UUIDv7** (native Postgres `uuid` type, time-ordered, index-friendly) |
| D3 | When to enable Postgres RLS | Design for it now; **enable in Phase 10** (or Phase 02 if you want maximum assurance early, at some dev-speed cost) |
| D4 | Hosting: Vercel + AWS (ECS/EC2 w/ gVisor) vs all-in-one (Fly.io Machines) vs Kubernetes | **Vercel (web) + AWS for workers/sandboxes**; Fly Machines is a strong simpler alternative |
| D5 | Store code snippets by default? | **Off by default**, opt-in per org |
| D6 | Email provider | Resend (DX) or SES (cost) — low-stakes, decide in Phase 08 |
| D7 | Plan limits & pricing | Proposal in PRODUCT_REQUIREMENTS §8; validate with target users before Phase 09 |
| D8 | Expansion order (Python vs GitLab first) | Python first (broader reach); revisit with beta user data |
| D9 | Monorepo hosting & CI | GitHub + GitHub Actions (dogfoods the GitHub App) |
