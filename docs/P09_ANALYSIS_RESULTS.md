# P09 — Analysis Results & Issue Explorer

Phase 09 makes the results of an analysis readable: a summary, an issue explorer, an issue detail panel with the code, a comparison of two analyses, and the rule settings of a project.

Everything shown comes from rows the worker and the debt engine wrote (P07, P08). Nothing is sampled, estimated in the browser or filled in when it is missing: an empty result is shown as empty, a score that could not be calculated is "Insufficient data", and code that cannot be read is replaced by the reason.

**Not in this phase:** historical analytics and trends across many analyses (P10), automatic fixes, AI of any kind.

Related documents: [ISSUE_EXPLORER.md](ISSUE_EXPLORER.md), [CODE_VIEWER.md](CODE_VIEWER.md), [ISSUE_COMPARISON.md](ISSUE_COMPARISON.md), and from P08 [ISSUE_LIFECYCLE.md](ISSUE_LIFECYCLE.md), [DEBT_SCORE_METHODOLOGY.md](DEBT_SCORE_METHODOLOGY.md), [DEBT_RULES.md](DEBT_RULES.md).

## 1. Pages

| Route | Purpose |
| --- | --- |
| `/projects/[projectId]/analyses/[analysisId]` | Analysis results. Tabs in the URL: `?tab=overview` (default), `issues`, `compare`, `files`. |
| `/projects/[projectId]/rules` | Rules of the project and their settings. New "Rules" tab in the project navigation. |

The analysis page depends on the status of the analysis:

| Status | What the page shows |
| --- | --- |
| Queued or running | Header, progress steps with file counts, the files processed so far. Refreshes itself. No result tabs. |
| Failed, timed out, cancelled | Header, the user-safe failure message, a **Retry** button, whatever files were recorded. No result tabs. |
| Completed, with debt results | Details card and the four tabs. |
| Completed before P08 existed | Tabs, with "No debt results for this analysis" instead of issues or a score. The Files tab still works. |

The details card lists project, status, repository, branch, commit, who started it, queued/started/finished times, duration and attempt.

### Overview tab

- **Technical Debt Score** — the score as it is now, with "How it is calculated" (the dialog reads the same constants the server uses). If statuses changed since the analysis completed, the recorded score is named next to it. `INSUFFICIENT_DATA` is shown as "Insufficient data" with the engine's reason; there is never a number in that case.
- **Open issues** — unresolved issues (open, reopened, acknowledged). Detected, resolved and ignored counts are listed separately and are never added to the open count.
- **Estimated remediation effort**, **Files analyzed**, **Files skipped**.
- One counter per severity, each linking to the explorer with that filter.
- Charts (section 4) and the P07 code metrics, languages and skip reasons.

## 2. Architecture

```
Browser                          Next.js server                               PostgreSQL / GitHub
───────                          ──────────────                               ───────────────────
analysis page (RSC) ───────────▶ modules/analysis/results.ts  ──────────────▶ analysis_issues, analysis_files,
  tabs, tiles, tables              getAnalysisOverview                          debt_scores, analysis_rule_runs
  charts (client, Recharts)        getIssueDistributions, getHotspots
                                 modules/analysis/compare.ts
                                   compareAnalyses
issue explorer (client) ───URL──▶ modules/issues/service.ts    listIssues
issue drawer (client) ──fetch──▶ /api/issues/{id}              getIssue
                      ──fetch──▶ /api/issues/{id}/code         getIssueCode ──▶ GitHub contents API (pinned commit)
status buttons ───server action─▶ updateIssueStatusAction      updateIssueStatus + IssueEvent
rule settings ────server action─▶ updateRuleConfigurationAction
```

- Pages are **server components**. They call the services directly with the tenant context of the session; lists are rendered on the server one page at a time.
- **Client components** exist only where interaction needs them: the filter bar and table (`issue-explorer.tsx`), the detail panel (`issue-drawer.tsx`), the code viewer, the charts, the comparison's analysis picker and the rule settings form.
- The explorer's state is the **URL**. A control changes query parameters; the server renders the new page. Views can be shared as links and the back button works.
- Issue detail and code are **loaded when the panel opens** (`fetch` to the JSON API), never with the list.

