# Historical snapshots

`AnalysisTrendSnapshot` (`analysis_trend_snapshots`) is a derived read model:
one row per completed analysis with the numbers the analytics page needs. It
can always be rebuilt from the analysis; it is never a source of truth.

## Content

- Provenance: `analysisId` (unique), `previousAnalysisId`, `branch`,
  `snapshotDate`, `snapshotVersion`, `methodologyVersion`, `rulesSignature`,
  `parserSignature`, `excludedRules`.
- Score: `scoreStatus`, `technicalDebtScore`.
- Issues: totals by status and by severity.
- Lifecycle: new, reappeared, persistent, disappeared, unverified-gone
  (nullable: `null` for the first analysis of a branch); manual changes.
- Effort: estimated, detected, new, removed (minutes).
- Code: files, lines, functions, complexity values, large files, deep nesting.
- `languages`: files and code lines per language.

## When it is written

| Event | Where |
| --- | --- |
| Analysis becomes COMPLETED | `server/analysis/orchestrator.ts`, same transaction |
| Issue status changes | `modules/issues/service.ts`, same transaction |
| Analysis results cleared (re-run) | `server/analysis/persistence.ts` deletes the row |
| Analysis completed before P10 | `ensureTrendSnapshots`, 25 per request |

Writing in the same transaction is the cache invalidation: a reader never sees
an issue status that the snapshot does not reflect.

## Idempotency

`writeTrendSnapshot` is an upsert on `analysisId`. Running it twice gives the
same row; there is never more than one row per analysis. Only completed
analyses get a row, so failed or cancelled runs cannot appear as data points.

## Versioning

`SNAPSHOT_VERSION` is stored on each row. A row with an older version is
treated as missing and rebuilt by the backfill, so a change of the calculation
does not need a data migration.

## Backfill

Older analyses are filled in lazily when the page or an endpoint is opened,
25 at a time. Until it is finished the response reports `pendingSnapshots` and
the page shows how many analyses are still being prepared. Nothing is invented
for them in the meantime.

## What is not snapshotted

Views narrowed by severity, category or language are aggregated live from the
issue tables; storing every filter combination would duplicate the data.
