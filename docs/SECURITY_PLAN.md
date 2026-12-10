# Code Debt Radar — Security Plan

> Status: **Draft for approval (Phase 01)** · Last updated: 2026-12-07
> Related: [SYSTEM_ARCHITECTURE](./SYSTEM_ARCHITECTURE.md) · [API_DESIGN](./API_DESIGN.md) · [ANALYSIS_ENGINE_DESIGN](./ANALYSIS_ENGINE_DESIGN.md)

## 1. Assets and threat model

### 1.1 Assets (most → least sensitive)
1. **Customer source code** (transiently present during analysis; snippets optionally stored).
2. **Repository access credentials** (GitHub App private key, installation tokens, provider OAuth tokens).
3. Analysis results (reveal architecture weaknesses, vulnerable dependencies — useful to attackers).
4. User accounts, sessions, API keys.
5. Billing linkage (Stripe IDs; we never store card data).

### 1.2 Adversaries
| Adversary | Goal | Primary vectors |
|---|---|---|
| Malicious repository author | Escape the scanner; steal credentials; attack other tenants; DoS | Crafted files, archive bombs, symlinks, parser exploits, resource exhaustion, malicious `.debtradar.yml` |
| Malicious/curious tenant user | Read another org's data | IDOR, broken authorization, cache poisoning, webhook spoofing |
| External attacker | Account takeover, data theft | Credential stuffing, CSRF, XSS, SSRF, leaked secrets, dependency compromise |
| Insider / compromised staff account | Bulk data access | Overbroad admin tooling |

### 1.3 Trust boundaries

```
 [Internet] ──TLS──▶ [Web app]  ── holds: session secrets, DB creds, Stripe/GitHub webhook secrets
                         │
                         ▼
                   [PostgreSQL / Object storage]   ◀── tenant isolation boundary (orgId everywhere)
                         ▲
                         │
                 [Orchestrator worker] ── holds: DB creds, GitHub App key, storage creds
                         │   ▲
   ══════════════════════╪═══╪═══════ SANDBOX BOUNDARY (strongest) ════════════════════
                         ▼   │ result.json (validated)
                 [Scanner sandbox] ── holds: NOTHING. No network, no secrets, read-only source.
```

The **sandbox boundary is the most important control** in the system: everything on the sandbox side is assumed compromised.

## 2. Authentication

- Identity: Google sign-in through Firebase Authentication. The server verifies the Firebase ID token (signature, expiry, revocation, provider `google.com`, verified email) with the Firebase Admin SDK. As built: no passwords are stored, database sessions validated on every request, opaque 256-bit session tokens whose SHA-256 hash is stored (never the token), HttpOnly SameSite=Lax cookies (Secure over https), Origin check on the session endpoint for CSRF, database-backed rate limit (10 attempts per client per 15 minutes) on sign-in. The service account key is read from a file outside the repository (`FIREBASE_SERVICE_ACCOUNT_PATH`).
- Providers: Google via Firebase (live). GitHub OAuth remains planned for repository connection only. No passwords at all → no password storage, reset flows, or credential-stuffing surface. The client IP used for rate limiting comes from `X-Forwarded-For` and is trusted only behind a proxy that sets it.
- **Database sessions** (not stateless JWT) so sessions can be revoked server-side (sign out everywhere, admin revocation, account deletion).
- Cookies: `__Host-` prefix, `Secure`, `HttpOnly`, `SameSite=Lax`, 30-day rolling expiry, rotated on privilege change.
- Magic links: single-use, 10-minute expiry, token hashed at rest, rate-limited per email and per IP.
- OAuth `state`/PKCE handled by the library; account linking only for verified emails.
- **API keys:** format `cdr_live_<prefix>_<32 bytes base62>`; only SHA-256 hash stored; scoped to one org and a scope list; optional expiry; shown once; `lastUsedAt` tracked; revocable; creation audit-logged.
- Platform admins: must have 2FA enforced at the identity provider (GitHub org with required 2FA) and re-authenticate within the last 15 minutes for admin routes.

## 3. Authorization

### 3.1 Model
RBAC per organization membership. Permissions are strings; roles map to permission sets in **one file** (`apps/web/src/server/authz/permissions.ts`). UI hides actions the user cannot take, but the **server always decides**.

