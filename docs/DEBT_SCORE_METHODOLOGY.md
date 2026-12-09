# Technical Debt Score Methodology

Version **2**. Code: `packages/analysis-engine/src/debt/score.ts` (formula), `effort.ts` (effort). The same functions are used by the worker, the API, the dashboard and the tests. This document replaces the model described in [TECHNICAL_DEBT_SCORE](TECHNICAL_DEBT_SCORE.md) (version 1).

## What the score is

A number from **0 to 100; higher is healthier**. 100 means no weighted debt was detected. It measures the debt *this engine's rules detected* relative to the size of the analyzed code — nothing else. It is not a general code quality grade, not a security rating, and it is never random or estimated: every input is counted.

## Formula

```
points  = Σ over unresolved issues:  severityWeight × (confidence ÷ 100)
density = points ÷ (code lines ÷ 1,000)
score   = round( 100 ÷ (1 + density ÷ 10) )
```

| Severity | CRITICAL | HIGH | MEDIUM | LOW | INFO |
|---|---|---|---|---|---|
| Weight | 10 | 5 | 2 | 1 | 0 |

- **Unresolved** means status `OPEN`, `REOPENED` or `ACKNOWLEDGED`. Resolved and ignored issues do not count.
- **Confidence** (0–100) is each issue's own ([SEVERITY_METHODOLOGY](SEVERITY_METHODOLOGY.md)): a finding the engine is half sure of weighs half.
- **Code lines** are those of successfully parsed files (blank and comment lines excluded). Dividing by them is the size normalization: the same issues weigh less in a larger codebase.
- **INFO** issues are listed and counted but weigh 0.
- The curve gives 100 at no debt, **50 at 10 weighted points per 1,000 code lines**, and approaches 0 without reaching below it.

Worked example: 1 CRITICAL (confidence 100), 4 HIGH (confidence 90) and 10 LOW (confidence 80) in 12,000 code lines → points = 10 + 18 + 8 = 36 → density = 3.0 → score = round(100 ÷ 1.3) = **77**.

## What is reported with the score

Stored per analysis in `debt_scores` and returned by the API:

| Field | Meaning |
|---|---|
| `totalIssues`, counts per severity | Unresolved issues. |
| `weightedPoints`, `linesOfCode` | The two inputs of the formula. |
| `categories` | Issues and points per category — shows where the score comes from. |
| `affectedFiles`, `affectedFunctions` | Distinct files and functions with at least one unresolved issue. |
| `estimatedEffortMinutes` | See *Effort* below. |
| `confidence` | See *Confidence of the score* below. |
| `methodologyVersion` | 2. |

Affected files, affected functions and categories are **reported, not multiplied in**: the score already normalizes by size, and weighting by spread as well would count the same debt twice.

## Insufficient data

When there is not enough analyzed code to normalize by, the status is `INSUFFICIENT_DATA`, the score is `null`, and a reason is stored. The issues are still listed and counted.

| Reason | Condition |
|---|---|
| `NO_RULES_RUN` | No rule completed. |
| `NO_PARSED_FILES` | No file was parsed successfully. |
| `TOO_FEW_CODE_LINES` | Fewer than 100 parsed code lines — one issue would swing the score. |
| `LOW_PARSE_COVERAGE` | Fewer than half of the files of supported languages could be parsed. |

A repository written only in unsupported languages therefore gets no score rather than a perfect one.

## Confidence of the score

```
confidence = round( 100 × parseCoverage × languageCoverage × ruleCoverage )
```

- **parseCoverage** = parsed files ÷ (parsed + failed files)
- **languageCoverage** = lines in languages with a parser ÷ lines in all recognized languages
- **ruleCoverage** = rules completed ÷ (rules completed + rules failed); disabled rules are a choice and are not counted

It says how much of the repository the score rests on. A repository that is half Python has a confidence of at most 50: the score describes only the other half.

## Effort

Each issue gets an estimated remediation effort in minutes, from the range of its severity:

| Severity | INFO | LOW | MEDIUM | HIGH | CRITICAL |
|---|---|---|---|---|---|
| Range | 5 | 5–15 | 15–60 | 60–240 (1–4 h) | 240–480 (4 h and more) |

```
position = (rule.effortWeight + strength) ÷ 2          both 0…1
effort   = range.min + position × (range.max − range.min)      rounded to 5 minutes
```

`effortWeight` is a fixed property of the rule (removing an unused import is at the low end of its range, splitting a class at the high end); `strength` is how far the measurement is beyond its limit.

**Total effort does not add overlapping work twice.** Issues that lie in the same function are fixed by the same refactoring: for each function the largest effort counts in full and each other issue at 25%. Issues without an enclosing function (file- and class-level) are added in full.

**These are estimates.** They are planning ranges chosen by the authors of the engine, not measurements of how long anyone took. The API names the field `estimatedEffortMinutes`, and any interface must present it as an estimate.

## Recorded and current score

- The **recorded** score is calculated once, when the analysis completes, from the statuses the issues have at that moment (statuses carried over from the previous analysis — see [ISSUE_LIFECYCLE](ISSUE_LIFECYCLE.md)). It is a snapshot and is not rewritten.
- The **current** score applies the same formula to the statuses as they are now. The API returns both; the dashboard uses current statuses.

## Organization score and trend

The dashboard pools the points and code lines of the latest debt-evaluated analysis of every active project: `score = f(Σ points ÷ Σ code lines)`. Large projects weigh more; it is not an average of project scores. Projects whose latest analysis has insufficient data are left out and the dashboard says how many projects the score is based on.

## Limits

- Security findings (category `SECURITY`) are counted in `totalIssues` and the severity counts but add **no points**: the score measures maintainability debt, and a vulnerability is not a matter of degree to average into it. Look at security findings on their own.
- The score only knows what the 15 debt rules can see in TypeScript, JavaScript and Vue script code. Architecture, tests, documentation, dependencies and performance are outside it.
- The weights (10/5/2/1/0) and the midpoint (10 points per 1,000 lines) are conventions. They make scores comparable across analyses of this product, not with other tools.
- Changing rule thresholds changes which issues exist, and therefore the score. Compare scores over time only under the same configuration.
- A version change of this methodology is recorded with every score (`methodologyVersion`), so old scores are never silently reinterpreted.
