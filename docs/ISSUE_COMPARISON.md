# Analysis Comparison

The Compare tab of an analysis (`?tab=compare`) compares it with an **earlier analysis of the same project**. Service: `compareAnalyses` in `apps/web/src/modules/analysis/compare.ts`. API: `GET /api/analyses/{id}/compare?base=&bucket=&page=`.

## Which analyses can be compared

- Both must be `COMPLETED` and have debt results (a recorded score).
- Both must belong to the same project of the caller's organization. An analysis of another project or organization as `base` is "not found".
- Without `base`, the closest earlier analysis of the project that has debt results is used ("previous vs. this one"). The picker lists the project's other comparable analyses; choosing a later one works too and simply reverses the direction.
- When there is nothing to compare with, the tab says so. A `base` that cannot be used falls back to the default with the reason shown.

## Metrics

| Metric | Source |
| --- | --- |
| Technical Debt Score | recorded score of each analysis |
| Total, critical, high, medium, low issues | counts recorded with the score: the issues that were unresolved when each analysis completed |
| Files analyzed | files parsed successfully |
| Estimated remediation effort | recorded with the score; an estimate |

These are the snapshots taken when each analysis completed. Later status changes do not alter them, so two analyses are compared as they were.

A change is colored as better or worse where that is defined (fewer issues, less effort, higher score). Files analyzed is shown without a judgement.

### When the scores are not compared

The score difference is shown only when both analyses have a score **and** were scored with the same `methodologyVersion`. Otherwise both values are still listed, the change column shows "—", and a notice says why: different methodology versions, or insufficient data in one of them. A difference between scores of two formulas would not mean anything.

## Issue changes

Issues are matched by **fingerprint** — rule, file and symbol, independent of line numbers and rule version ([ISSUE_LIFECYCLE.md](ISSUE_LIFECYCLE.md)). An issue that moved a few lines is the same issue; a function that was renamed or moved to another file is a new one and the old one is gone.

| Group | Definition |
| --- | --- |
| **New** | fingerprint in this analysis, not in the earlier one |
| **No longer detected** | fingerprint in the earlier analysis, not in this one |
| **Persistent** | in both, same severity |
| **Severity increased** | in both, rated more severe in this analysis |
| **Severity decreased** | in both, rated less severe in this analysis |

One `FULL OUTER JOIN` of the two analyses' issues on the fingerprint produces the five counts and the page of the selected group (25 rows, most severe first). Each row links to the issue in the analysis it belongs to.

### "No longer detected" is not "resolved"

The engine cannot know why a finding disappeared: the code may have been fixed, moved, renamed or deleted. The group is therefore named for what was observed. The status column adds what a person decided:

- *Marked resolved, and no longer detected* — someone marked the issue resolved, and the later analysis agrees with it.
- *Was Open* (or another status) — it disappeared without having been marked.

Conversely, in the groups of issues that are still present, *Was marked resolved, still detected* flags an issue someone marked resolved that the next analysis found again. The engine never reverts a person's decision, and never treats the decision as proof that the code changed.

## Rules that did not run the same way

A difference between two analyses only says something about the code if the rule looked for the same thing both times. For every rule, the recorded runs of the two analyses (`analysis_rule_runs`) are compared:

| Situation | Effect |
| --- | --- |
| Completed in both, same rule version, same thresholds and severity override | compared |
| Rule **version** differs | left out — reason "the rule changed between the two analyses" |
| **Thresholds or severity override** differ | left out — "configured differently" |
| Disabled, failed or missing in one of them | left out — "did not run to completion in both" |
| Disabled in both | nothing to compare, not mentioned |
| Same version, but one analysis has no recorded thresholds (made before P09) | compared, with a notice that the thresholds of that analysis are unknown |

Issues of left-out rules appear in **none** of the five groups, and the tab lists those rules with the reason (and both versions for a version change). Without this, raising a threshold would look like dozens of fixed issues, and a stricter rule version like a regression.

The metrics table still contains the left-out rules, because it shows each analysis' own recorded totals; the notice says so.

## Limits

- Thresholds are recorded from P09 on. Comparisons that involve an older analysis cannot verify its thresholds and say so.
- A rule run that hit the per-rule cap (2,000 issues) dropped findings; issues beyond the cap can appear as new or gone between two capped runs. The cap is recorded per run (`dropped`) but the comparison does not yet warn about it.
- Fingerprints follow rule + file + symbol. Renaming a function or moving a file shows as one issue gone and one new.
- Exactly two analyses are compared. Trends over many analyses are P10.
