# Technical Debt Score

> **Superseded.** This document describes score model **version 1**. Since P08 the score is calculated by methodology **version 2** — issues are weighted by their confidence, and analyses with insufficient data get no score. See [DEBT_SCORE_METHODOLOGY](DEBT_SCORE_METHODOLOGY.md). The text below is kept for the history of the model.


Model version **1** · implemented in `apps/web/src/modules/dashboard/score.ts` (single source of the constants below).

The Technical Debt Score is a number from **0 to 100** that expresses how much *detected, unresolved*
technical debt a codebase carries relative to its size. **100** means no weighted debt was detected.

It is **not** a general code quality grade. It only reflects issues the analysis engine reported, and it
is separate from `Analysis.healthScore` and the A–E debt rating, which the engine will provide itself.

## Inputs

| Input | Source |
| --- | --- |
| Unresolved issues by severity | `analysis_issues` rows with status `OPEN`, `REOPENED` or `ACKNOWLEDGED` |
| Lines of code | `analyses.lines_of_code` of the same analysis |
| Which analysis | The **latest completed** analysis of each non-archived project |

Every analysis stores its own issue rows, so only the latest completed analysis of a project is used.
Counting across analyses would count the same finding repeatedly.

## Formula

```
points  = Σ (unresolved issues × severity weight)
density = points ÷ (lines of code ÷ 1,000)
score   = round(100 ÷ (1 + density ÷ 10))
```

| Severity | Weight |
| --- | --- |
| Critical | 10 |
| High | 5 |
| Medium | 2 |
| Low | 1 |
| Info | 0 |

Reference points: 0 points per 1,000 lines → 100 · 2.5 → 80 · 10 → 50 · 40 → 20. The score approaches
0 but never reaches it.

Example: 1 critical, 1 high and 1 medium issue in 10,000 lines → 17 points → 1.7 per 1,000 lines →
`100 ÷ 1.17` → **85**.

## Organization score

Points and lines of code are **pooled** across projects before the formula is applied. Larger projects
therefore weigh more; it is not the average of project scores. Projects whose latest analysis reported
no lines of code are left out of the score (the dashboard states "based on N of M projects") but their
issues still count in the issue totals.

## When the score is unavailable

No score is displayed (the dashboard shows "—") when there is no completed analysis, or when no
completed analysis reported lines of code. Nothing is estimated or defaulted.

## Trend and comparison

- **Comparison:** the selected range (7, 30 or 90 days) is compared with the state at the *start* of the
  range, i.e. the latest completed analysis of each project at that moment. "All time" has no comparison.
- **Trend:** the score is sampled at evenly spaced moments (daily up to 30 days, weekly up to about
  7 months, every 30 days beyond). Each sample uses the latest completed analysis of every project at
  that moment, so the line holds steady between analyses. The dashed line is the same series one range
  length earlier.

## Properties and limits

- Reproducible: same issues and lines of code always give the same score.
- Comparable across projects: normalized by code size, same weights everywhere.
- Small codebases move sharply: one critical issue in 500 lines gives 33.
- Weights and the half-score density (10) are fixed in model v1. Changing them requires a new model
  version, because historical scores are recomputed from stored issues rather than stored.
