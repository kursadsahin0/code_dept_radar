# Code Debt Radar — Project Structure

> Status: **Draft for approval (Phase 01)** · Last updated: 2026-12-07
> Related: [SYSTEM_ARCHITECTURE](./SYSTEM_ARCHITECTURE.md) · [DEVELOPMENT_ROADMAP](./DEVELOPMENT_ROADMAP.md)

## 1. Monorepo layout

pnpm workspaces + Turborepo. Each app/package has its own `package.json`, `tsconfig.json` (extending a shared base), and `vitest.config.ts`.

```
code-debt-radar/
├── apps/
│   ├── web/                      # Next.js: marketing + app + /api/v1 + webhooks
│   ├── worker/                   # Orchestrator: job consumers, source fetch, sandbox launch, ingest
│   └── scanner-cli/              # Sandbox entrypoint (also usable locally: `cdr-scan ./repo`)
├── packages/
│   ├── analysis-core/            # Pipeline, adapter contract, language-neutral model, rule engine, result schema
│   ├── analyzer-javascript/      # JS/TS/JSX/TSX adapter + React rule pack
│   ├── dependency-analysis/      # Manifest & lockfile parsers (pure, no network)
│   ├── scoring/                  # Debt scoring model (pure, versioned)
│   ├── db/                       # Prisma schema, migrations, client factory, tenant extension, seed
│   ├── jobs/                     # pg-boss wrapper, job names, Zod payload schemas, enqueue helpers
│   ├── integrations/             # RepositoryProvider interface, GitHub implementation, upload provider
│   ├── shared/                   # Cross-cutting: AppError, ids, Zod schemas for API/JSON columns, result types
│   ├── config/                   # Env schemas (web/worker/sandbox), constants, plan defaults
│   ├── logger/                   # pino factory, redaction config, correlation helpers
│   ├── email/                    # React Email templates + send abstraction (P1)
│   ├── eslint-config/            # Shared lint rules incl. import boundaries
│   └── tsconfig/                 # base.json, nextjs.json, node-library.json
├── infra/
│   ├── docker/
│   │   ├── docker-compose.yml    # Postgres, MinIO, Mailpit for local dev
│   │   ├── worker.Dockerfile
│   │   └── scanner.Dockerfile    # minimal, distroless, digest-pinned
│   └── sandbox/
│       └── seccomp.json
├── docs/                         # These architecture documents + ADRs
│   └── adr/                      # Architecture Decision Records (0001-…md)
├── tests/
│   └── e2e/                      # Playwright tests (cross-app)
├── .github/workflows/            # ci.yml, security.yml, release.yml
├── .env.example                  # placeholders only — no real values
├── .nvmrc  .npmrc  .gitignore  .editorconfig
├── package.json                  # root scripts only (turbo run …)
├── pnpm-workspace.yaml
├── turbo.json
└── README.md
```

Adapters for further languages are added as `packages/analyzer-<language>/` when their phase starts — not created empty in advance.

## 2. `apps/web` structure

