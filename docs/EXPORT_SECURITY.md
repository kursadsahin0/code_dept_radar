# Export security

## Authorization
Every operation builds the tenant context from the session; every query is scoped by organization. Other organizations' projects and reports answer **404**. List, detail, preview and download: any member. Create and retry: members and up. Delete: admins/owners any report, members their own. Unauthenticated: 401. State-changing routes require the application's own `Origin` (CSRF).

## Downloads
- Only through `GET /api/reports/:id/download`, authorized on every request (session, membership, organization, status, expiry). No public folder, no predictable public URL, no pre-signed URL.
- Not completed → 409; expired → 410 (file deleted); deleted or foreign → 404.
- Headers: `Content-Disposition: attachment` with a sanitized ASCII name, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Referrer-Policy: no-referrer`.
- Storage keys never appear in an API answer.

## Storage
- Keys are built by the application only: `org/project/reportId-attempt.ext`, matched against `^[a-z0-9]{1,64}/[a-z0-9]{1,64}/[a-z0-9]{1,64}\.(pdf|csv|json)$` (no `..`, absolute paths or other characters). The local adapter also checks the resolved path stays in its root.
- Local: directory mode 0700, files 0600, written to a temp file and renamed. The default dev directory `.data/` is git-ignored and not under `public/`.
- S3: plain SigV4-signed requests (verified against the AWS example), private bucket, no ACLs, no presigned URLs. Credentials only from the environment, never logged.
- Production without configured storage refuses to create reports (503) instead of claiming they will be ready.

## Content
- No source code in any report: only stored metrics, issue metadata (rule, location, messages, suggestions) and counts.
- No tokens, secrets, storage keys or internal error details in files or answers; failures store a fixed user-safe message.
- PDF has no HTML: values are drawn as text, so there is nothing to inject. In the interface, titles are rendered as React text (escaped).
- Titles: 1–120 characters, control characters refused. File names are transliterated, lower-case `[a-z0-9-]`, bounded.
- Request parameters are validated with Zod (enums, ids ≤ 64, dates, time zone, sections from the type's list, idempotency key `[A-Za-z0-9_-]`).

## CSV formula injection
Spreadsheets evaluate a cell that starts with `=`, `+`, `-`, `@`, also after leading tab, CR, LF or spaces. Text cells that start that way (or with tab/CR) are prefixed with `'`. Numbers computed by the application stay numbers (`-5` is not changed). Values are then quoted per RFC 4180 (separator, quote, CR, LF; quotes doubled). UTF-8 with BOM, CRLF line ends. Tests: `tests/report-exports.test.ts`, `tests/reports.test.ts`.

## Resource limits
Batches of 500 rows, 100 000 rows per export, 300 issues and 600 pages per PDF, 1 500 characters per PDF cell, timeout per attempt, at most `REPORT_MAX_ATTEMPTS` attempts, one report slot per worker.
