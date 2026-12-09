# Code Debt Radar — API Design

> Status: **Draft for approval (Phase 01)** · Last updated: 2026-12-07
> Related: [SYSTEM_ARCHITECTURE §4, §9](./SYSTEM_ARCHITECTURE.md) · [SECURITY_PLAN](./SECURITY_PLAN.md) · [DATABASE_SCHEMA](./DATABASE_SCHEMA.md)

## 1. Three interface types, one service layer

| Interface | Used by | Location | Auth |
|---|---|---|---|
| **React Server Components (reads)** | App UI pages | `app/(app)/**/page.tsx` → `modules/*/queries.ts` | Session cookie |
| **Server Actions (UI mutations)** | App UI forms/buttons | `modules/*/actions.ts` | Session cookie + Next.js origin check |
| **REST Route Handlers `/api/v1`** | Public API, CLI, CI integrations, client-side polling | `app/api/v1/**/route.ts` | Session cookie **or** API key (`Authorization: Bearer cdr_…`) |
| **Webhooks** | GitHub, Stripe | `app/api/webhooks/{provider}/route.ts` | Provider signature |
| **Internal health** | Load balancer, uptime checks | `app/api/health/route.ts` | None (no data) |

All five call the same `modules/*/service.ts` functions. Any capability exposed in both UI and API has exactly one implementation.

**There is no internal HTTP API between web and worker.** They communicate through the database and the job queue. The sandbox communicates with the orchestrator only through files on a mounted volume.

## 2. REST conventions

### 2.1 URLs
- Base: `/api/v1`. Breaking changes → `/api/v2`; additive changes stay in v1.
- Resources are plural nouns, kebab-case: `/projects`, `/analysis-runs`, `/api-keys`.
- **Tenant is explicit in the path:** `/api/v1/orgs/{orgId}/…`. Authorization resolves membership from `orgId` *before* loading any resource, and every child lookup filters by both `orgId` and the child ID.
- IDs (not slugs) in API paths; slugs are a UI concern and can change.
- Actions that don't map to CRUD use a sub-resource verb: `POST /analysis-runs/{runId}/cancel`.

### 2.2 Methods and status codes

| Method | Use | Success |
|---|---|---|
| `GET` | Read | `200` |
| `POST` | Create / trigger action | `201` (with `Location`) or `202` for async (analysis, report) |
| `PATCH` | Partial update | `200` |
| `DELETE` | Delete | `204` |