```
apps/web/
├── src/
│   ├── app/
│   │   ├── (marketing)/                  # Public, statically rendered
│   │   │   ├── page.tsx                  # Landing
│   │   │   ├── pricing/  features/  languages/  changelog/  legal/
│   │   │   └── layout.tsx
│   │   ├── (auth)/
│   │   │   ├── sign-in/  verify-request/  invite/[token]/
│   │   │   └── layout.tsx
│   │   ├── (app)/                        # Authenticated product
│   │   │   ├── layout.tsx                # Session gate, app shell
│   │   │   ├── onboarding/
│   │   │   ├── account/                  # Profile, notifications prefs
│   │   │   └── [orgSlug]/
│   │   │       ├── layout.tsx            # Resolves org + membership once (cached per request)
│   │   │       ├── page.tsx              # Org dashboard
│   │   │       ├── projects/
│   │   │       │   ├── new/
│   │   │       │   └── [projectSlug]/
│   │   │       │       ├── page.tsx              # Project overview
│   │   │       │       ├── issues/  issues/[issueId]/
│   │   │       │       ├── files/  dependencies/
│   │   │       │       ├── runs/  runs/[runNumber]/
│   │   │       │       ├── reports/
│   │   │       │       └── settings/
│   │   │       └── settings/             # general, members, integrations, billing, api-keys, audit-log
│   │   ├── admin/                        # Platform admin (staff), separate layout + guard
│   │   ├── api/
│   │   │   ├── auth/[...nextauth]/route.ts
│   │   │   ├── v1/…                      # REST (see API_DESIGN)
│   │   │   ├── admin/…
│   │   │   ├── webhooks/github/route.ts
│   │   │   ├── webhooks/stripe/route.ts
│   │   │   └── health/route.ts
│   │   ├── layout.tsx  globals.css  not-found.tsx  error.tsx
│   ├── modules/                          # Domain modules (business logic lives here)
│   │   ├── organizations/
│   │   │   ├── service.ts                # create, rename, invite, changeRole… (authz-checked inputs)
│   │   │   ├── queries.ts                # read functions for RSC (take TenantContext)
│   │   │   ├── actions.ts                # Server Actions → service
│   │   │   ├── schemas.ts                # Zod input schemas (or re-export from packages/shared)
│   │   │   ├── components/               # Module-specific UI (MembersTable, InviteDialog…)
│   │   │   └── *.test.ts
│   │   ├── profile/  projects/  integrations/  analysis/  issues/
│   │   ├── dashboard/  reports/  notifications/  billing/  settings/  admin/
│   ├── components/
│   │   ├── ui/                           # shadcn/ui primitives (generated, owned by us)
│   │   ├── layout/                       # AppShell, Sidebar, OrgSwitcher, PageHeader
│   │   ├── charts/                       # Recharts wrappers (TrendChart, CategoryBreakdown) — client components
│   │   ├── data-table/                   # Generic table w/ server-side pagination/filter params
│   │   └── feedback/                     # EmptyState, ErrorState, Skeletons, Toaster
│   ├── server/                           # Server-only infrastructure (import 'server-only')
│   │   ├── auth/                         # Auth library config, getSession(), getRequestContext()
│   │   ├── authz/                        # permissions.ts, requireOrgMember(), TenantContext
│   │   ├── db.ts                         # Prisma client instance for web
│   │   ├── http/                         # apiHandler(), action(), error mapping, rate limiting
│   │   ├── storage.ts                    # Presigned URL helpers
│   │   └── entitlements.ts               # getEntitlements(), assertWithinLimit()
│   ├── lib/                              # Client-safe utilities (formatters, cn(), url builders)
│   ├── hooks/                            # Client hooks (usePolling, useDebouncedValue)
│   └── middleware.ts                     # Headers, request ID, auth redirect (UX only)
├── public/
├── components.json                       # shadcn config
├── next.config.ts
└── package.json
```

### Rules
- `app/**` files are thin: fetch via `modules/*/queries.ts`, render components, wire actions. No Prisma, no business rules.
- `modules/*` may import from `server/*`, `packages/*`, and other modules' **`service.ts`/`queries.ts` only** (never another module's internals or components' internals).
- `server/*` and `modules/*/service.ts` start with `import 'server-only'`.
- Client components (`'use client'`) live in `components/` or `modules/*/components/` and receive serializable props; they never import from `server/`.
- Framer Motion is used in leaf client components for meaningful transitions (page/route transitions in marketing, list reorder, dialogs) and respects `prefers-reduced-motion`.

## 3. `apps/worker` structure

```
apps/worker/src/
├── main.ts                    # boot: env validation, logger, pg-boss start, register consumers, graceful shutdown
├── consumers/
│   ├── analysis-run.ts        # orchestrates one run through the state machine
│   ├── repository-sync.ts
│   ├── dependency-advisories.ts
│   ├── report-generate.ts
│   ├── notification-send.ts
│   └── maintenance.ts         # retention, stale-run reaper, schedule tick
├── source/                    # fetch from provider / storage into workspace dir
├── sandbox/
│   ├── driver.ts              # SandboxDriver interface (docker | process)
│   ├── docker-driver.ts
│   └── process-driver.ts      # local dev only
├── ingest/                    # validate ScanResult, fingerprint lifecycle, bulk upserts, summaries
├── advisories/                # OSV + registry clients, cache
└── tenant.ts                  # systemTenant(orgId) for worker-side tenant scoping
```

