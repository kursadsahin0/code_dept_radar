# Trend methodology

Rules that hold for every trend:

1. **A point is an analysis, never a day.** A week without an analysis is a gap
   on the axis, not a zero.
2. **An unmeasured value is `null`.** It is drawn as a break, not as zero.
3. **One branch per view.**
4. **A comparison is made only between values produced the same way.** When
   the score methodology, the rules or a parser version changed, the page marks
   the analysis and does not state a change.

## Window

`resolveRange` turns the range into `[from, to)` instants in the viewer's time
zone. `7d` means the last seven calendar days including today. `6m` and `12m`
go back whole calendar months. A custom range is at most 3660 days. The window
holds the completed analyses of the branch whose `finishedAt` is inside it,
oldest first, at most 180 (the newest are kept).

## Code health

- Value: the Technical Debt Score of the analysis (P08, `computeDebtScore`),
  with the issue statuses as they are now.
- An analysis with too little data has no score and no point.
- Scores are grouped by `methodologyVersion`. Each version is its own line.
  The summary (first, last, delta) uses only the analyses of the latest
  version; with one such analysis no trend is stated.

## Technical debt

- By severity: unresolved issues (OPEN + ACKNOWLEDGED) per severity.
- By status: open, acknowledged, marked resolved, ignored, and "detected"
  (all of them). The two are separate charts because an issue marked resolved
  is still detected in the code.
- An analysis whose rules signature differs from the previous one is marked.

## Complexity

Measured by the parsers (P07), per analysis, over parsed files:

| Metric | Definition |
| --- | --- |
| Average complexity | Σ file complexity ÷ Σ functions |
| Maximum complexity | highest stored function complexity |
| High-complexity functions | functions with complexity > 15 |
| Average function length | Σ function lines ÷ Σ functions |
| Large files | parsed files with > 500 code lines |
| Deep nesting | parsed files with max nesting > 4 |

The engine totals function length and the high-complexity count over **every**
function of a file (`total_function_length`, `high_complexity_functions`).
Analyses made before these totals existed are read from the stored functions
(the 50 most complex per file) instead; `functionsMeasured` is then lower than
`functionCount` and the analysis is listed in `partialAnalyses`.

The limits are constants (`HIGH_COMPLEXITY_ABOVE` in the engine, `LARGE_FILE_CODE_LINES_ABOVE`,
`DEEP_NESTING_ABOVE`), independent of a project's rule thresholds, so the series
stays comparable when rule settings change. A change of parser signature marks
the analysis.

## Languages

Share of each language among parsed files, by file count or by code lines. The
six largest languages of the window are series; the rest is "other".

## Remediation

Uses the estimated effort of P08, with the same overlap handling, reproduced in
SQL and checked against `getDebtScore` in tests.

- Remaining: effort of unresolved issues.
- Total: effort of all detected issues.
- New / removed: effort of issues that are new in, or gone from, an analysis
  (see the lifecycle document).

These are planning estimates. They are never presented as time spent, and
effort of an issue a user marked resolved is not counted as removed.

## Insights

Fixed rules comparing the latest analysis of the window with the one before
it. An insight is produced only when both numbers exist and the comparison is
valid:

| Insight | Condition |
| --- | --- |
| Score rose / fell | same methodology version, different score |
| Unresolved issues rose / fell | same rules signature |
| Critical issues rose / fell | same rules signature |
| Complexity rose / fell | same parser signature |
| Issues gone / reappeared | lifecycle count > 0 |
| New hotspot files | files of the top list with no unresolved issue before |
| Effort rose / fell | same rules signature |
| Rules / methodology / parser changed | stated instead of the comparison |

With fewer than two analyses there are no insights. No model writes them.

### Over the range

With three or more analyses in the window, a second group compares its first
analysis with its latest one (`rangeInsights`), under the same conditions:

| Insight | Condition |
| --- | --- |
| Score rose / fell over the range | first and latest share a methodology version |
| Highest score of the range | another analysis of that methodology scored higher than the latest |
| Unresolved issues, effort rose / fell | first and latest share a rules signature |
| Complexity rose / fell | first and latest share a parser signature |
| Issues removed / added / reappeared | lifecycle totals of the analyses after the first |
| Rules / methodology / parser differ | stated instead of the comparison |

The first analysis is the starting point: its own lifecycle compares with an
analysis outside the window and is not counted.
