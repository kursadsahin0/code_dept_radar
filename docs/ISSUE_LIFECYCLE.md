# Issue Lifecycle

How an issue is identified across analyses and how its status changes. Code: `apps/web/src/server/analysis/debt.ts` (carry-over), `apps/web/src/modules/issues/service.ts` (user changes), `ISSUE_TRANSITIONS` in `packages/shared/src/domain.ts`.

## Identity: the fingerprint

An issue row belongs to one analysis. What makes two rows "the same issue" is the **fingerprint**: the first 40 hex characters of SHA-256 over

```
rule id · file path · identity within the file · ordinal
```

- *Identity* is given by the rule and never contains a line number: the function's name and enclosing class, the class name, the imported name and module, the marker text, the hash of a duplicated body.
- *Ordinal* separates findings with the same identity in one file (two identical TODO comments), in source order.
- The rule's **version is not part of it**, so a rule update does not orphan the history of existing issues.

Consequences: an issue keeps its fingerprint when code above it is added or removed. It gets a new one — and is a new issue — when the function or file is renamed or moved.

Within one analysis a fingerprint is stored once (`UNIQUE (analysis_id, fingerprint)`); should the engine ever report one twice, the first is kept.

## Statuses

| Status | Meaning | Counts as debt |
|---|---|---|
| `OPEN` | Detected, nobody has decided anything. | yes |
| `ACKNOWLEDGED` | The team has seen it and accepts it as debt to pay. | yes |
| `REOPENED` | It had disappeared and was detected again. Set by the engine only. | yes |
| `RESOLVED` | A user marked it as resolved. | no |
| `WONT_FIX` | Ignored: the team will not act on it. | no |
| `FALSE_POSITIVE` | Ignored: the team considers the finding wrong. | no |

The phase specification names four states — `OPEN`, `ACKNOWLEDGED`, `RESOLVED`, `IGNORED`. **`IGNORED` is stored as `WONT_FIX` or `FALSE_POSITIVE`**, the two reasons the existing data model already distinguished; the ignore endpoint takes the reason and defaults to `WONT_FIX`. `REOPENED` is an addition that marks a returning issue.

## Changes a user can make

| From | To |
|---|---|
| `OPEN`, `REOPENED` | `ACKNOWLEDGED`, `RESOLVED`, `WONT_FIX`, `FALSE_POSITIVE` |
| `ACKNOWLEDGED` | `OPEN`, `RESOLVED`, `WONT_FIX`, `FALSE_POSITIVE` |
| `RESOLVED`, `WONT_FIX`, `FALSE_POSITIVE` | `OPEN` |

- Permission `issue:triage` (owner, admin, member).
- Only issues of the project's **latest debt-evaluated analysis** can be changed. Issues of older analyses are history and answer `CONFLICT`.
- Setting the status an issue already has is a no-op.
- The change stores who made it, when, and an optional note (up to 500 characters), and adds a `STATUS_CHANGED` event.
- Two simultaneous changes: one is applied, the other answers `CONFLICT`.

## What the engine does at each analysis

When an analysis completes, every detected issue gets its starting status from the project's history:

| The fingerprint… | Status | Event |
|---|---|---|
| was never seen in the project | `OPEN` | `DETECTED` |
| is in the previous analysis | the status it has there, with who changed it and the note | — |
| is not in the previous analysis but in an older one, last status unresolved | `REOPENED` | `REAPPEARED` |
| is not in the previous analysis but in an older one, last status `RESOLVED` / `WONT_FIX` / `FALSE_POSITIVE` | that status | `REAPPEARED` |

and every fingerprint of the previous analysis that is no longer detected gets a `DISAPPEARED` event.

Rules that follow from this:

- **A decision made by a user is never reverted by the engine.** An issue marked resolved or ignored stays so for as long as it keeps being detected — including when the code was not actually changed. It is not reopened automatically.
- **Disappearing is not resolving.** When a finding is no longer detected, nothing is marked `RESOLVED`; the row stays in the analysis that found it, and the event records the disappearance. Whether it was fixed, moved or renamed is not something the engine can know.
- **A returning issue is linked to its history** through the fingerprint: it keeps its first-detection date, and its events show when it disappeared and came back.
- "Previous analysis" means the project's latest completed analysis that was evaluated for debt. Failed and cancelled analyses are skipped.

`firstDetectedAt` is the time of the first analysis that found the fingerprint and is copied to every later row.

## History

`issue_events` holds one row per event: `DETECTED`, `REAPPEARED`, `DISAPPEARED`, `STATUS_CHANGED`, with the statuses before and after, the analysis, and for user changes the actor and note. Events are keyed by project and fingerprint, so the history of an issue spans all analyses. The issue detail endpoint returns the latest 100, newest first.

Deleting a project deletes its issues and events. Deleting a user keeps the events and clears the actor.

## Limits

- Renaming or moving a function or file starts a new issue; the old one "disappears". There is no rename detection.
- `RESOLVED` is a statement by a user, not a verification by the engine.
- Statuses are per project. The same code in two projects has the same fingerprint, and the two issues are independent.