## 4. Engine packages

```
packages/analysis-core/src/
├── pipeline/          # discover.ts, classify.ts, run.ts (orchestrates adapters), normalize.ts
├── model/             # FileModel, FunctionModel, FileFacts types
├── metrics/           # cyclomatic.ts, cognitive.ts, nesting.ts, loc.ts (driven by LanguageProfile)
├── rules/             # core rules: complexity/, size/, structure/, naming/, maintainability/, smell/
├── crossfile/         # duplication/, dead-code/ (module graph, reachability)
├── adapter.ts         # LanguageAdapter interface
├── registry.ts        # installed adapters → support matrix
├── fingerprint.ts
├── result-schema.ts   # Zod ScanResult (sandbox ↔ orchestrator contract)
└── index.ts

packages/analyzer-javascript/
├── src/ (adapter.ts, profile.ts, model-builder.ts, resolver/ (tsconfig paths, exports), rules/react/)
├── grammars/          # pinned .wasm grammars (checksummed)
└── test/fixtures/<rule>/{positive,negative}/…
```

## 5. Naming conventions

| Thing | Convention | Example |
|---|---|---|
| Files & folders | kebab-case | `analysis-run.ts`, `trend-chart.tsx` |
| React components | PascalCase export, kebab-case file | `export function TrendChart` in `trend-chart.tsx` |
| Hooks | `useX` | `usePolling` |
| Server Actions | `<verb><Noun>Action` | `inviteMemberAction` |
| Service functions | `<verb><Noun>` | `inviteMember`, `triggerAnalysis` |
| Query functions | `get…` (single) / `list…` (many) | `getProject`, `listIssues` |
| Zod schemas | `<Name>Schema`, inferred type `<Name>` | `CreateProjectInputSchema` → `CreateProjectInput` |
| Job names | `domain.action` | `analysis.run` |
| Rule IDs | `group/name` | `complexity/cognitive` |
| Permissions | `resource:action` | `issue:triage` |
| Env vars | `SCREAMING_SNAKE`, prefixed by area | `DATABASE_URL`, `GITHUB_APP_ID`, `SANDBOX_DRIVER` |
| DB tables | snake_case plural via `@@map` | `analysis_runs` |
| Booleans | `is/has/should` prefix | `isPrivate` |

## 6. TypeScript configuration

`packages/tsconfig/base.json`:
```jsonc
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "useUnknownInCatchVariables": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "module": "NodeNext", "moduleResolution": "NodeNext",
    "target": "ES2023",
    "skipLibCheck": true
  }
}
```
Next.js app extends `nextjs.json` (`moduleResolution: "Bundler"`, `jsx: "preserve"`). No `any` (lint error), no non-null assertions without a comment, `@ts-expect-error` requires a description.

## 7. Tooling and scripts

| Root script | Does |
|---|---|
| `pnpm dev` | turbo: web + worker in watch mode (requires `pnpm infra:up`) |
| `pnpm infra:up` / `infra:down` | Docker Compose: Postgres, MinIO, Mailpit |
| `pnpm db:migrate` / `db:seed` / `db:studio` | Prisma via `packages/db` |
| `pnpm lint` / `typecheck` / `test` / `test:e2e` / `build` | turbo pipelines, cached |
| `pnpm scan <path>` | Run `scanner-cli` locally against a directory (dev tool) |

Pre-commit (lefthook or husky + lint-staged): prettier, eslint on staged files, gitleaks.

## 8. Architecture Decision Records

Significant decisions are recorded in `docs/adr/NNNN-title.md` (context, decision, consequences). Initial ADRs to write in Phase 02 from these docs: monorepo & tooling, modular monolith, tenancy model, pg-boss, tree-sitter, sandbox model, auth library.
