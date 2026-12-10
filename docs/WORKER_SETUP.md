# Analysis Worker Setup

Analyses do not run inside the web application. Starting an analysis only records it and puts a job in a PostgreSQL-backed queue; a separate **worker process** picks the job up, reads the repository from GitHub and writes the results. Without a running worker, analyses stay **Queued**.

What the worker does and how the pipeline is built: [P07_ANALYSIS_PIPELINE.md](P07_ANALYSIS_PIPELINE.md).

## 1. Requirements

- The same checkout, Node.js version and `.env` as the web application. The worker reads the root `.env` itself.
- Access to the same PostgreSQL database (`DATABASE_URL`). There is no other broker: no Redis, no message queue.
- Outbound HTTPS to `api.github.com` and `codeload.github.com`.
- A writable temporary directory (`os.tmpdir()`), with room for one repository archive per concurrent analysis.
- For **private** repositories: the GitHub App variables and `ENCRYPTION_KEY` ([GITHUB_INTEGRATION.md](GITHUB_INTEGRATION.md)). Public repositories referenced by URL are read anonymously and need none of them, but GitHub's anonymous rate limit (60 requests per hour per IP) applies.

The worker needs no inbound port.

## 1a. The analysis sandbox

Repository files are read and parsed in a separate process, `apps/web/dist/sandbox/analysis-child.mjs`, with an empty environment, read access to its one archive and no write or process permissions. The design and its limits: [SECURITY_PLAN.md § 5](SECURITY_PLAN.md#5-analysis-sandbox).

- The bundle is built by `corepack pnpm --filter @cdr/web build:sandbox`.
- Production: build the image with `cd apps/web && corepack pnpm sandbox:image`, set `SANDBOX_MODE=container` and `SANDBOX_IMAGE` (default `cdr-analysis-sandbox:latest`), and run the worker on a host with the Docker CLI and access to the daemon. The worker then starts each analysis in a container with no network. `worker`, `build` and the test suite build it first; the worker refuses to start if it is missing.
- The process cannot restrict its own network access. Do not run the worker on a host with access to secrets you would not give a parser.

## 2. Running it

```bash
corepack pnpm --filter @cdr/db migrate:deploy   # once, and after every update
corepack pnpm worker                             # from the repository root
```

Start the web application in another terminal (`corepack pnpm --filter @cdr/web dev --port 3100`). The worker logs one line per event:

```text
[worker] 2026-12-08T09:00:00.000Z worker host:4242:1a2b3c4d started (concurrency 2, timeout 900s)
[worker] 2026-12-08T09:00:12.000Z analysis cm4x…: COMPLETED
```

Possible outcomes in the log: `COMPLETED`, `FAILED`, `CANCELLED`, `TIMED_OUT`, `REQUEUED` (a temporary GitHub problem; the job runs again after a backoff) and `LOST` (another worker took the job over, or the analysis was deleted; nothing was written).

**Stopping.** `Ctrl+C` or `SIGTERM` stops taking new jobs and lets running analyses finish. A second signal exits immediately; the interrupted jobs are recovered as described in §5.

**Several workers.** Any number of worker processes can run against one database, on one machine or many. Each job is handed to exactly one of them (`FOR UPDATE SKIP LOCKED`).

**Production.** Run the worker under a process supervisor (systemd, a container with a restart policy, a process manager) with the same environment as the web application, and restart it on deploy after the migrations ran. The entry point is `apps/web/src/worker/main.ts`, started with `tsx --conditions=react-server`.

## 3. Configuration

All optional. Set them in the root `.env`; the worker validates them at startup and refuses to start on an invalid value.

| Variable | Default | Range | Meaning |
|---|---|---|---|
| `ANALYSIS_WORKER_CONCURRENCY` | 2 | 1–16 | Analyses one worker process runs at the same time. Parsing is CPU-bound and single-threaded, so prefer more processes over a high value here. |
| `ANALYSIS_TIMEOUT_SECONDS` | 900 | 10–3600 | Wall-clock limit of one attempt. Exceeding it ends the analysis as **Timed out**. |
| `ANALYSIS_MAX_ATTEMPTS` | 3 | 1–10 | Attempts per analysis, counting the first. Only temporary failures are retried. |
| `ANALYSIS_MAX_FILE_KB` | 512 | 1–10240 | Larger files are skipped (*Larger than the file size limit*). |
| `ANALYSIS_MAX_FILES` | 5000 | 1–100000 | At most this many files are parsed; the rest are skipped (*Over the file count limit*). |
| `ANALYSIS_MAX_ARCHIVE_MB` | 200 | 1–2048 | Compressed archive size limit. A larger repository fails the analysis. |

Fixed limits (in `packages/analysis-engine/src/vocabulary.ts` and `apps/web/src/server/analysis/config.ts`): 1 GiB decompressed, 100 000 archive entries, 10 000 skipped files stored as rows (all are counted), heartbeat every 15 s, a job lock is stale after 90 s, retries back off from 30 s doubling per attempt, and a retry that would have to wait more than 15 minutes (a far-off rate limit reset) fails the analysis instead.

## 4. What the worker reads and writes

- It **reads** the repository as one compressed archive of a pinned commit from GitHub. The archive is streamed to a private temporary file (`<tmp>/cdr-analysis/<uuid>.tar.gz`, mode 0600) and deleted when the attempt ends. Archives left behind by a killed worker are deleted at a later worker start, once they are older than twice the analysis timeout.
- The archive is **never unpacked**. No repository file is written to disk on its own, symbolic links are not followed, and nothing from the repository is installed, built, imported or executed. Files are parsed as text in memory.
- It **writes** only to the database: `analysis_jobs`, `analyses`, `analysis_files`, `analysis_summaries`. It never writes to GitHub.

## 5. Failure handling

| Situation | What happens |
|---|---|
| GitHub unreachable, 5xx, rate limited | The job goes back to the queue with a backoff, up to `ANALYSIS_MAX_ATTEMPTS`; then the analysis fails with the reason. |
| Repository or branch missing, access denied, empty repository, archive too large or unreadable | The analysis fails at once with a user-facing reason. Not retried. |
| The attempt exceeds `ANALYSIS_TIMEOUT_SECONDS` | **Timed out**. Not retried automatically. |
| A user cancels | A queued analysis is cancelled immediately; a running one stops at its next step (within about a second). |
| The worker is killed or loses the database | Its job lock stops being refreshed. After 90 s any worker requeues the job (partial file results are discarded) or, when no attempts are left, fails the analysis with *The analysis worker stopped unexpectedly*. |
| A worker that was presumed dead comes back | Every write is conditional on still holding the job lock, so it writes nothing and reports `LOST`. |

Failed, timed-out and cancelled analyses can be started again from the analysis page (**Retry analysis**), which creates a new analysis that references the old one.

## 6. Troubleshooting

- **An analysis stays "Queued".** No worker is running against this database, or all slots are busy. Check the worker log. A job waiting for a retry shows *Waiting to retry* on the analysis page.
- **"The GitHub connection for this repository is not active."** Reconnect GitHub in Settings → Integrations; the installation was suspended or removed.
- **"GitHub rate limit reached."** Anonymous access to public repositories is limited per IP. Connect the repository through the GitHub App to use the installation's limit.
- **The worker exits at startup.** An environment variable failed validation; the message names it.
- **Inspecting the queue:**

  ```sql
  SELECT a.number, a.status, j.status AS job, j.attempts, j.run_after, j.locked_by, j.last_error
  FROM analysis_jobs j JOIN analyses a ON a.id = j.analysis_id
  ORDER BY j.created_at DESC LIMIT 20;
  ```