### Components

| File (`apps/web/src/components/results/`) | Role |
| --- | --- |
| `issue-explorer.tsx` | Filter bar with debounced text inputs, sortable table, opens the panel through `?issue=` |
| `issue-drawer.tsx` | Right-hand drawer (bottom sheet on phones): facts, description, location, code, evidence, remediation, rule, history, status actions |
| `code-viewer.tsx` | Lines with numbers, highlighted range, token colors, copy, link to GitHub, unavailable/loading/error states |
| `charts.tsx` | `StackedBars`: one horizontal bar chart used by all five charts |
| `link-pager.tsx` | Previous/next links of a server-paged list |
| `base-select.tsx` | Chooses the analysis to compare with |
| `rule-settings.tsx` | One rule: enable switch, thresholds, severity override, save, restore defaults |

Page parts live next to the route: `overview-tab.tsx`, `issues-tab.tsx`, `compare-tab.tsx`, `files-tab.tsx`, `code-metrics.tsx`, `query.ts` (query-string parsing that drops unknown values), `loading.tsx` (skeleton).

## 3. API

All routes go through `apiRoute` (`src/server/api.ts`): a session is required (401), the organization and role come from the session, input is validated with Zod (400), resources of other organizations answer 404 like missing ones, and responses are `no-store`. State-changing requests must be same-origin JSON (403 otherwise).

| Method and path | Returns | Service |
| --- | --- | --- |
| `GET /api/analyses/{id}/overview` | Score (recorded and current), issue counts by status group, file counts, filter options | `getAnalysisOverview` |
| `GET /api/analyses/{id}/distributions` | Unresolved issues by severity, by category × severity, by language | `getIssueDistributions` |
| `GET /api/analyses/{id}/hotspots` | File hotspots and complexity hotspots | `getHotspots` |
| `GET /api/analyses/{id}/issues` | One page of issues; filters, search, sort (see ISSUE_EXPLORER.md) | `listIssues` |
| `GET /api/analyses/{id}/compare?base=&bucket=&page=` | Comparison with an earlier analysis | `compareAnalyses` |
| `GET /api/issues/{id}` | Issue detail: evidence, remediation, rule, history | `getIssue` |
| `GET /api/issues/{id}/code` | Source lines around the issue, or the reason they are unavailable | `getIssueCode` |
| `GET /api/issues/{id}/history` | Detections and status changes, newest first | `getIssueHistory` |
| `PATCH /api/issues/{id}` | Changes the status: `{ status, note? }` | `updateIssueStatus` |
| `POST /api/issues/{id}/acknowledge`, `/ignore` | Shortcuts (P08) | |
| `GET`/`PATCH /api/projects/{id}/debt-rules` | Rule settings of a project (P08) | |

P08's `GET /api/analyses/{id}/debt-score` is unchanged.

### Authorization

| Check | Where |
| --- | --- |
| Authentication | `apiRoute` and the app layout: no session, no data |
| Organization | every query filters by `organizationId` from the session |
| Project | an analysis or issue is reached only through its organization; the page also checks that the analysis belongs to the project in the URL, and a comparison base must be in the same project. There are no per-project access lists in this product: every member of an organization can read all of its projects |
| Permission | `project:read` to read, `issue:triage` (owner, admin, member) to change a status, `debt-rules:manage` (owner, admin) to change rules |

## 4. Charts and their data

| Chart | Data | Query |
| --- | --- | --- |
| Severity distribution | Unresolved issues grouped by severity | `groupBy severity` |
| Category distribution | Unresolved issues grouped by category, stacked by severity | `groupBy category, severity` |
| File hotspots | The 10 files with the most unresolved issues, stacked by severity; tooltip adds the summed effort estimate | `groupBy filePath` + severity breakdown of those files |
| Complexity hotspots | The 10 functions with the highest cyclomatic complexity the parsers measured | `analysis_files.functions` (JSON) unnested in SQL |
| Language distribution | Unresolved issues by the language of their file | `groupBy language` |

