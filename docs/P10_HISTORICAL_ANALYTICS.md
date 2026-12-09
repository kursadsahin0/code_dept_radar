# P10 — Historical Analytics & Code Health Trends

How a project changed over its analyses: score, issues, lifecycle, complexity,
languages, hotspots and estimated effort. Everything on the page is read from
stored analyses. Nothing is interpolated, simulated or predicted.

Related documents:

- [TREND_METHODOLOGY.md](TREND_METHODOLOGY.md) — how each trend is calculated
- [ISSUE_LIFECYCLE_ANALYTICS.md](ISSUE_LIFECYCLE_ANALYTICS.md) — new / gone / persistent / reappeared
- [HISTORICAL_SNAPSHOTS.md](HISTORICAL_SNAPSHOTS.md) — the `AnalysisTrendSnapshot` read model

## Architecture

```
analysis completes ─┐
issue status change ─┼─► writeTrendSnapshot(tx, analysisId) ─► analysis_trend_snapshots
(older analyses)   ──┘        (lazy backfill, 25 per request)

page / API ─► service.ts ─► window.ts (auth, filters, range, branch, points)
                              │
                              ├─ unfiltered view: reads snapshots
                              └─ severity/category/language filter: aggregates.ts (SQL)
                          ─► trends.ts (pure functions: series, deltas, insights)
```

| Layer | File | Role |
| --- | --- | --- |
| Validation | `apps/web/src/modules/analytics/schemas.ts` | Zod schema of the filters, date range resolution |
| Window | `apps/web/src/modules/analytics/window.ts` | Authorization, branch choice, the list of points |
| Aggregation | `apps/web/src/modules/analytics/aggregates.ts` | SQL aggregates over issues, files and events |
| Snapshots | `apps/web/src/modules/analytics/snapshot.ts` | Builds and backfills the read model |
| File identity | `apps/web/src/modules/analytics/file-identity.ts` | Verified moves and renames between two analyses |
| Trends | `apps/web/src/modules/analytics/trends.ts` | Pure series, deltas and insights |
| Service | `apps/web/src/modules/analytics/service.ts` | One function per endpoint |
| Time zones | `apps/web/src/lib/zoned-time.ts` | Calendar days in an IANA time zone |

P09's comparison code is reused, not rewritten: the lifecycle uses the same
fingerprint matching and the same `compareRuleRuns` check that decides which
rules ran identically in two analyses.

## Page

`/projects/[projectId]/analytics` — a tab of the project navigation.

| Section | Component | Source |
| --- | --- | --- |
| Header, range and filters | `components/analytics/filters.tsx` | URL parameters |
| KPI tiles | page | latest point of the window |
| Historical insights | page + `labels.ts` | `historicalInsights` |
| Code health trend | `trend-chart.tsx` | `healthTrend` |
| Technical debt trend, issues by status | `trend-chart.tsx` | `issueTrend` |
| Issue lifecycle | `trend-chart.tsx` | `lifecycleTrend` |
| Complexity trend | `trend-chart.tsx` (small multiples) | `complexityTrend` |
| Language distribution | `language-panel.tsx` | `languageHistory` |
| Remediation progress | `trend-chart.tsx` | `remediationProgress` |
| File hotspots | `hotspot-panel.tsx` | `getHotspotHistory`, `getFileHistory` |

Every chart has a screen-reader table with the same numbers, and a point of a
chart opens its analysis.

## Filters

All filters are URL parameters and are applied on the server.

| Parameter | Values | Effect |
| --- | --- | --- |
| `range` | `7d` `30d` `90d` (default) `6m` `12m` `all` `custom` | Which analyses are in the window |
| `from`, `to` | `YYYY-MM-DD` | Only with `range=custom`; both days included |
| `tz` | IANA zone | Zone in which days start and end |
| `branch` | branch name | One branch per view; default branch when absent |
| `severity`, `category`, `language` | enum / language id | Narrow issue counts, lifecycle and effort |
| `status` | `COMPLETED` `FAILED` `CANCELLED` `TIMED_OUT` | Which analyses are counted as activity |

The Technical Debt Score is calculated for a whole analysis and is never
narrowed by an issue filter; the page says so when a filter is active.

Analyses of different branches are never mixed in one view.

## API

All routes are `GET`, under `/api/projects/[projectId]/analytics/`, and accept
the filter parameters above.

| Route | Service function |
| --- | --- |
| `overview` | `getAnalyticsOverview` |
| `health` | `getHealthTrend` |
| `issues` | `getIssueTrend` |
| `lifecycle` | `getIssueLifecycleTrend` |
| `complexity` | `getComplexityTrend` |
| `languages` | `getLanguageHistory` |
| `hotspots` | `getHotspotHistory` |
| `remediation` | `getRemediationProgress` |
| `insights` | `getHistoricalInsights` |
| `file?path=…` | `getFileHistory` |

Responses: `401` without a session, `404` for a project of another
organization (its existence is not revealed), `400` for an invalid filter.

## Security

- Every service function takes a `TenantContext` and checks `project:read`.
- Every query is scoped by `organizationId`; snapshots carry it too.
- Input is validated with Zod; SQL fragments are built with `Prisma.sql`
  parameters, never by string concatenation.
- There is no in-memory or shared cache, so nothing can leak between
  organizations. The only stored derivative is the snapshot table.

## Performance

- Unfiltered views read one snapshot row per analysis instead of aggregating
  issues and files on every request.
- Filtered views run grouped SQL aggregates over the whole window at once, not
  one query per analysis.
- A window shows at most 180 analyses (`MAX_TREND_POINTS`); the page says when
  it is truncated.
- Indexes: `analyses (projectId, branch, finishedAt)`,
  `analysis_trend_snapshots (organizationId, projectId, branch, snapshotDate)`,
  `issue_events (analysisId, type)`, `analysis_files (analysisId, contentHash)`,
  `analysis_files (analysisId, structureHash)`.

## File identity

A file is followed by its path. When a path has no file in the analysis before,
that analysis is searched for a **verified move** (`modules/analytics/file-identity.ts`):

| Match | Meaning | Stored as |
| --- | --- | --- |
| `CONTENT` | the bytes are identical at the old and the new path | `analysis_files.content_hash` |
| `STRUCTURE` | every function is identical (name, length, complexity, nesting, parameters); other lines changed, e.g. rewritten import paths | `analysis_files.structure_hash` (files with at least 3 functions) |

A link is made only when the hash is unique among the files that vanished and
among the files that appeared. Two identical files, a file rewritten while it
moved, or an analysis made before the hashes were stored give no link, and the
new path starts its own history. A link is never guessed from a file name.

The hotspot table shows the earlier path and compares against it; the file
history continues under earlier paths (at most 10 moves) and lists each move.

## Known limits

- A move that cannot be verified is not followed (see above).
- Issue fingerprints include the file path (P08), so the issues of a moved file
  are counted as gone at the old path and new at the new path in the lifecycle,
  even when the move itself is recognised in the file history.
- Analyses made before per-file function totals were stored keep only the 50
  most complex functions of a file; for files with more functions their function
  length and high-complexity count rest on those. The page says how many
  analyses of the range this applies to. Later analyses measure every function.
- Component tests render the components on the server; interactions that need
  a browser (toggling, loading a file history) are not automated.
- No export, no scheduled reports: those belong to P11.