Errors: `400 VALIDATION_FAILED` · `401 UNAUTHENTICATED` · `403 FORBIDDEN` (only when the caller can already see the resource exists, e.g. viewer trying to edit) · `404 NOT_FOUND` (also for other tenants' resources) · `409 CONFLICT` · `402 PLAN_LIMIT_EXCEEDED` · `412 PRECONDITION_FAILED` · `422` not used (validation is 400) · `429 RATE_LIMITED` · `500 INTERNAL` · `502 INTEGRATION_ERROR`.

### 2.3 Envelope

Success:
```json
{ "data": { ... } }
{ "data": [ ... ], "page": { "nextCursor": "eyJ…", "hasMore": true } }
```

Error:
```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request body is invalid.",
    "details": { "fieldErrors": { "name": ["Required"] } },
    "requestId": "req_01J…"
  }
}
```
`X-Request-Id` header is always returned.

### 2.4 Pagination, filtering, sorting
- **Cursor pagination** for all list endpoints: `?limit=50&cursor=…` (max `limit` 200). Cursor is an opaque, signed, base64url-encoded `{sortKey, id}`.
- Filters as query params, repeated for multi-value: `?severity=HIGH&severity=CRITICAL&category=COMPLEXITY&status=OPEN`.
- Sorting: `?sort=-severity,effortMinutes` (prefix `-` = desc), whitelisted per endpoint.
- Sparse responses not supported in v1 (keep it simple).

### 2.5 Validation
Every handler parses `params`, `searchParams`, and body with Zod schemas from `packages/shared/src/api/`. The same schemas generate the OpenAPI document (via `zod-openapi` or equivalent) published at `/api/v1/openapi.json` (P1).

### 2.6 Idempotency
`POST` endpoints that create side effects accept `Idempotency-Key` header (stored 24h per org+key). Analysis triggers additionally dedupe by `(projectId, commitSha, configHash)`.

### 2.7 Rate limiting
Per API key / per user, token bucket stored in Postgres (P0) or Redis (later): default 600 req/min read, 60 req/min write, 10 analysis triggers/min per org. Response headers `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`.

### 2.8 Handler skeleton

```ts
// app/api/v1/orgs/[orgId]/projects/route.ts
export const GET = apiHandler({
  params: z.object({ orgId: IdSchema }),
  query: ListProjectsQuerySchema,
  permission: 'project:read',
  async handle({ tenant, query }) {
    return listProjects(tenant, query);            // returns { items, nextCursor }
  },
});
```
`apiHandler` (in `apps/web/src/server/http/`) handles: auth (session or API key), `requireOrgMember`, Zod parsing, rate limiting, error mapping, request logging, `X-Request-Id`.

## 3. Endpoint catalog (v1)

Permissions refer to the matrix in [SECURITY_PLAN §3](./SECURITY_PLAN.md#3-authorization).

### 3.1 Current user
| Method | Path | Description |
|---|---|---|
| GET | `/me` | Current user, memberships (orgs + roles) |
| PATCH | `/me` | Update name, timezone |
| DELETE | `/me` | Request account deletion (blocked if sole owner of a team org) |
| GET | `/me/notifications` | Paginated notifications |
| POST | `/me/notifications/read` | Mark read (`{ ids }` or `{ all: true }`) |

### 3.2 Organizations & members
| Method | Path | Permission |
|---|---|---|
| POST | `/orgs` | authenticated |
| GET | `/orgs/{orgId}` | `org:read` |
| PATCH | `/orgs/{orgId}` | `org:update` |
| DELETE | `/orgs/{orgId}` | `org:delete` (owner) |
| GET | `/orgs/{orgId}/members` | `member:read` |
| PATCH | `/orgs/{orgId}/members/{membershipId}` | `member:update` (role change) |
| DELETE | `/orgs/{orgId}/members/{membershipId}` | `member:remove` (or self-leave) |
| GET/POST | `/orgs/{orgId}/invitations` | `member:invite` |
| DELETE | `/orgs/{orgId}/invitations/{invitationId}` | `member:invite` |
| POST | `/invitations/accept` | authenticated; body `{ token }` |

### 3.3 Integrations
| Method | Path | Description |
|---|---|---|
| GET | `/orgs/{orgId}/integrations/github/install-url` | Returns GitHub App install URL with signed `state` (orgId + nonce) |
| GET | `/integrations/github/callback` | Install callback; verifies `state`, links installation to org |
| GET | `/orgs/{orgId}/repositories` | Repositories available via installations |
| POST | `/orgs/{orgId}/repositories/sync` | Enqueue `repository.sync` (202) |

### 3.4 Projects
| Method | Path | Permission |
|---|---|---|
| GET | `/orgs/{orgId}/projects` | `project:read` |
| POST | `/orgs/{orgId}/projects` | `project:create` (entitlement: maxProjects) |
| GET | `/orgs/{orgId}/projects/{projectId}` | `project:read` |
| PATCH | `/orgs/{orgId}/projects/{projectId}` | `project:update` |
| DELETE | `/orgs/{orgId}/projects/{projectId}` | `project:delete` |
| GET | `/orgs/{orgId}/projects/{projectId}/config` | `project:read` |
| PUT | `/orgs/{orgId}/projects/{projectId}/config` | `project:update` (creates new config version) |
| POST | `/orgs/{orgId}/projects/{projectId}/uploads` | `analysis:trigger` → returns presigned PUT URL + `uploadId` |
| POST | `/orgs/{orgId}/projects/{projectId}/uploads/{uploadId}/complete` | `analysis:trigger` → verifies object, enqueues analysis (202) |

### 3.5 Analysis runs
| Method | Path | Notes |
|---|---|---|
| POST | `/orgs/{orgId}/projects/{projectId}/analysis-runs` | Trigger; body `{ branch?, commitSha? }`; 202 with run. Entitlement: monthly analyses, LOC |
| GET | `/orgs/{orgId}/projects/{projectId}/analysis-runs` | History, newest first |
| GET | `/orgs/{orgId}/analysis-runs/{runId}` | Status + summary (polled by UI while running) |
| POST | `/orgs/{orgId}/analysis-runs/{runId}/cancel` | Cancel queued/running |
| GET | `/orgs/{orgId}/analysis-runs/{runId}/diagnostics` | Skipped files, parse errors |
| GET | `/orgs/{orgId}/analysis-runs/{runId}/files` | File metrics (hotspots), sortable |
| GET | `/orgs/{orgId}/analysis-runs/{runId}/dependencies` | Dependency snapshot |
| GET | `/orgs/{orgId}/analysis-runs/{runId}/diff?base={runId}` | New / resolved / reopened issues between runs |

### 3.6 Issues
| Method | Path | Notes |
|---|---|---|
| GET | `/orgs/{orgId}/projects/{projectId}/issues` | Filters: `status, severity, category, ruleId, confidence, path (prefix), q, firstDetectedAfter`; sort: `severity, effortMinutes, firstDetectedAt, filePath` |
| GET | `/orgs/{orgId}/issues/{issueId}` | Detail + rule docs + events |
| PATCH | `/orgs/{orgId}/issues/{issueId}` | `{ status: ACKNOWLEDGED|WONT_FIX|FALSE_POSITIVE|OPEN, reason? }` (`issue:triage`) |
| POST | `/orgs/{orgId}/projects/{projectId}/issues/bulk-update` | `{ issueIds[] ≤ 500, status, reason }` |
| GET | `/orgs/{orgId}/projects/{projectId}/issues/summary` | Aggregates for current state (by category/severity/directory) |

### 3.7 Dashboard & trends
| Method | Path | Notes |
|---|---|---|
| GET | `/orgs/{orgId}/dashboard` | All projects with latest rating/score/trend delta |
| GET | `/orgs/{orgId}/projects/{projectId}/trends?metric=debtMinutes&from=&to=` | Series from run summaries |

### 3.8 Reports & exports
| Method | Path | Notes |
|---|---|---|
| POST | `/orgs/{orgId}/projects/{projectId}/reports` | `{ runId, format }` → 202; `report.generate` job |
| GET | `/orgs/{orgId}/reports/{reportId}` | Status |
| GET | `/orgs/{orgId}/reports/{reportId}/download` | 302 to 5-minute signed URL (audit-logged) |

CSV/JSON exports of ≤ 10k issues may stream synchronously from `GET …/issues/export?format=csv` (P0); larger ones go through reports.

### 3.9 Billing
| Method | Path | Notes |
|---|---|---|
| GET | `/orgs/{orgId}/billing` | Plan, status, entitlements, usage |
| POST | `/orgs/{orgId}/billing/checkout` | Create Stripe Checkout session (owner only) |
| POST | `/orgs/{orgId}/billing/portal` | Create Stripe Customer Portal session (owner only) |

### 3.10 API keys & audit
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/orgs/{orgId}/api-keys` | Secret shown **once** on creation |
| DELETE | `/orgs/{orgId}/api-keys/{keyId}` | Revoke |
| GET | `/orgs/{orgId}/audit-logs` | Owner/Admin |

### 3.11 Platform admin (staff only)
`/api/admin/*` — separate route tree, requires `User.platformRole ∈ {SUPPORT, ADMIN}` **and** a recent re-authentication; every call audit-logged with `actorType=platform_admin`. Not part of the public API or OpenAPI doc.

## 4. Webhooks (inbound)

| Path | Verification | Handling |
|---|---|---|
| `POST /api/webhooks/github` | `X-Hub-Signature-256` HMAC-SHA256 with webhook secret, constant-time compare, raw body | Dedupe via `WebhookDelivery(id = X-GitHub-Delivery)`; respond `202` within 1s; enqueue work. Events: `push` (tracked branch → analysis), `installation*`, `repository` (renamed/deleted/transferred), `github_app_authorization` (revoked) |
| `POST /api/webhooks/stripe` | `Stripe-Signature` via Stripe SDK, raw body, 5-min tolerance | Dedupe by event id; handle `checkout.session.completed`, `customer.subscription.*`, `invoice.payment_failed` |

Webhook handlers never trust payload fields for tenant resolution beyond lookups: e.g. the org for a push is found via `GitInstallation.externalId` → `organizationId`, then `Repository.externalId`.

## 5. Server Actions conventions

```ts
// modules/projects/actions.ts
'use server';
export const updateProjectAction = action({
  input: UpdateProjectInputSchema,          // includes orgId, projectId
  permission: 'project:update',
  async run({ tenant, input }) {
    const project = await updateProject(tenant, input);
    revalidatePath(`/${tenant.orgSlug}/projects/${project.slug}`);
    return project;
  },
});
```
- Return type: `ActionResult<T> = { ok: true; data: T } | { ok: false; error: { code; message; fieldErrors? } }`.
- Never trust hidden form fields for authorization — `orgId`/`projectId` from input are *re-verified* via `requireOrgMember` and tenant-scoped lookups.
- Used with `useActionState` / react-hook-form + Zod resolver on the client for instant validation; server re-validates.

## 6. Real-time updates

- P0: the run page polls `GET /analysis-runs/{runId}` every 2s while status is non-terminal (with backoff to 10s), and the projects list revalidates on focus.
- P1: Server-Sent Events endpoint `/api/v1/orgs/{orgId}/events` fed by Postgres `LISTEN/NOTIFY` for run status and notifications. No WebSockets needed.

## 7. Worker ↔ sandbox contract (not HTTP, but an API)

The sandbox writes `/output/result.json` conforming to `ScanResultSchema` (versioned, `schemaVersion: 1`), defined in `packages/analysis-core/src/result-schema.ts`. The orchestrator:
1. Enforces a max size (e.g. 200 MB uncompressed) before reading.
2. Parses with Zod (strict: unknown keys rejected, string lengths bounded, paths must be relative and normalized, line numbers bounded).
3. Rejects unknown `schemaVersion`.
Full shape in [ANALYSIS_ENGINE_DESIGN §9](./ANALYSIS_ENGINE_DESIGN.md#9-normalized-result-format).