Each chart has a text summary and a screen-reader list of the same numbers, a tooltip, a legend when more than one series is drawn, and an empty state. Colors are design tokens (`--color-severity-*`, `--color-chart-*`). Complexity hotspots rank measurements, not issues: a function can appear there without exceeding any rule's threshold.

## 5. Rule settings

`/projects/[projectId]/rules` lists every rule of the registry with what it detects, its languages and default severity, and — per project — whether it is enabled, its thresholds and an optional fixed severity. The list can be filtered by rule ID or name, category and severity.

- Only owners and admins can save (`debt-rules:manage`, checked on the server); others see the same page read-only.
- Thresholds are validated against the rule's allowed range on the server.
- A change **applies from the next analysis**. Analyses that already ran are never rewritten.
- From P09 every analysis records the thresholds and severity override each rule ran with (`analysis_rule_runs.thresholds`, `.severity_override`). The issue panel shows those values, and the comparison uses them (ISSUE_COMPARISON.md).

## 6. Data model changes

Migration `20261208180000_p09_analysis_results`:

- `analysis_issues.language` — language of the issue's file, for the language filter and chart. Backfilled from `analysis_files`.
- `analysis_rule_runs.thresholds` (JSON), `analysis_rule_runs.severity_override` — configuration a rule ran with. Null for runs recorded before P09.
- Indexes `(analysis_id, severity, confidence_score)` and `(analysis_id, file_path)` for the explorer's default order and the file hotspots.

## 7. Performance

- Lists are paged in the database (50 issues, 25 comparison rows, 50 files per page). The browser never receives all issues.
- List rows carry only the columns of the table; description, evidence, remediation, rule and history are fetched per issue.
- Counts and distributions are `GROUP BY` queries; the comparison is one `FULL OUTER JOIN` on the fingerprint with `COUNT … FILTER` for the totals.
- Typed filters are debounced (300 ms) and applied with `router.replace`; the table dims while the next page loads.
- The code viewer fetches at most 512 KB and returns at most 160 lines.
- `getDebtScore` recalculates the current score from all issues of the analysis in memory (bounded by the engine's cap of 2,000 issues per rule). That is the one place that reads every issue row.

## 8. Tests

`apps/web/tests/results.test.ts` (23) and `tests/results-api.test.ts` (5) run on analyses the real worker and engine produce from fixture repositories:

- **Analysis results**: real result, in progress, failed, empty, insufficient data.
- **Explorer**: every filter, combined filters, search (including literal `%`), every sort in both directions, paging without overlap, invalid input.
- **Issue detail**: real line location, evidence, remediation, rule information with recorded thresholds, code at the pinned commit, every unavailable reason, rendering of markup in source as text.
- **Lifecycle**: acknowledge, resolve, reopen, ignore, history; "resolved" does not change the stored finding and the next analysis reports what it still finds.
- **Comparison**: new, no longer detected, persistent, severity increased/decreased, reversed comparison, rule version and configuration differences, methodology differences, invalid bases.
- **Security**: other organizations get 404 everywhere and cause no repository read; unauthenticated requests get 401; cross-origin status changes get 403; members cannot change rules; rule changes leave past analyses untouched.

## 9. Known limits

- The interface was verified by tests and a production build, **not by clicking through it in a browser with real results**. The drawer's interaction, the charts' rendering and the responsive layout have no automated browser test.
- Code can only be shown while the repository is still linked and reachable. Nothing is cached; every opened issue is one request to GitHub (anonymous for public repositories referenced by URL, which GitHub rate-limits).
- Syntax highlighting covers JavaScript and TypeScript. Vue and other files are shown as plain text.
- Search is substring matching (`ILIKE`) on four columns, without an index for it. It is fast for one analysis; it is not a full-text search.
- The explorer filters one value per filter. The API accepts several severities, categories and statuses.
- Organization-wide pages (`/issues`, `/technical-debt`) are unchanged; the detailed views are per analysis.
- No bulk status changes.
