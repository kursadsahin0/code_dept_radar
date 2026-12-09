# Phase 06 — Project Management & GitHub Integration

What Phase 06 added: full project management on the database, and linking GitHub repositories to projects. The GitHub side is described in [GITHUB_INTEGRATION.md](GITHUB_INTEGRATION.md).

Out of scope, and not built: the analysis engine, debt detection, analysis results. Project pages show real analysis rows if any exist and an honest empty state otherwise; nothing in this phase creates an analysis.

## 1. Pages

| Route | Content |
|---|---|
| `/projects` | List: name, description, repository, default branch, language, sync status and last sync, latest analysis (only if a real one exists), status, created. Search by name; sort by newest / last synced / name; filter by repository (all / linked / none) and status (active / archived). Filters live in the URL. |
| `/projects/new` | Name, description, GitHub repository picker (search + pagination), analysis configuration. Without a GitHub connection the picker is replaced by a notice and an optional, unverified repository URL. |
| `/projects/[projectId]` | **Overview** — score, open issues, lines of code (all "—" until an analysis completes), repository summary, latest analysis, details. |
| `/projects/[projectId]/repository` | **Repository** — metadata, sync status, *Sync now* / *Retry sync*, *Change repository*, *Unlink*. States: no repository, reference only, access revoked, last sync failed. |
| `/projects/[projectId]/analyses` | **Analysis history** — rows of `analyses` for the project, or "No analyses yet". |
| `/projects/[projectId]/settings` | **Settings** — general (name, description), analysis configuration, danger zone (archive / restore, delete). |
| `/settings/integrations` | GitHub card: status, account, connected date and by whom, repository access, linked repositories, connect / disconnect. |

The old "New project" dialog was replaced by `/projects/new`; the dashboard and command menu link there.

## 2. Data model

Migration `20261207190000_p06_projects_github` (hand-edited to backfill existing rows before constraints are applied).

**Project** — added `status` (`ACTIVE` / `ARCHIVED`, changed together with `archivedAt`), `analysisBranch`, `ignoredPaths`; `repositoryId` is now **unique**.

**Repository** — added `connectionId`, `externalId`, `owner`, `name`, `description`, `visibility` (replaces `isPrivate`), `primaryLanguage`, `syncStatus`, `syncError`, `lastSyncedAt`, `accessRevokedAt`. `url` is GitHub's `html_url`. Unique: `[organizationId, provider, fullName]`, `[connectionId, externalId]`.

**GitHubConnection** (`github_connections`) — one GitHub App installation linked to an organization: `organizationId`, `installationId` (unique), `accountId`, `accountLogin`, `accountType`, `repositorySelection`, `status` (`ACTIVE` / `SUSPENDED` / `REVOKED`), `tokenCiphertext`, `tokenExpiresAt`, `connectedById`, timestamps. This is the `GitInstallation` model of `DATABASE_SCHEMA.md` under the name the Phase 06 brief uses; it holds no user OAuth token.

**WebhookDelivery** (`webhook_deliveries`) — delivery id as primary key, for idempotency.

Decisions:

- **One repository, one project.** Enforced by the unique index and checked in the service with a message naming the other project. A repository row lives and dies with its project link.
- **Name uniqueness** is among the *active* projects of an organization, case-insensitive, enforced in the service inside the transaction. Archived projects keep their name; restoring into a taken name is refused. **Slugs** are unique per organization in the database and get a random suffix when taken.
- **Analysis configuration** (`analysisBranch`, `ignoredPaths`) is stored for Phase 07. Nothing reads it yet, and the UI says so.
- **URL-only repositories** (kept from Phase 04 for deployments without GitHub) have `connectionId = null`, are labelled "Reference only", and cannot be synced.

## 3. Backend

Server actions (the project's existing approach) in `modules/projects/actions.ts` and `modules/github/actions.ts`, each: session → active organization and role from the database → Zod validation → service → `AppError` mapped to a safe, translated message.

| Operation | Service function | Permission |
|---|---|---|
| List / get projects | `listProjects`, `countProjects`, `getProject` | `project:read` |
| Create | `createProject` | `project:create` |
| Update, analysis settings | `updateProject`, `updateAnalysisSettings` | `project:update` |
| Archive / restore | `archiveProject`, `restoreProject` | `project:archive` |
| Delete | `deleteProject` | `project:delete` |
| Link / unlink / sync repository | `linkRepository`, `unlinkRepository`, `syncRepository` | `project:update` |
| List repositories | `listGitHubRepositories` | `integration:read` |
| Start / complete connect, disconnect | `startGitHubConnect`, `completeGitHubConnect`, `disconnectGitHub` | `integration:manage` |

Roles: `project:update`, `project:create`, `integration:read` — owner, admin, member. `project:archive`, `project:delete`, `integration:manage` — owner, admin.

HTTP routes: `GET /api/integrations/github/callback` (303 redirects), `POST /api/webhooks/github` (200 / 400 / 401 / 413 / 500 / 503).

Error codes: `FORBIDDEN` (role), `NOT_FOUND` (also for other organizations' resources, so existence is not revealed), `CONFLICT` (name, repository already linked, sync running), `INVALID`, `UNAVAILABLE` (GitHub unreachable, rate limited, not configured). `AppError` gained `params` (message placeholders) and `field` (returned as a field error).

## 4. Tenant isolation

Every query filters by `organizationId` taken from the server-side context. A project, connection or repository id from another organization behaves as "not found" for reads and writes; `tests/projects.test.ts` and `tests/github.test.ts` cover each operation.

## 5. Tests

`cd apps/web && npx vitest run` — 168 tests in 11 files (71 new).

- `projects.test.ts` — create, list (search, filters, sort), update, archive / restore, name collision, slug reuse, cross-organization access, roles, non-member, validation.
- `github.test.ts` — configuration fail-closed, encryption, connect start, state verification, connect completion, listing and pagination, search, token caching and non-leakage, rate limit, linking and re-linking, sync states, disconnect, webhooks, real HTTP client with stubbed `fetch`.
- `github-routes.test.ts` — callback route (valid, bad / missing / foreign state, malformed, role, signed out) and webhook route (signature, idempotency, bad input).

Three Phase 04 tests were updated to the new rules (duplicate project name in one organization and a second project on the same repository URL are now rejected; schema output has the new fields).

## 6. Known gaps

- The GitHub flow was not run against github.com (needs a GitHub App; see GITHUB_INTEGRATION.md §2).
- The project list is not paginated (search and filters only).
- No audit log entries for project and integration changes.
- Repository sync runs inside the request; there is no background job or scheduled re-sync.
