# GitHub Integration

How Code Debt Radar connects to GitHub, what it stores, and how to configure it. Implemented in Phase 06.

**Status:** implemented and covered by tests against a mock GitHub adapter and a stubbed HTTP layer. It has **not** been exercised against github.com from this repository, because that needs a GitHub App that only the operator can create (see [Setup](#setup)). Until the variables below are set, the app runs normally, Settings → Integrations shows "Not configured", and no GitHub account can be connected.

## 1. Approach: a GitHub App

Repository access uses a **GitHub App**, not an OAuth App and not the user's sign-in. This follows `SYSTEM_ARCHITECTURE.md §7`.

| | GitHub App (chosen) | OAuth App |
|---|---|---|
| Acts as | the app, per installation | the user who authorized |
| Repository scope | the account owner picks repositories | all repositories the user can see (`repo` scope) |
| Permissions | fine-grained, read-only possible | coarse scopes; private repositories need full `repo` (read **and** write) |
| Tokens | installation tokens, 1 hour, minted on demand | long-lived user tokens that must be stored |
| Survives the user leaving | yes — belongs to the organization | no |
| Rate limit | per installation, scales with the account | shared per user |

For a multi-tenant SaaS this means least privilege, no long-lived secrets per customer in the database, and a connection that belongs to the organization instead of a person. Sign-in stays email/password (Better Auth) and is independent of this integration.

### Permissions and events

| Setting | Value | Why |
|---|---|---|
| Repository permission **Metadata** | Read-only | list repositories, read name / default branch / visibility / language |
| Repository permission **Contents** | Read-only | reserved for the analysis engine (Phase 07). Phase 06 never reads file contents. May be left off until then. |
| Account permissions | none | |
| Events | `Installation`, `Installation repositories`, `Repository` (`Meta` optional) | keep connection and repository state current |

No write permission is requested.

## 2. Setup

Manual steps, done once per environment by whoever operates the deployment.

1. GitHub → Settings → Developer settings → **GitHub Apps** → *New GitHub App* (under a user or an organization).
2. **Callback URL:** `<APP_URL>/api/integrations/github/callback` (local: `http://localhost:3100/api/integrations/github/callback`).
3. Tick **Request user authorization (OAuth) during installation**. This is required: the callback uses the OAuth `code` to prove that the person connecting can access the installation. Leave *Setup URL* empty (GitHub disables it when this option is on).
4. Leave **Expire user authorization tokens** on (default).
5. **Webhook:** active, URL `<public origin>/api/webhooks/github`, and a random secret (`openssl rand -hex 32`). GitHub must be able to reach the URL; for local development use a tunnel, or leave the webhook inactive (see §7).
6. Set the permissions and events from the table above.
7. *Where can this GitHub App be installed?* — **Any account** for a public product, *Only on this account* for private use.
8. Create the app, then: note the **App ID** and the app's URL name (**slug**, from `github.com/apps/<slug>`), copy the **Client ID**, generate a **client secret**, and generate a **private key** (`.pem` download).
9. Fill `.env` (see `.env.example`) and restart the server:

| Variable | Value |
|---|---|
| `GITHUB_APP_ID` | numeric App ID |
| `GITHUB_APP_SLUG` | app URL name |
| `GITHUB_APP_CLIENT_ID` / `GITHUB_APP_CLIENT_SECRET` | from the app page |
| `GITHUB_APP_PRIVATE_KEY` | the PEM with `\n` for line breaks, or `base64 < key.pem \| tr -d '\n'` |
| `GITHUB_WEBHOOK_SECRET` | the webhook secret (required in production) |
| `ENCRYPTION_KEY` | `openssl rand -base64 32` |

The five `GITHUB_APP_*` values are all-or-nothing, and `ENCRYPTION_KEY` is mandatory with them: `serverEnv()` rejects the configuration otherwise, naming the variable (never its value).

## 3. Connect flow

```
Settings → Integrations → "Connect GitHub"                (owner or admin)
  │  server action startGitHubConnectAction
  │    • checks integration:manage
  │    • state = 32 random bytes
  │    • cookie cdr.gh_state = signed { sha256(state), userId, organizationId, expiry 10 min }
  │      httpOnly, SameSite=Lax, Secure on https, Path=/api/integrations/github
  ▼
https://github.com/apps/<slug>/installations/new?state=…   (user picks account + repositories)
  ▼
GET /api/integrations/github/callback?state=…&installation_id=…&code=…
  1. session required (else → /sign-in)
  2. state must match the signed cookie (constant-time), not be expired,
     and name the current user and active organization
  3. cookie is cleared on every outcome (single use)
  4. code → short-lived user token → GET /user/installations must contain installation_id
     (the user token is then dropped; it is never stored)
  5. role re-checked (integration:manage); installation must not belong to another organization
  6. GitHubConnection row saved for the organization
  ▼
303 → /settings/integrations?github=<outcome>
```

Why step 4 exists: `installation_id` is a guessable number. Without proof that the person in the browser can access it, anyone could attach another company's installation to their own organization and read its private repository list.

Why the state is bound to user **and** organization: it blocks CSRF and "login CSRF" (an attacker making a victim's browser finish the attacker's flow), and it stops a flow started in one organization from landing in another after the active organization changed.

Outcomes shown on the integrations page: `connected`, `requested` (an org member asked an owner to approve), `cancelled`, `state`, `invalid`, `forbidden`, `conflict`, `unavailable`, `error`. The redirect URL never contains a code or token.

Installing the app straight from github.com (without starting here) arrives with no state and is rejected; start from Settings → Integrations instead.

## 4. Tokens

| Token | Lifetime | Stored? |
|---|---|---|
| App JWT (RS256, signed with the private key) | 9 minutes | no — created per request |
| User-to-server token from the OAuth `code` | used for one request | no |
| Installation access token | 1 hour (GitHub) | yes — **encrypted**, as a cache |

- Encryption: AES-256-GCM, random 96-bit nonce per value, format `v1.<iv>.<tag>.<ciphertext>` (`apps/web/src/server/crypto.ts`). The key is `ENCRYPTION_KEY`. No key → nothing is stored and the operation fails; there is no plain-text fallback.
- A cached token is reused until 5 minutes before expiry, then replaced. Suspending or uninstalling clears it.
- Tokens exist only in server modules (`server/github`, `modules/github/service.ts`). No server action, page prop or API response contains one; `tests/github.test.ts` asserts this on everything sent to the browser.
- Nothing logs tokens. GitHub errors are reduced to a kind and status (`GitHubError`): the response body and the underlying network error (which can contain the `Authorization` header) are discarded.

Deviation from `SECURITY_PLAN.md`: the plan keeps the app private key in the job orchestrator only. No worker exists yet, so the web server holds it for now. When the analysis engine arrives, token minting moves there.

## 5. Repositories

**Listing** (`listGitHubRepositories`) uses `GET /installation/repositories`, which returns the public and private repositories the installation was granted. Pages are 20 items and use GitHub's own `page` / `per_page` and `total_count`. GitHub has no search for this endpoint, so a search term reads up to 10 pages of 100 and filters by `owner/name` on the server; if the installation has more than 1,000 repositories the result says so (`truncated`). Each item reports whether it is already linked to a project.

**Linking** (`linkRepository`, or `githubRepository` on project creation):

1. the connection must belong to the caller's organization and be active;
2. `GET /repositories/{id}` with the installation token — if that fails the repository is not accessible and nothing is saved;
3. the repository must not be linked to another project (the error names that project); the database also enforces this (`projects.repository_id` is unique);
4. metadata is saved (`externalId`, owner, name, full name, description, URL, default branch, visibility, primary language) with `syncStatus = SYNCED` and `lastSyncedAt = now`.

**Sync** (`syncRepository`) repeats step 2 and updates the row.

| Status | Meaning |
|---|---|
| `NOT_SYNCED` | never verified with GitHub (URL-only reference) or access was revoked |
| `SYNCING` | a sync is running; a second one is refused. A sync stuck for 2 minutes can be taken over |
| `SYNCED` | metadata matches GitHub as of `lastSyncedAt` |
| `FAILED` | the last sync failed; `syncError` holds the reason code and the UI offers a retry |

Only metadata is read. No file is downloaded, no repository is cloned, and nothing from a repository is executed.

**Rate limits:** HTTP 429, or 403 with `x-ratelimit-remaining: 0` or `retry-after`, become `GitHubError('rate_limited')` with the reset time, shown to the user as "try again in about N min". Nothing is retried automatically.

## 6. Disconnecting

- **Unlink a repository** (project → Repository): removes the link only. GitHub access is unchanged.
- **Disconnect GitHub** (Settings → Integrations, owner or admin, with confirmation): calls `DELETE /app/installations/{id}`, which uninstalls the app and revokes every token, then deletes the connection. Linked repositories stay on their projects with `accessRevokedAt` set. If GitHub cannot be reached, nothing is changed and the user sees the error.
- **Uninstalled on GitHub's side:** the `installation.deleted` webhook marks the connection `REVOKED` and its repositories as revoked; the connection can then be removed here.
- Repository access can also be narrowed on GitHub ("Manage repository access on GitHub"); the `installation_repositories` webhook updates the affected repositories.

## 7. Webhooks

`POST /api/webhooks/github`

1. 503 if `GITHUB_WEBHOOK_SECRET` is not set.
2. The raw body is read once; `X-Hub-Signature-256` is verified with HMAC-SHA256 in constant time **before** the body is parsed. Failure → 401.
3. `X-GitHub-Delivery` is inserted into `webhook_deliveries` (primary key). A delivery that was already processed returns `{ outcome: "duplicate" }` without running again; one that failed midway is retried on redelivery (handlers are idempotent).
4. Events handled: `installation` (`deleted`, `suspend`, `unsuspend`), `installation_repositories` (`added`, `removed`), `repository` (`renamed`, `edited`, `publicized`, `privatized`, `transferred`, `archived`, `unarchived`, `deleted`). Everything else is acknowledged and ignored.
5. The organization is resolved only through the stored installation id, never from payload fields.

Without a reachable webhook (local development) the integration still works; changes made on GitHub are then noticed at the next sync or repository listing instead of immediately.

## 8. Code map

| Path (under `apps/web/src`) | Role |
|---|---|
| `server/env.ts` | validation of the GitHub and encryption variables |
| `server/crypto.ts` | AES-256-GCM helpers |
| `server/github/config.ts` | reads the app settings; `null` when not configured |
| `server/github/client.ts` | HTTP client, app JWT, error mapping, test seam |
| `server/github/state.ts` | connect-state creation and verification |
| `server/github/webhook.ts` | signature verification |
| `modules/github/service.ts` | connections, token cache, repository listing, disconnect |
| `modules/github/webhooks.ts` | idempotent event handling |
| `modules/github/actions.ts` | server actions (start connect, list repositories, disconnect) |
| `app/api/integrations/github/callback/route.ts` | callback |
| `app/api/webhooks/github/route.ts` | webhook endpoint |
| `app/(app)/settings/integrations/` | integrations page |

## 9. Tests

`apps/web/tests/github.test.ts`, `github-routes.test.ts`, `github-mock.ts`. The mock adapter can only be installed when `NODE_ENV === 'test'` (`setGitHubApiForTests` throws otherwise), so a production build always talks to GitHub and can never return a fabricated success. The real HTTP client is tested separately with `fetch` stubbed (pagination parameters, field mapping, rate-limit headers, error mapping, JWT signature).

## 10. Not done yet

- A manual end-to-end run against github.com (needs the GitHub App from §2).
- `push` events and anything that reads repository contents — Phase 07.
- Moving the private key and token minting to a worker.
- GitLab and Bitbucket (the `GitProvider` enum has them; no integration exists).