| Permission | OWNER | ADMIN | MEMBER | VIEWER |
|---|:-:|:-:|:-:|:-:|
| `org:read` | ✓ | ✓ | ✓ | ✓ |
| `org:update` (name, settings) | ✓ | ✓ | | |
| `org:delete`, `org:transfer` | ✓ | | | |
| `member:read` | ✓ | ✓ | ✓ | ✓ |
| `member:invite`, `member:remove`, `member:update` | ✓ | ✓ (cannot grant/alter OWNER) | | |
| `billing:manage` | ✓ | | | |
| `billing:read` | ✓ | ✓ | | |
| `integration:manage` | ✓ | ✓ | | |
| `project:create`, `project:update`, `project:delete` | ✓ | ✓ | ✓ (create/update; delete own) | |
| `project:read`, `issue:read`, `analysis:read` | ✓ | ✓ | ✓ | ✓ |
| `analysis:trigger`, `analysis:cancel` | ✓ | ✓ | ✓ | |
| `issue:triage` (status changes) | ✓ | ✓ | ✓ | |
| `report:create`, `export:create` | ✓ | ✓ | ✓ | ✓ (export only) |
| `apikey:manage`, `audit:read` | ✓ | ✓ | | |

Invariants: an org always has ≥ 1 OWNER; you cannot raise anyone above your own role; personal orgs have exactly one OWNER and no invitations.
P2 Teams: additional filter — if a project has `ProjectTeamAccess` rows, MEMBER/VIEWER need membership in one of those teams (OWNER/ADMIN bypass).

