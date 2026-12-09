# Issue Explorer

The Issues tab of an analysis (`/projects/{projectId}/analyses/{analysisId}?tab=issues`). It lists the issues of **one analysis**, one page at a time, and opens a detail panel for any of them.

## How it works

1. The server component `issues-tab.tsx` reads the query string, drops values it does not know, and calls `listIssues(tenant, analysisId, filters)`.
2. `listIssues` (`modules/issues/service.ts`) validates the filters again with `issueListSchema`, builds one `WHERE` and one `ORDER BY`, counts the matches and reads one page.
3. The client component `issue-explorer.tsx` renders the filter bar and the table. A control only changes the URL (`router.replace`, or `push` when a panel opens); the server then renders the new page.

Filtering, searching, sorting and paging all happen in PostgreSQL. The browser holds the 50 rows on screen and nothing else.

## URL parameters

| Parameter | Values | Meaning |
| --- | --- | --- |
| `tab` | `issues` | Selects the tab |
| `q` | text, ≤ 200 | Search in title, description, rule ID and file path |
| `severity` | `CRITICAL`, `HIGH`, `MEDIUM`, `LOW`, `INFO` | |
| `category` | an issue category | |
| `status` | `open`, `acknowledged`, `resolved`, `ignored` | Status group (below) |
| `language` | engine language id (`typescript`, `javascript`, `vue`) | Language of the issue's file |
| `rule` | rule ID | |
| `path` | text | File path contains |
| `cmin`, `cmax` | 0–100 | Confidence range |
| `sort` | `severity` (default), `confidence`, `effort`, `path`, `line` | |
| `dir` | `asc`, `desc` | Default depends on the sort |
| `page` | ≥ 1 | Removed whenever a filter or the sort changes |
| `issue` | issue ID | Opens the detail panel |

A link with these parameters reproduces the view. Unknown or malformed values in the page URL are ignored; the JSON API (`GET /api/analyses/{id}/issues`) rejects them with 400 instead.

### Status groups

| Group | Statuses | Counts as open debt |
| --- | --- | --- |
| Open | `OPEN`, `REOPENED` | yes |
| Acknowledged | `ACKNOWLEDGED` | yes |
| Resolved | `RESOLVED` | no |
| Ignored | `WONT_FIX`, `FALSE_POSITIVE` | no |

The explorer lists issues of every status unless filtered. The overview's "Open issues" and the score count only the first two groups.

## Search

Case-insensitive substring match on `title`, `description`, `rule_id` and `file_path`, combined with the other filters. `%` and `_` typed by a user are matched literally. Typed filters (search, path, confidence) are applied 300 ms after the last keystroke.

## Sorting

Every sort ends in `file_path, start_line, id`, so the order is total and pages never overlap or skip.

| Sort | Order | Default direction |
| --- | --- | --- |
| `severity` | severity, then confidence ↓ | most severe first |
| `confidence` | confidence, then severity ↓ | highest first |
| `effort` | estimated effort, then severity ↓ | largest first |
| `path` | file path, then line | A → Z |
| `line` | line, then file path | ascending |

## Paging

50 issues per page (`ISSUES_PAGE_SIZE`; the API allows up to 200). The response carries `page`, `pageCount` and `total` for the active filters. A page past the end answers the last page.

## Detail panel

Opening a row sets `?issue=`; the panel (a right-hand drawer, a bottom sheet on phones; focus is trapped and `Esc` closes it) then loads:

- `GET /api/issues/{id}` — title, severity, category, rule ID, confidence, status, estimated effort, description, repository, file, lines, symbol, evidence, remediation, rule information and history.
- `GET /api/issues/{id}/code` — see [CODE_VIEWER.md](CODE_VIEWER.md).

**Evidence** is what the rule measured (for example `value: 18`, `threshold: 15`), shown as text.

**Rule information** comes from the engine's rule registry: description, detection method, how confidence is determined, supported languages, severity range — and the thresholds **this analysis ran with**, read from the recorded rule run. For analyses made before thresholds were recorded, the defaults are shown and labelled as defaults. If the rule's version changed since the analysis, that is said.

## Status actions

Acknowledge, Mark resolved, Won't fix, False positive and Reopen, with an optional note. They call the server action `updateIssueStatusAction` → `updateIssueStatus` (P08, [ISSUE_LIFECYCLE.md](ISSUE_LIFECYCLE.md)):

- Requires `issue:triage` (owner, admin, member). Checked on the server.
- Only issues of the project's **latest** debt-evaluated analysis can be changed; on older analyses the panel says so and offers no buttons.
- Every change writes an `IssueEvent` with who, when, from, to and the note. The panel's History section lists these events together with the engine's detections.
- The result is confirmed with a toast; the panel and the list reload.

Marking an issue resolved is a decision, not a measurement. It does not change the code or the stored finding, and it does not claim the code changed. The next analysis reports what it still detects: an issue marked resolved that is found again stays visible as such in the comparison ("Was marked resolved, still detected").

## Accessibility and layout

- Each row's title is a button; the whole row is also clickable. Sortable headers are buttons with `aria-sort`.
- `/` focuses the search field, `Esc` clears it.
- The result count is announced (`aria-live`); the table is `aria-busy` while loading.
- Tables scroll horizontally on narrow screens instead of squashing columns; filters stack vertically.
