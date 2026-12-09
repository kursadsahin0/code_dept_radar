# Severity and Confidence Methodology

How the debt engine rates an issue. Code: `packages/analysis-engine/src/debt/severity.ts`, `confidence.ts`. Both are pure, deterministic functions: the same code and configuration always give the same values.

Severity and confidence answer different questions and are calculated independently:

- **Severity** — how costly is this, if it is true?
- **Confidence** — how sure is the engine that it is true?

A finding can be critical and uncertain, or informational and certain. Neither is derived from the other.

For debt rules, severity describes maintainability cost. For the security rules ([DEBT_RULES](DEBT_RULES.md#security)), it describes how directly the pattern can be abused; it is still not a CVSS score.

## Severity

Levels: `CRITICAL`, `HIGH`, `MEDIUM`, `LOW`, `INFO`.

```
severity = min( rule.maxSeverity , base + (aggravating ≥ 2 ? 1 level : 0) )
```

1. **Base.** The rule rates its own measurement against its thresholds (for example: complexity above 15 is HIGH, above 25 is CRITICAL). Each rule's steps are listed in [DEBT_RULES](DEBT_RULES.md).
2. **Aggravation.** Severity is not decided by one metric alone. A rule also counts *other measured problems of the same code*:
   - function rules (complexity, length, nesting, parameters) count how many of the **other three** dimensions the same function exceeds;
   - the large-file rule counts whether the file is also dense in logic (summed complexity above 150, more than 40 functions);
   - the large-class rule counts 2 when both of its limits are exceeded.

   With two or more aggravating factors the severity is raised by one level.
3. **Ceiling.** A rule never rates above its `maxSeverity`: a TODO comment cannot become HIGH, whatever surrounds it.
4. **Override.** A project can fix the severity of a rule (`severityOverride`). The override replaces steps 1–3.

Example: a function with complexity 21 is HIGH. The same function, also 70 lines long and nested 5 levels deep, has two aggravating factors and is CRITICAL.

## Confidence

A whole number from 0 to 100.

```
confidence = round( 100 × method × parser × truncation × (0.8 + 0.2 × strength) )
```

| Factor | Values | Meaning |
|---|---|---|
| **method** | AST 1.0 · names 0.9 · tokens 0.9 · comment 0.85 · heuristic 0.7 | How the rule establishes its finding. A value measured on the syntax tree is certain; a decision by names lacks type information; a heuristic is a judgment. |
| **parser** | TypeScript 1.0 · JavaScript 1.0 · Vue 0.9 | How completely the language is parsed. In a Vue file only the script blocks are read. |
| **truncation** | 1.0, or 0.9 | 0.9 when the file had more facts than the engine keeps per file, so the rule saw a part of it. |
| **strength** | 0 … 1 | How clear the evidence is. For threshold rules: 0 just above the threshold, 1 from 50% above it. For duplicates: 1 from three times the minimum size. For facts that are simply true (an unused import, unreachable code): 1. |

The stored `confidence` band is derived from the number: **HIGH** from 80, **MEDIUM** from 60, **LOW** below.

Examples:

| Finding | Calculation | Confidence |
|---|---|---|
| Complexity 30 (limit 15), TypeScript | 100 × 1 × 1 × 1 × 1.0 | 100 |
| Complexity 16 (limit 15), TypeScript | 100 × 1 × 1 × 1 × 0.827 | 83 |
| Complexity 30 in a Vue script | 100 × 1 × 0.9 × 1 × 1.0 | 90 |
| Unused import, TypeScript | 100 × 0.9 × 1 × 1 × 1.0 | 90 |
| God class, all limits just exceeded | 100 × 0.7 × 1 × 1 × 0.8 | 56 |

Confidence is used in two places: it is shown with every issue, and it weighs the issue in the debt score ([DEBT_SCORE_METHODOLOGY](DEBT_SCORE_METHODOLOGY.md)).

## Limits

- The factors are fixed constants chosen by the authors of the engine. They rank findings consistently; they are not probabilities measured against a labeled data set.
- Strength reflects distance from a threshold, and thresholds are configuration. Changing a threshold changes confidence.
- Confidence says how sure the engine is of the *measured fact*. For potential rules, whether that fact is a problem remains a human decision — which is what the `certainty` field marks.
