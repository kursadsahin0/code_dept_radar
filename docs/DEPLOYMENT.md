# Deployment checklist

Read this before the first production deploy. The app assumes Google sign-in through Firebase Authentication and a reverse proxy in front of Next.js.

## 1. Public address (`APP_URL`)

- `APP_URL` must be the public origin, for example `https://app.example.com`. Production refuses plain `http://` (the environment check fails at startup).
- The same origin is used for CSRF checks on sign-in, invitation links and GitHub callbacks. A mismatch shows up as 403 "Forbidden." on sign-in.

## 2. Firebase Authentication

- In Firebase Console → Authentication → Settings → Authorized domains, add the production host (and `localhost` for development). Google sign-in popups are refused on any other host.
- Enable the Google provider (already done for `code-debt-radar`).
- Keep the Firebase web config in `NEXT_PUBLIC_FIREBASE_*`. These values are public by design; they identify the project and do not grant access.

## 3. Service account key (secret)

- Create the key in Google Cloud / Firebase console (Service accounts → Generate new private key). Treat it as a password.
- Production: store the whole JSON file as one secret and expose it as `FIREBASE_SERVICE_ACCOUNT_JSON` (raw JSON or base64). Do not keep the file on the server.
- Local development only: `FIREBASE_SERVICE_ACCOUNT_PATH` pointing to a file outside the repository (for example `~/.config/code-debt-radar/`), with `chmod 600`.
- Rotate the key if it was ever committed, pasted in chat, or copied to a shared machine. Delete the old key in the console after the new one works.

## 4. Reverse proxy and rate limits

- Sign-in is limited to 10 attempts per client per 15 minutes. The client address comes from `X-Forwarded-For`.
- Set `TRUST_PROXY_HEADERS=true` only if the proxy **overwrites** that header with the real client address. If the proxy appends to a header a client can send, a client can change its key and bypass the limit.
- Production refuses to start without `TRUST_PROXY_HEADERS` set (`true` or `false`), so the choice is explicit.

## 5. Database and migrations

- Run `pnpm --filter @cdr/db migrate:deploy` before starting the new version. The migration `20261209152557_drop_legacy_auth_tables` removes the old Better Auth tables and columns; it is not reversible without a backup.

## 6. Verification after deploy

1. `GET /sign-in` returns 200 over https and shows "Google ile devam et".
2. Sign in with a Google account; you land on the dashboard and `sessions` gains one row.
3. `POST /api/auth/firebase/session` from another origin returns 403.
4. Eleven rapid sign-in attempts from one client produce a 429 on the eleventh.
