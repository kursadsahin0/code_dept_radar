# Issue lifecycle analytics

What happened to issues between an analysis and the previous completed analysis
of the same branch.

## Identity

Issues are matched by **fingerprint** (P06/P09), not by line number, so moving
code inside a file does not create a "new" issue.

## Categories

For an analysis H and its predecessor B:

| Category | Definition |
| --- | --- |
| New | fingerprint in H, not in B, and never in an earlier analysis |
| Reappeared | fingerprint in H, not in B, but in an earlier analysis |
| Persistent | fingerprint in H and in B |
| Gone from the code | in B, not in H, and its file was parsed again in H or no longer exists |
| Not detected, file not analyzed | in B, not in H, but its file was skipped or failed to parse in H |

The last category exists because absence of a finding in a file nobody read is
not evidence of a fix. Such issues are never counted as resolved.

The first analysis of a branch has no predecessor: its lifecycle values are
`null` and it is labelled a starting point.

## Rules that ran differently

Only rules that ran identically in both analyses are compared (same rule,
version, enabled state and thresholds — P09 `compareRuleRuns`). Issues of other
rules are left out of that pair and the number of excluded rules is shown.

## Manual changes are a different metric

| Metric | Source |
| --- | --- |
| Marked resolved, ignored, reopened by a user | `IssueEvent` rows of the analysis |
| Gone from the code | comparison of two analyses |

They are never added together. An issue marked RESOLVED stays "detected" until
a later analysis no longer finds it.

`IssueEvent` (P06) serves as the history-event record; no second event model
was added.

## Effort

New effort is the estimated effort of new and reappeared issues; removed effort
is that of issues gone from the code. Manual status changes do not move either.
