# Debt Rules

Every rule of the debt detection engine (`packages/analysis-engine/src/debt/rules/`). The registry is `DEBT_RULES` in `debt/registry.ts`; this document describes the same 24 rules — 15 debt rules and 9 security rules — and must change with them.

**What these rules are.** Findings from the syntax tree of each file: maintainability debt, and — in the [Security](#security) group — code patterns that commonly lead to vulnerabilities. None of them uses AI, and none of them changes code.

**Languages.** Rules run only on languages the engine can parse: **TypeScript** (`.ts`, `.tsx`, …), **JavaScript** (`.js`, `.jsx`, …) and the `<script>` blocks of **Vue** single-file components. Files of any other language are counted by the analysis but never checked; they produce no issues, and they lower the confidence of the score (see [DEBT_SCORE_METHODOLOGY](DEBT_SCORE_METHODOLOGY.md)).

**Thresholds.** The defaults below are a starting configuration, not universal standards. Each can be changed per project (see [P08](P08_TECHNICAL_DEBT_DETECTION.md#rule-configuration)). A rule reports when the measured value is **greater than** its threshold; a value equal to the threshold is not reported.

**Definite and potential.** A *definite* rule reports a fact that is certain (this function has 18 decision paths). A *potential* rule also measures facts, but whether they are a problem is a judgment (this class probably has too many responsibilities). The `certainty` of every issue says which.

**Locations.** Start and end lines come from the parser's node positions. They are never estimated.

| Rule | Category | Certainty | Detection | Default severity (max) | Languages |
|---|---|---|---|---|---|
| [`complexity/high-cyclomatic`](#complexityhigh-cyclomatic) | COMPLEXITY | definite | AST | HIGH (CRITICAL) | TS, JS, Vue |
| [`complexity/deep-nesting`](#complexitydeep-nesting) | DEEP_NESTING | definite | AST | MEDIUM (HIGH) | TS, JS, Vue |
| [`complexity/excessive-parameters`](#complexityexcessive-parameters) | EXCESSIVE_PARAMETERS | definite | AST | LOW (MEDIUM) | TS, JS, Vue |
| [`complexity/complex-condition`](#complexitycomplex-condition) | COMPLEXITY | definite | AST | LOW (MEDIUM) | TS, JS, Vue |
| [`maintainability/long-function`](#maintainabilitylong-function) | LONG_FUNCTION | definite | AST | MEDIUM (HIGH) | TS, JS, Vue |
| [`maintainability/large-file`](#maintainabilitylarge-file) | LARGE_FILE | definite | AST | LOW (HIGH) | TS, JS, Vue |
| [`maintainability/large-class`](#maintainabilitylarge-class) | MAINTAINABILITY | definite | AST | MEDIUM (HIGH) | TS, JS, Vue |
| [`maintainability/high-fan-out`](#maintainabilityhigh-fan-out) | MAINTAINABILITY | potential | heuristic | LOW (MEDIUM) | TS, JS, Vue |
| [`maintainability/todo-marker`](#maintainabilitytodo-marker) | MAINTAINABILITY | definite | comment | INFO (LOW) | TS, JS, Vue |
| [`duplication/duplicate-function`](#duplicationduplicate-function) | DUPLICATION | definite | tokens | MEDIUM (HIGH) | TS, JS, Vue |
| [`smell/god-class`](#smellgod-class) | CODE_SMELL | potential | heuristic | HIGH (HIGH) | TS, JS, Vue |
| [`smell/magic-numbers`](#smellmagic-numbers) | CODE_SMELL | potential | heuristic | INFO (LOW) | TS, JS, Vue |
| [`dead-code/unreachable`](#dead-codeunreachable) | DEAD_CODE | definite | AST | LOW (MEDIUM) | TS, JS, Vue |
| [`dead-code/unused-import`](#dead-codeunused-import) | DEAD_CODE | definite | names | INFO (INFO) | TS, JS |
| [`dead-code/unused-variable`](#dead-codeunused-variable) | DEAD_CODE | definite | names | LOW (LOW) | TS, JS |

All rules are at version 1. A rule's version is raised whenever its detection logic or default thresholds change; every issue stores the version that produced it.

---

## Complexity

### complexity/high-cyclomatic

Cyclomatic complexity of one function: 1, plus 1 for every `if`, loop, `case`, `catch`, conditional expression and `&&` / `||` / `??`. Nested functions are measured on their own.

- **Thresholds:** `threshold` 15, `critical` 25.
- **Severity:** HIGH above `threshold`, CRITICAL above `critical`. Raised one level (never above CRITICAL) when the same function is also over at least two of: length, nesting, parameter limits.
- **Evidence:** the complexity, the threshold, the function's length, nesting depth and parameter count.
- **Remediation:** extract branches into named functions, replace condition chains with lookup tables or early returns, cover the function with tests before changing it.

### complexity/deep-nesting

Deepest level of nested `if`, loop, `switch`, `try` and conditional blocks inside one function.

- **Threshold:** `threshold` 4.
- **Severity:** MEDIUM; HIGH when the depth is more than 2 above the threshold. Raised one level under the same function-pressure rule as above (max HIGH).

### complexity/excessive-parameters

Number of declared parameters of a function. A destructured object counts as one parameter.

- **Threshold:** `threshold` 5.
- **Severity:** LOW; MEDIUM when more than 3 above the threshold.

### complexity/complex-condition

A single condition (of `if`, `while`, `for`, `do`, a conditional expression) with many logical operators (`&&`, `||`, `??`).

- **Threshold:** `threshold` 3 operators.
- **Severity:** LOW; MEDIUM above twice the threshold.
- **Not reported** inside a function that already has a `complexity/high-cyclomatic` issue: the condition is part of that finding.

## Maintainability

### maintainability/long-function

Lines a function spans, from its first to its last line (blank and comment lines included).

- **Thresholds:** `threshold` 50, `veryLong` 100.
- **Severity:** MEDIUM above `threshold`, HIGH above `veryLong`.

### maintainability/large-file

Code lines of a file. Blank lines and comment-only lines are not counted.

- **Thresholds:** `threshold` 500, `veryLarge` 1000.
- **Severity:** LOW above `threshold`, MEDIUM above `veryLarge`. Raised one level (max HIGH) when the file is also dense: summed complexity above 150 **and** more than 40 functions.
- **Not reported** when a reported class (large class or god class) spans at least 80% of the file: the class is the finding.

### maintainability/large-class

A class that is long or has many methods.

- **Thresholds:** `lines` 300, `methods` 20 (either is enough).
- **Severity:** MEDIUM; HIGH above twice either threshold, or when both are exceeded.
- **Not reported** when the same class is reported as `smell/god-class`.

### maintainability/high-fan-out

"High coupling" as far as one file shows it: the number of distinct modules a file imports or requires (efferent coupling).

- **Threshold:** `threshold` 20 modules.
- **Severity:** LOW; MEDIUM above twice the threshold.
- **Potential:** a module that wires others together imports many of them by design.
- **Limit:** who depends on the file (afferent coupling) is not measured — that needs module resolution across the repository.

### maintainability/todo-marker

A comment containing `TODO`, `FIXME`, `HACK` or `XXX` as a whole word in capitals. Strings and identifiers are not searched.

- **No thresholds.**
- **Severity:** INFO for `TODO`; LOW for `FIXME`, `HACK` and `XXX`, which state a problem outright.

## Code duplication

### duplication/duplicate-function

Two or more functions, anywhere in the analyzed repository, whose bodies are the same code apart from local names and literal values (type-2 clones). Bodies are compared as normalized token sequences: each local name is replaced by the order of its first appearance, each literal by its kind; names of accessed members (`.push`, `.length`) are kept.

- **Thresholds:** `minTokens` 100, `minLines` 6 — smaller functions are not compared (minimums, not limits).
- **One issue per group**, at the first occurrence (by path, then line), listing up to 10 other occurrences in its evidence.
- **Severity:** MEDIUM; LOW when fewer than 20 lines are duplicated; HIGH from 100 duplicated lines or 4 copies.
- **Not detected:** duplicated fragments smaller than a whole function; near-duplicates with added, removed or reordered statements; duplicates in files that were skipped or failed to parse.

## Code smells

### smell/god-class

A class that is over three limits **at the same time**: methods, summed cyclomatic complexity of its methods, and lines.

- **Thresholds:** `methods` 15, `complexity` 50, `lines` 300.
- **Severity:** HIGH.
- **Potential:** this is a size-and-complexity heuristic. The classic definition also uses coupling and cohesion measures that need type information the engine does not have.

### smell/magic-numbers

A function that uses several unnamed numeric literals in its logic. One issue per function.

- **Threshold:** `threshold` 2 literals.
- **Not counted:** `0`, `1`, `2` and their negatives; initializers (`const LIMIT = 50`, default parameters); object property values; array elements and indexes; enum members; type positions; JSX attribute values.
- **Severity:** INFO; LOW above three times the threshold.
- **Potential:** a number can be self-explanatory in context.

### dead-code/unreachable

Statements after `return`, `throw`, `break` or `continue` in the same block. Function declarations (hoisted) and type-only declarations after the jump are not reported.

- **No thresholds.**
- **Severity:** LOW; MEDIUM when more than 10 lines are unreachable.
- **Not detected:** code that is unreachable for other reasons (a condition that is always false, a function that is never called).

### dead-code/unused-import

An imported name that appears nowhere else in the file. Side-effect imports (`import './x'`) are not reported.

- **No thresholds. Severity:** INFO.
- **Decided by names, without type information.** A name that also appears in a comment, or `React` (needed by the classic JSX transform), is treated as used.
- **Not run on Vue files:** the template can use what the script only imports.

### dead-code/unused-variable

A variable declared inside a function whose name appears nowhere else in the file.

- **No thresholds. Severity:** LOW.
- **Not reported:** names starting with `_`, loop variables of `for…in` / `for…of`, variables next to a rest pattern, ambient declarations, declaration files (`.d.ts`).
- **Not detected:** unused function parameters, unused module-level variables, and a variable shadowed by another of the same name that *is* used.
- **Not run on Vue files.**

---

## Security

Code patterns that commonly lead to vulnerabilities, found in the syntax tree of one file. Category `SECURITY`.

- **What a finding means.** The pattern is present — not that it is exploitable. There is no type information and no data flow across functions or files, so whether untrusted input can reach the code is for the reader to judge. Severity is higher when the value is visibly assembled (a template literal with substitutions or string concatenation) than when it is a plain variable.
- **Not in the debt score.** Security findings are listed, filtered, triaged and exported like every other issue, but add no points to the debt score ([DEBT_SCORE_METHODOLOGY](DEBT_SCORE_METHODOLOGY.md)).
- **Secrets are never stored.** A secret finding records the kind of secret or the name it is assigned to — never its value.
- **No thresholds.** Each rule can be turned off or have its severity overridden per project.
- **Not a security audit.** Dependency vulnerabilities, authentication and authorization logic, server configuration, and anything that needs data flow (path traversal, SSRF, prototype pollution, open redirects) are not detected.

### security/eval

`eval(…)`, `new Function(…)`, and `setTimeout` / `setInterval` with a string as their first argument.

- **Severity:** HIGH when the string is a template with substitutions or a concatenation, MEDIUM for any other non-fixed value, LOW for a fixed string. **Certainty:** definite.

### security/command-injection

`exec` / `execSync` of `child_process` (or `node:child_process`), bound by `import { exec }`, a namespace or default import, or `require`, called with a command that is not a fixed string.

- **Severity:** CRITICAL for a template with substitutions or a concatenation, HIGH otherwise.
- **Not reported:** fixed commands, `execFile` and `spawn` (no shell), a local function that happens to be named `exec`.

### security/sql-injection

`.query`, `.execute`, `.raw`, `.unsafe`, `.queryRaw` and `.executeRaw` called with a template with substitutions or a concatenation whose fixed text looks like SQL (`SELECT … FROM`, `INSERT INTO`, `UPDATE … SET`, `DELETE FROM`, `WHERE`); and `$queryRawUnsafe` / `$executeRawUnsafe` with any non-fixed argument.

- **Severity:** HIGH when the SQL is assembled in place, MEDIUM for an unsafe raw call with a variable.
- **Not reported:** parameterised queries (`query('… $1', [id])`) and tagged templates (`` sql`…` ``, `` prisma.$queryRaw`…` ``), which escape their values.

### security/html-injection

A non-fixed value assigned to `innerHTML` / `outerHTML`, passed to `document.write` / `writeln` or as the HTML of `insertAdjacentHTML`, or given to `dangerouslySetInnerHTML.__html`.

- **Severity:** HIGH for a template with substitutions or a concatenation, MEDIUM otherwise.
- **Not reported:** fixed HTML, and values passed through a call whose name contains `sanitize`, `purify` or `escape`.
- **Not run on Vue templates** (`v-html`): only `<script>` blocks are parsed.

### security/weak-crypto

`createHash` / `createHmac` with `md2`, `md4`, `md5` or `sha1`; `createCipheriv` / `createDecipheriv` with DES, 3DES, RC2, RC4, Blowfish or an ECB mode; and the deprecated `createCipher` / `createDecipher`.

- **Severity:** MEDIUM for ciphers, LOW for hashes (often used as non-security checksums — ignore those with that reason).

### security/tls-verification-disabled

`rejectUnauthorized: false`, `strictSSL: false`, or `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`.

- **Severity:** HIGH. **Certainty:** definite.

### security/hardcoded-secret

A string with the format of a known credential — private key block, AWS access key ID, GitHub token, Slack token, Stripe live secret key, Google API key — or a fixed value of at least 8 characters containing letters and digits assigned to a name such as `password`, `secret`, `apiKey`, `accessToken`, `privateKey` or `clientSecret`.

- **Severity:** CRITICAL for a private key, HIGH for other known formats, MEDIUM for a name match.
- **Not reported:** placeholders (`your-…`, `example`, `changeme`, `xxxx`, `<…>`, `${…}`), values with spaces, and name matches in test, fixture, mock and example files (known formats are still reported there, with lower confidence).

### security/insecure-random

`Math.random()` assigned to, or called in a function named like, a token, secret, password, salt, nonce, OTP, session ID, API key or CSRF value.

- **Severity:** MEDIUM.

### security/permissive-cors

An object with `credentials: true` and `origin: '*'` or `origin: true`.

- **Severity:** HIGH.

---

## Not implemented

These are commonly listed as technical debt and are **not** detected, because the engine cannot establish them reliably from one file's syntax tree:

| Not detected | Why |
|---|---|
| Low cohesion | Needs field-usage analysis per method with type information. |
| Feature envy, data clumps | Need type information and cross-file data flow. |
| Deprecated API usage | Needs type declarations and package metadata. |
| Afferent coupling, dependency cycles | Need module resolution across the repository. |
| Near-duplicate and sub-function clones | Only whole-function type-2 clones are compared. |
| Unused parameters, exports and module-level variables | Need cross-file reference analysis. |
| Naming conventions | No rule; conventions are project-specific. |
| Dependency risk, deprecated packages | No package scanning exists. |
| Anything in a language other than TypeScript, JavaScript and Vue scripts | No parser. |

## Adding a rule

1. Write a module in `debt/rules/` exporting a `FileRule` (judges one file) or `RepositoryRule` (needs all files). It reads `SourceFacts`; it never sees source text.
2. Give it an `id` (`group/name`, never reused), `version: 1`, name, description, category, languages, detection method, certainty, default and maximum severity, thresholds, remediation steps and its anchor in this document.
3. Add it to `DEBT_RULES` in `debt/registry.ts`, document it here, and test it: reported, not reported, exactly at the threshold, a file with a syntax error, a language without a parser.