### 3.2 Enforcement
```ts
const tenant = await requireOrgMember(ctx, orgId, 'project:update');   // throws NOT_FOUND / FORBIDDEN
const project = await projectsRepo(tenant).findById(projectId);        // WHERE organizationId = tenant.orgId
```
- `TenantContext` is a branded type only creatable by `requireOrgMember` (or the worker's `systemTenant(orgId)` for job processing).
- Every tenant-scoped query includes `organizationId` — enforced by the Prisma tenant extension, which throws if a tenant model is queried without it.
- Cross-tenant references are verified: e.g. creating a project with `repositoryId` checks the repository's `organizationId` matches.
- Resource IDs from other tenants return 404, indistinguishable from nonexistent.
- **CI tenant-isolation suite**: seeds two orgs and asserts every API route/service rejects access across them (generated from the route list so new routes are covered automatically).

## 4. Input validation and web security

- Zod validation at every boundary (see API_DESIGN §2.5). Unknown keys stripped (API) or rejected (sandbox output).
- **XSS:** React escaping by default; no `dangerouslySetInnerHTML` except for rule docs rendered from our own markdown through a sanitizer (allowlist). Code snippets rendered as text with a client-side highlighter that does not inject HTML from content.
- **CSP:** nonce-based `script-src`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`, `connect-src` limited to self + Sentry + Stripe. Plus `Strict-Transport-Security` (preload), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` minimal.
- **CSRF:** Server Actions verify `Origin`; `SameSite=Lax` cookies; REST mutations with cookie auth require same-origin `Origin` header; API-key requests are not cookie-based.
- **SSRF:** the web app makes outbound requests only to fixed hosts (GitHub API, Stripe, email provider). No user-supplied URLs are fetched server-side. Repository URLs come from provider APIs, not user input.
- **Open redirects:** `callbackUrl` restricted to same-origin relative paths.
- **File uploads:** direct-to-storage presigned PUT, content-length bounded, key generated server-side, object never served back to browsers.
- **Rate limiting:** auth endpoints, invitation sending, analysis triggers, API (see API_DESIGN §2.7).
- **Mass assignment:** services accept explicit DTOs; never spread request bodies into Prisma `data`.

## 5. Analysis sandbox

**Principle: customer code is data. It is never executed — and the process that reads it is treated as compromised anyway.**

### 5.1 What never happens
- No `npm/pnpm/yarn install`, `pip install`, `mvn`, `gradle`, `composer`, `go build`, `make`, test runs, or any script/hook from the repository.
- No git hooks (`core.hooksPath=/dev/null`), no submodule fetch, no LFS smudge, no `file://` protocol.
- No `eval`/dynamic `require` of repo content; config files (`tsconfig.json`, `package.json`, `.debtradar.yml`) are parsed as data with size limits. JavaScript config files (`*.config.js`) are **never** loaded.

### 5.2 Isolation controls (production)
| Control | Setting |
|---|---|
| Unit of isolation | One ephemeral container (or microVM) per analysis run, destroyed afterward |
| Runtime | gVisor (`runsc`) or Firecracker microVM — user-space kernel / hardware virtualization to reduce kernel attack surface |
| Network | **None** (`--network none`). Source is fetched by the orchestrator beforehand. |
| Filesystem | Read-only root FS; source mounted **read-only**; `/output` writable volume with size quota; `/tmp` tmpfs with size quota |
| User | Non-root UID, no capabilities (`--cap-drop ALL`), `no-new-privileges`, seccomp default (or stricter) profile |
| Resources | CPU quota, memory limit (OOM → `RESOURCE_LIMIT`), `pids-limit` (e.g. 256), wall-clock timeout enforced by orchestrator (kill) |
| Secrets | Empty environment except non-sensitive options (correlation ID, limits). No cloud metadata access (blocked at network layer even if network were enabled). |
| Image | Minimal distroless Node image, pinned by digest, built in CI, signed; contains only `scanner-cli` + grammars |
| Output | Single result file + cache entries, size-capped; orchestrator validates with strict Zod before use; treated as untrusted |
| Host | Dedicated worker node pool for sandboxes — never co-located with the web app; nodes recycled regularly |

### 5.3 Process sandbox (implemented; development and current deployments)
The worker runs every archive in a **separate Node.js process** (`apps/web/src/server/analysis/sandbox/`), the child that reads the archive, discovers its files, parses them and runs the debt rules. The process has no database, GitHub or encryption access and is started with:

| Control | How it is enforced |
|---|---|
| Environment | Empty: `env: {}` at spawn. No `DATABASE_URL`, GitHub key, encryption key or Firebase account reaches the child (tested). The operating system may add platform variables. |
| File system | Node.js permission model (`--permission`): read access to the child's own bundle and to the one archive path. Reading any other file (including `.env`), writing, and creating processes fail with `ERR_ACCESS_DENIED` (tested). |
| Code | A single bundle built by `scripts/build-sandbox.mjs`. It loads no TypeScript, no loader and no `esbuild` at run time, so the permission model can stay on. |
| Memory and time | `--max-old-space-size=768`; the worker kills the process (SIGKILL) at the job deadline or on cancellation. |
| Channel | Node IPC only. The child accepts one start message and sends stages, file batches and one result. |

**Not enforced by this layer:** network access. The permission model does not govern sockets, so a parser flaw could still open a connection. Failure of this kind is contained only by a network-less boundary, which is required before production (below).

**Production boundary (`SANDBOX_MODE=container`):** the same child runs in a container from `docker/scanner.Dockerfile` with `--network none`, a read-only root file system, the archive folder mounted read-only, a non-root user (10001), `--cap-drop ALL`, `no-new-privileges`, and memory and pids limits (`containerArguments` in `runner.ts`). The protocol is the same over stdio. The process driver (`ipc`) is a development and defense-in-depth layer, not the production boundary. Status: the arguments and the stdio protocol are tested; the image itself has not been built or run in this repository's CI, because it needs a Docker host.

### 5.4 In-process defenses (defense in depth)
- Symlinks never followed; paths normalized and verified under the root.
- Archive extraction with traversal, entry-count, size, and ratio limits.
- Per-file size and parse timeouts; WASM parser memory bounded.
- No regexes with catastrophic backtracking on untrusted input (lint rule + `re2`-style safe patterns where needed).
- All loops over input bounded (max issues, max tokens per file, max clone instances).

## 6. Secrets management

- **No secrets in source control.** `.env*` (except `.env.example` with placeholders) in `.gitignore`; **gitleaks** in pre-commit and CI.
- Env vars validated at startup with Zod (`packages/config/env`) — process refuses to start on missing/malformed secrets; separate schemas for web/worker/sandbox (sandbox schema has no secrets).
- Production secrets live in the platform's secret manager (Vercel env / AWS Secrets Manager / Fly secrets); rotated on a schedule and on staff offboarding.
- GitHub App private key: only available to the orchestrator; the web app needs only the webhook secret and app ID/client credentials for the install flow.
- **Encryption at rest** for stored third-party tokens (`Account.access_token/refresh_token`, GitLab tokens): AES-256-GCM with a data key from `ENCRYPTION_KEY` (KMS-backed in production), key ID stored with ciphertext to allow rotation.
- Database and object storage encrypted at rest by the provider; TLS for all connections (`sslmode=require`).

## 7. Data protection and privacy

- **Source code retention:** cloned source and extracted archives are deleted at job end (in `finally`, plus volume destruction). Uploaded archives deleted ≤ 24h after successful analysis.
- **Snippets:** short code excerpts help users understand issues but are customer code at rest. Proposed default: **off** (opt-in per org) — open decision D5. Controlled by `Organization.settings.storeSnippets`; when off, the UI deep-links to the line in GitHub instead.
- Per-org object-storage prefixes; signed URLs short-lived (≤ 5 min) and minted only after authorization.
- Account deletion: personal org and its data deleted; team-org memberships removed; hard delete within 30 days; audit entries anonymized.
- Org deletion: soft-delete with 30-day grace, then cascading hard delete including object storage prefix.
- Logs contain no source code, no tokens, and no raw emails (hashed).
- GDPR: DPA template, subprocessor list, data export endpoint for org data (P1).

## 8. Webhooks and integrations

- Signature verification on raw body with constant-time comparison (GitHub HMAC-SHA256, Stripe SDK).
- Replay protection: delivery ID dedupe (`WebhookDelivery`), Stripe timestamp tolerance.
- GitHub installation ↔ organization link established only through the install callback with a signed, single-use `state` bound to the initiating user's session and org — prevents linking someone else's installation to your org.
- `installation.deleted` / `github_app_authorization.revoked` → mark repositories `accessRevokedAt`, stop scheduled analyses.
- Installation tokens minted per job, scoped to the single repository (`repositories: [name]`), never persisted, never passed into the sandbox.

## 9. Supply chain and infrastructure

- Lockfile committed; `pnpm install --frozen-lockfile` in CI; Renovate for updates (grouped, with CI); `pnpm audit` + OSV scanning in CI.
- Pin GitHub Actions by commit SHA; least-privilege `GITHUB_TOKEN` permissions.
- Container images pinned by digest, scanned (Trivy/Grype) in CI.
- Separate cloud accounts/projects for staging and production; production DB not reachable from the public internet; least-privilege IAM roles per service (web cannot launch sandboxes; sandbox has no IAM role).
- Backups: daily + PITR, restore tested quarterly.

## 10. Auditing and monitoring

- `AuditLog` for security-relevant actions (see DATABASE_SCHEMA). Owners/Admins can view their org's log; retention 1 year.
- Alerts: spikes in 401/403/404 per user/IP, sandbox timeouts/OOM spikes, webhook signature failures, admin actions, failed job surges.
- Platform-admin access to tenant data is read-only by default, scoped, reason-required, and audit-logged; no impersonation feature at launch.

## 11. Security testing and process

- CI: typecheck, lint (incl. security lint rules), dependency audit, gitleaks, container scan, tenant-isolation suite, sandbox-escape regression suite (symlink escape, `..` traversal, zip bomb, fork bomb, OOM, infinite-loop file, oversized output).
- Threat-model review at each phase gate touching auth, tenancy, or the sandbox.
- Pre-launch external penetration test focused on tenant isolation and sandbox escape.
- `security.txt` and a responsible disclosure policy at launch.

## 12. Security boundaries checklist (summary)

| # | Boundary | Control |
|---|---|---|
| B1 | Browser ↔ web | TLS, secure cookies, CSP, CSRF origin checks, rate limits |
| B2 | User ↔ tenant data | `requireOrgMember` + tenant-scoped data access + (RLS later) + isolation tests |
| B3 | Provider ↔ webhooks | Signature verification, dedupe, tenant resolution via stored mappings |
| B4 | Orchestrator ↔ sandbox | No network/secrets in sandbox, resource limits, strict output validation |
| B5 | Services ↔ secrets | Secret manager, Zod-validated env, encryption at rest, least-privilege IAM |
| B6 | Staff ↔ customer data | Separate platform roles, re-auth, reason + audit for every access |
