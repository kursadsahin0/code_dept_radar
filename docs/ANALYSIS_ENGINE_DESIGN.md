# Code Debt Radar — Analysis Engine Design

> Status: **Draft for approval (Phase 01)** · Last updated: 2026-12-07
> Related: [SYSTEM_ARCHITECTURE §6–7](./SYSTEM_ARCHITECTURE.md) · [SECURITY_PLAN §5](./SECURITY_PLAN.md#5-analysis-sandbox) · [PRODUCT_REQUIREMENTS §6–7](./PRODUCT_REQUIREMENTS.md)

## 1. Goals and non-goals

**Goals**
- Static, deterministic analysis: same input + same engine version + same config ⇒ identical output.
- Language-agnostic core; language behavior lives in adapters added progressively.
- Safe on hostile input: malformed, enormous, adversarial, or binary files must never crash the run or exhaust resources.
- Output a **normalized, versioned** result that the platform can ingest without language-specific logic.
- Fast enough for interactive use; incremental on re-runs.

**Non-goals**
- Executing, building, installing, or type-checking-with-dependencies the repository.
- Being a general-purpose linter (we do not replicate ESLint's style rules).
- Semantic analysis requiring full type resolution across `node_modules` (not available — we never install).

## 2. Independence from the web application

```
packages/
  analysis-core/        ← pipeline, adapter contract, rule engine, normalization, result schema
  analyzer-javascript/  ← JS/TS/JSX/TSX adapter (+ React rules)
  analyzer-vue/         ← SFC splitter delegating <script> to analyzer-javascript   (later)
  analyzer-python/      ← (later)
  analyzer-go/ analyzer-java/ analyzer-php/  ← (later)
  dependency-analysis/  ← manifest/lockfile parsers (pure); advisory lookups live in the worker
  scoring/              ← debt scoring model (pure functions, versioned)
apps/
  scanner-cli/          ← entrypoint used inside the sandbox AND by developers locally
```

Hard rules (enforced with ESLint import boundaries + `package.json` deps):
- No package in the engine imports `next`, `react`, `@prisma/*`, auth, or any network client.
- Engine packages do not read environment variables except through an explicit `EngineOptions` object.
- `scanner-cli` is the only entrypoint that touches the file system for input/output paths.

## 3. Pipeline

```
┌─────────┐  ┌──────────┐  ┌──────────┐  ┌─────────┐  ┌──────────┐  ┌──────────┐  ┌───────────┐  ┌────────┐
│ Acquire │→ │ Discover │→ │ Classify │→ │  Parse  │→ │ Per-file │→ │Cross-file│→ │ Normalize │→ │ Output │
│ (orch.) │  │  files   │  │ language │  │  (AST)  │  │  rules   │  │ analyses │  │ + dedupe  │  │  JSON  │
└─────────┘  └──────────┘  └──────────┘  └─────────┘  └──────────┘  └──────────┘  └───────────┘  └────────┘
   trusted        ───────────────────────── sandbox (untrusted input) ─────────────────────────
                                                                                     │
                                                         orchestrator: validate → advisories → score → diff → persist
```

### 3.1 Acquire (orchestrator, trusted)
Fetches source at an exact commit (GitHub) or retrieves the uploaded archive object, places it on a volume, and computes the list of changed files vs. the base run's commit when incremental mode applies. See [SYSTEM_ARCHITECTURE §7](./SYSTEM_ARCHITECTURE.md#7-repository-integration-strategy).

### 3.2 Discover
- Walks the tree with `lstat` — **symlinks are never followed**; symlinks are recorded as skipped.
- Archive extraction (uploads) happens here, inside the sandbox, with: entry path normalization, rejection of absolute paths and `..` segments, max entries (e.g. 200k), max total uncompressed size, max compression ratio (zip-bomb guard).
- Applies, in order:
  1. **Built-in exclusions**: `.git/`, `node_modules/`, `vendor/`, `bower_components/`, `dist/`, `build/`, `out/`, `.next/`, `coverage/`, `__pycache__/`, `.venv/`, `venv/`, `target/`, `*.min.js`, `*.map`, `*.lock` (lockfiles are only consumed by dependency analysis), images/fonts/binaries.
  2. **Generated-file detection**: header markers (`@generated`, `DO NOT EDIT`, `Code generated … DO NOT EDIT.`), and minification heuristics (avg line length > 300 chars).
  3. **Project config** exclusions/inclusions (`AnalysisConfig.config` from the UI).
  4. **Repository config file** `.debtradar.yml` (optional; parsed with a safe YAML parser, size ≤ 64 KB, validated with Zod; merged *under* UI config — UI wins on conflict; invalid file → run continues with a `CONFIG_WARNING` diagnostic).
- Glob semantics: gitignore-style patterns (`picomatch`), relative to project root.
- Limits: max files (plan-based), max file size per file (default 1 MB; larger → `FILE_TOO_LARGE` diagnostic), binary detection (NUL byte in first 8 KB), UTF-8 decode with replacement and diagnostic on invalid sequences.

### 3.3 Classify
Language detection by extension first, then shebang, then (rarely) content sniffing. Mapping table owned by the adapter registry: each adapter declares `extensions`, `filenames`, `shebangs`. Files with no adapter → `UNSUPPORTED_LANGUAGE` diagnostic and counted in summary (transparency).

### 3.4 Parse
- **web-tree-sitter (WASM)** grammars for all languages. Rationale:
  - One parsing technology and one CST-walking utility layer for every language.
  - **Error-tolerant**: real-world repos contain syntax errors and in-progress code; tree-sitter still produces a tree with `ERROR` nodes.
  - Runs as WASM: memory-bounded, no native addons executing in our process, identical behavior across platforms.
  - Mature grammars exist for all eight target languages (JS, TS, TSX, Python, Java, PHP, Go, Vue).
- Per-file **parse timeout** (default 5s) and per-file memory guard (reject source > max size before parsing). Exceeded → `TIMEOUT` diagnostic, file skipped, run continues.
- Parse trees are released immediately after per-file rules run (avoid holding all ASTs in memory). Cross-file analyses consume compact **per-file facts** (see §5), not ASTs.
- Deeper language tooling (e.g. TypeScript compiler API for module resolution) may be added by an adapter if it can run without installing dependencies; it must respect the same time/memory budget.

### 3.5 Per-file rules
Each adapter maps its CST into a small **language-neutral model** (`FileModel`: functions, classes, blocks, branches, imports, exports, identifiers, tokens), and core rules run on that model. Adapter-specific rules can operate on the raw CST when needed.

### 3.6 Cross-file analyses
Run after all files are processed, using collected facts:
- Duplicate code detection (token fingerprints from every file).
- Dead code (module graph from imports/exports).
- God-file / coupling metrics (fan-in/fan-out) — P1.

### 3.7 Normalize
Converts all findings into `NormalizedIssue` (§9), computes fingerprints, applies severity overrides and rule toggles from config, attaches effort estimates, and removes duplicates (same fingerprint).

### 3.8 Output
Writes `result.json` (gzip) to the output volume. The orchestrator then validates, enriches dependency findings with advisories (network, trusted side), computes scores, diffs against the previous run, and persists.

## 4. Adapter architecture

### 4.1 Contract

```ts
export interface LanguageAdapter {
  readonly id: string;                       // "javascript"
  readonly version: string;                  // semver; part of cache keys
  readonly languages: readonly LanguageId[]; // ["javascript","typescript","jsx","tsx"]
  readonly supportLevel: 'full' | 'standard' | 'basic';
  readonly detection: { extensions: string[]; filenames?: string[]; shebangs?: RegExp[] };

  /** Load grammars once per process. */
  init(ctx: AdapterInitContext): Promise<void>;

  /** Parse one file and produce the language-neutral model + per-file facts. Must not throw for bad input. */
  analyzeFile(file: SourceFile, ctx: FileContext): FileAnalysis;

  /** Optional: per-language rules beyond core rules. */
  readonly rules?: readonly RuleDefinition[];

  /** Optional: language-specific cross-file contribution (e.g. module resolution for dead code). */
  resolveImports?(facts: readonly FileFacts[], ctx: ProjectContext): ModuleGraph;
}

export interface FileAnalysis {
  model: FileModel;           // functions, classes, nesting, params, branches…
  facts: FileFacts;           // compact data for cross-file passes (tokens hashes, imports, exports)
  findings: RawFinding[];     // adapter-specific findings
  diagnostics: Diagnostic[];  // parse errors, partial results
}
```

Registry: `packages/analysis-core/src/registry.ts` lists installed adapters. The marketing site's language-support matrix and the in-app support badges are generated from this registry — never written by hand.

### 4.2 Language plan

| Language | Adapter | Grammar(s) | Notes | Target support at first release of adapter |
|---|---|---|---|---|
| JavaScript / TypeScript | `analyzer-javascript` | tree-sitter-javascript, tree-sitter-typescript (ts, tsx) | Highest priority. Dead code via own import resolver honoring `tsconfig` `paths`/`baseUrl` (read as JSON, not executed). | Standard → Full |
| React | part of `analyzer-javascript` | (tsx/jsx) | Not a language — a rule pack: component size, hooks count, prop count (excessive parameters equivalent), nested ternaries in JSX, inline function density. | Rule pack |
| Vue | `analyzer-vue` | tree-sitter-vue for SFC blocks | Splits `.vue` into `<script>`/`<script setup>` (delegated to JS/TS adapter with line offset mapping) + template metrics (template size, nesting) later. | Standard |
| Python | `analyzer-python` | tree-sitter-python | Dead code: unused module-level functions/imports with `__all__` awareness; LOW confidence due to dynamic features. | Standard |
| Go | `analyzer-go` | tree-sitter-go | Exported identifier = capitalized; package-level dead code feasible with high confidence. | Standard → Full |
| Java | `analyzer-java` | tree-sitter-java | Reflection/DI frameworks (Spring) make dead code low-confidence. | Standard |
| PHP | `analyzer-php` | tree-sitter-php | Mixed HTML/PHP files; framework conventions (Laravel) affect dead code. | Standard |

Each new adapter must ship: grammar loading, `FileModel` mapping, golden fixtures for every core rule, pathological-input fixtures, benchmark on ≥ 3 real open-source repos, and docs of known limitations — before its support level is advertised.

## 5. Language-neutral model

```ts
interface FileModel {
  path: string; language: LanguageId;
  lines: { total: number; code: number; comment: number; blank: number };
  functions: FunctionModel[];
  classes: ClassModel[];
  imports: ImportRef[]; exports: ExportRef[];
}

interface FunctionModel {
  name: string | null;              // null = anonymous
  qualifiedName: string;            // "UserService.create", "<anonymous@L42>"
  kind: 'function' | 'method' | 'arrow' | 'lambda' | 'constructor' | 'component';
  range: SourceRange;               // start/end line+column
  params: number;
  linesOfCode: number;
  cyclomatic: number;
  cognitive: number;
  maxNesting: number;
  returns: number;
}

interface FileFacts {
  path: string; language: LanguageId; contentHash: string;
  tokenWindows: TokenWindowHash[];  // rolling hashes for clone detection
  imports: ImportRef[]; exports: ExportRef[]; isEntrypoint: boolean;
}
```

Adapters supply a small **language profile** used by core metric computations: which node types are branches (`if`, `case`, `catch`, `&&`, `||`, `?:`, loops), which increase nesting, which are function-like, which are comments. Cyclomatic and cognitive complexity are then computed once in core.

### 5.1 Metric definitions
- **Cyclomatic complexity** (McCabe): 1 + number of decision points (`if`, `else if`, `for`, `while`, `do`, `case` (non-default), `catch`, `&&`, `||`, `??`, ternary). Per function.
- **Cognitive complexity**: per the published SonarSource specification (increments for breaks in linear flow, nesting penalties, no increment for shorthand structures). Implemented in core against the language profile.
- **Nesting depth**: max depth of nested control structures within a function.
- **Lines of code**: non-blank, non-comment lines.

## 6. Rule system

### 6.1 Rule definition

```ts
interface RuleDefinition<P = unknown> {
  id: string;                    // "complexity/cyclomatic"
  version: number;               // bump on behavior change → recorded on issues
  category: IssueCategory;
  defaultSeverity: Severity;
  confidence: Confidence;
  languages: LanguageId[] | 'all';
  params: z.ZodType<P>;          // thresholds, validated from config
  defaults: P;
  docs: { title: string; description: string; rationale: string; suggestion: string; examples?: {bad: string; good: string} };
  effort: EffortModel;           // see §8
  severityFor?(value: number, params: P): Severity;   // magnitude-based severity
  check(target: RuleTarget, params: P, report: Reporter): void;
}
```

- Rules are pure functions of their input; no I/O.
- Rule IDs are stable forever; removed rules are deprecated, not reused.
- `RuleDefinition` docs are upserted into the `rule_definitions` table at deploy for the UI.

### 6.2 Initial rule set (JS/TS first)

| Rule ID | Category | Default threshold | Severity scale | Confidence |
|---|---|---|---|---|
| `complexity/cyclomatic` | COMPLEXITY | > 10 | 11–20 MEDIUM, 21–40 HIGH, > 40 CRITICAL | HIGH |
| `complexity/cognitive` | COMPLEXITY | > 15 | 16–30 MEDIUM, 31–60 HIGH, > 60 CRITICAL | HIGH |
| `size/function-length` | LONG_FUNCTION | > 60 LOC | 61–120 LOW, 121–250 MEDIUM, > 250 HIGH | HIGH |
| `size/file-length` | LARGE_FILE | > 400 LOC | 401–800 LOW, 801–1500 MEDIUM, > 1500 HIGH | HIGH |
| `size/parameter-count` | EXCESSIVE_PARAMETERS | > 4 | 5–6 LOW, 7–9 MEDIUM, ≥ 10 HIGH | HIGH |
| `structure/nesting-depth` | DEEP_NESTING | > 4 | 5 LOW, 6–7 MEDIUM, ≥ 8 HIGH | HIGH |
| `duplication/clone` | DUPLICATION | ≥ 50 tokens & ≥ 6 lines | by clone size & instance count | HIGH |
| `dead-code/unreachable` | DEAD_CODE | statements after return/throw/break | LOW | HIGH |
| `dead-code/unused-export` | DEAD_CODE | export never imported in project | MEDIUM | MEDIUM (dynamic imports, public packages) |
| `dead-code/unused-file` | DEAD_CODE | module not reachable from any entrypoint | MEDIUM | LOW–MEDIUM |
| `naming/too-short` | NAMING | identifiers < 2 chars outside loops/lambdas/conventional (`i`, `x`, `_`) | INFO | LOW |
| `naming/non-descriptive` | NAMING | `data`, `temp`, `obj`, `foo`, `stuff`… as declaration names | INFO | LOW |
| `maintainability/empty-catch` | MAINTAINABILITY | catch block with no statements/comment | MEDIUM | HIGH |
| `maintainability/todo-density` | MAINTAINABILITY | > N TODO/FIXME/HACK per KLOC per file | LOW | MEDIUM |
| `smell/god-file` | CODE_SMELL | file LOC > 1000 AND functions > 40 | HIGH | MEDIUM |
| `smell/nested-ternary` | CODE_SMELL | ternary nested ≥ 2 | LOW | HIGH |
| `react/component-size` | LONG_FUNCTION | component > 250 LOC | MEDIUM | HIGH |
| `react/too-many-props` | EXCESSIVE_PARAMETERS | destructured props > 10 | LOW | MEDIUM |
| `dependency/vulnerability` | DEPENDENCY_RISK | OSV advisory matches resolved version | from advisory CVSS | HIGH |
| `dependency/deprecated` | DEPRECATED_PACKAGE | registry deprecation flag | MEDIUM | HIGH |
| `dependency/outdated-major` | DEPENDENCY_RISK | ≥ 2 majors behind | LOW / MEDIUM | HIGH |
| `dependency/unpinned` | DEPENDENCY_RISK | `*`, `latest`, git URL w/o ref, no lockfile | LOW | HIGH |

All thresholds are configurable per project; defaults are tuned with the benchmark corpus in Phase 06.

## 7. Specialized analyses

### 7.1 Duplicate code detection
- Token stream per file from the CST, **normalized**: identifiers → `ID`, literals → `LIT` (Type-2 clones), comments and whitespace removed.
- Rolling hash (Rabin–Karp) over windows of `minTokens` (default 50); index `hash → [(file, tokenOffset)]`.
- Matching windows are extended greedily to maximal clone pairs, then grouped into **clone classes** (≥ 2 instances).
- Filter: minimum lines (6), ignore import blocks, ignore generated/test fixtures if configured.
- One issue per clone class, located at the first instance, `relatedLocations` listing the others. Fingerprint = hash of sorted instance token-hashes (location-independent).
- Memory: store only `(hash, fileIdx, offset)` triples; for 1M LOC ≈ tens of MB. Index is per run and discarded.
- Type-3 (near-miss) clones are out of scope initially.

### 7.2 Dead code detection
- **Unreachable code**: intra-function control-flow check on the CST (statements after unconditional `return`/`throw`/`break`/`continue` in the same block). High confidence.
- **Unused exports / files** (JS/TS first):
  - Build a module graph from `import`/`export`/`require()`/dynamic `import('literal')` facts.
  - Resolve specifiers with a pure resolver: relative paths, extension/index resolution, `tsconfig.json` `baseUrl`/`paths`, `package.json` `exports`/`main` for the project's own packages (workspaces).
  - **Entrypoints**: `package.json` `main`/`module`/`exports`/`bin`, framework conventions (Next.js `app/**/page|layout|route.*`, `pages/**`, `middleware.*`; Vite/webpack `index.html` script refs; test files `*.test.*`/`*.spec.*`; config files `*.config.*`), plus user-declared entrypoints in config.
  - Non-literal dynamic imports or `require(variable)` in a file → downgrade confidence for the whole project and mark in diagnostics.
  - Libraries (package with `exports`/`main` and not `private: true`) → exported API is treated as used.
- Confidence is explicit; LOW-confidence dead-code issues are not scored by default.

### 7.3 Dependency analysis
Split into two stages for security:

| Stage | Where | What |
|---|---|---|
| **Extraction** | Sandbox (no network) | Parse manifests & lockfiles: `package.json` + `package-lock.json`/`pnpm-lock.yaml`/`yarn.lock`; `requirements*.txt`/`pyproject.toml`/`poetry.lock`/`Pipfile.lock`; `pom.xml`/`build.gradle(.kts)` (declarative parsing only — **never executes Gradle**); `composer.json`/`composer.lock`; `go.mod`/`go.sum`. Output: `{ ecosystem, manifestPath, name, versionSpec, resolvedVersion, isDirect, isDev }[]` + `dependency/unpinned` findings. |
| **Enrichment** | Orchestrator (trusted, egress allowlist) | Batch query **OSV.dev** (`/v1/querybatch`) for vulnerabilities; registry metadata (npm, PyPI, Maven Central, Packagist, Go proxy) for `deprecated` + latest version. Cached in-process + DB-level cache table per `(ecosystem, name, version)` with 24h TTL. Produces `dependency/*` issues. |

Network failures during enrichment degrade gracefully: dependency issues are marked as partial in diagnostics, the run still completes.

## 8. Remediation effort estimation

Each rule declares an `EffortModel`:

```ts
type EffortModel =
  | { kind: 'constant'; minutes: number }                          // e.g. empty catch: 10 min
  | { kind: 'linear'; base: number; perUnit: number; unit: 'excess' | 'lines' | 'instances'; cap?: number };
```

Examples (initial, tuned in Phase 06):

| Rule | Effort |
|---|---|
| `complexity/cyclomatic` | 10 min + 3 min per point above threshold (cap 240) |
| `complexity/cognitive` | 10 min + 2 min per point above threshold (cap 240) |
| `size/function-length` | 15 min + 1 min per 10 LOC above threshold |
| `size/file-length` | 30 min + 5 min per 100 LOC above threshold |
| `size/parameter-count` | 10 min + 5 min per extra parameter |
| `structure/nesting-depth` | 10 min + 10 min per level above threshold |
| `duplication/clone` | 15 min + 2 min per duplicated line × (instances − 1), cap 480 |
| `dead-code/*` | 5–15 min constant |
| `naming/*` | 2 min |
| `dependency/vulnerability` | 30 min (patch) / 120 min (major upgrade required) |
| `dependency/deprecated` | 60 min |

Effort is an estimate, labeled as such in the UI, and the model version is recorded (`scoringVersion`).

## 9. Normalized result format

```ts
// packages/analysis-core/src/result-schema.ts  (Zod; this is the sandbox → orchestrator contract)
ScanResult = {
  schemaVersion: 1,
  engine: { version: string, adapters: { id: string, version: string }[] },
  input: { commitSha?: string, configHash: string, incremental: boolean },
  stats: { filesDiscovered, filesAnalyzed, filesSkipped, linesOfCode, durationMs,
           languages: Record<LanguageId, { files: number, loc: number }> },
  files: FileMetricRecord[],            // one per analyzed file
  issues: NormalizedIssue[],
  dependencies: DependencyRecord[],
  diagnostics: Diagnostic[],
}

NormalizedIssue = {
  fingerprint: string,                  // sha256 hex
  ruleId: string, ruleVersion: number,
  category: IssueCategory, severity: Severity, confidence: Confidence,
  language: LanguageId,
  location: { path: string, startLine: number, endLine: number, startColumn?: number },
  symbol?: string,
  metric?: { value: number, threshold: number },
  relatedLocations?: { path: string, startLine: number, endLine: number }[],
  effortMinutes: number,
  title: string,                        // rendered from rule docs template + values
  description: string,
  suggestion: string,
  snippet?: string,                     // ≤ 10 lines / 1,000 chars; dropped at ingest unless org allows
}
```

Strings are length-bounded, paths are POSIX-relative and normalized (no `..`, no leading `/`), and `issues.length` is capped (e.g. 100k; beyond → truncate lowest-severity, diagnostic recorded).

## 10. Technical debt scoring

Implemented in `packages/scoring`, pure and versioned (`scoringVersion = "1"`). Runs in the orchestrator at ingest.

**Inputs:** included issues (status not `WONT_FIX`/`FALSE_POSITIVE`; confidence ≥ configured minimum), total code LOC.

1. **Remediation cost** `R = Σ effortMinutes` (minutes).
2. **Development cost estimate** `D = LOC × costPerLine` with `costPerLine = 30 minutes` (SQALE convention; configurable per org later).
3. **Technical Debt Ratio** `TDR = R / D`.
4. **Rating** (A–E):

| Rating | TDR |
|---|---|
| A | ≤ 5% |
| B | ≤ 10% |
| C | ≤ 20% |
| D | ≤ 50% |
| E | > 50% |

5. **Health score** (0–100), for a friendlier trend line: `health = round(100 × (1 − min(TDR, 0.5) / 0.5)^0.7)` — monotonic in TDR, 100 at zero debt, 0 at TDR ≥ 50%; the exponent keeps early debt visible. Exact curve is calibrated in Phase 06 against the benchmark corpus and then frozen as version 1.
6. **Severity floor:** any open `CRITICAL` issue caps rating at C (prevents a huge clean codebase from hiding a critical vulnerability).
7. **Breakdowns:** the same computation per category, per top-level directory, and per file → hotspots.

Explainability: the UI's score panel lists contributions (category → rule → issues) summing exactly to `R`. Changing the model bumps `scoringVersion`; trend charts mark version boundaries and the platform can recompute historical summaries from persisted issues where needed.

## 11. Incremental analysis

- **Per-file cache key:** `sha256(fileContent) + adapterVersion + ruleSetHash + configHash`. Cached value: `FileAnalysis` minus raw CST (model, facts, findings, diagnostics), gzipped JSON in object storage under the org/project prefix.
- The orchestrator mounts a **read-only cache bundle** for the project into the sandbox (only entries for files that are unchanged by content hash); the sandbox skips parsing those files.
- Cross-file analyses (duplication, dead code) always re-run over all facts — they're fast compared to parsing, and correctness matters more.
- New cache entries are written by the sandbox to the output volume; the orchestrator uploads them after validation (size-bounded, schema-validated — cache content is treated as untrusted on read too).
- Changing engine version or config invalidates naturally through the key.

## 12. Resource limits (defaults, plan-dependent)

| Limit | Free | Paid |
|---|---|---|
| Repository/archive size | 200 MB | 1 GB |
| Files analyzed | 20k | 200k |
| Max single file | 1 MB | 2 MB |
| Per-file parse timeout | 5 s | 5 s |
| Sandbox wall clock | 10 min | 30 min |
| Sandbox memory | 2 GB | 4–8 GB |
| Sandbox CPU | 1 vCPU | 2–4 vCPU |
| Output size | 50 MB | 200 MB |

Parallelism inside the sandbox: a worker-thread pool sized to the CPU quota for parse + per-file rules.

## 13. Testing the engine

- **Golden fixtures per rule**: `packages/analyzer-*/test/fixtures/<rule>/{positive,negative}/*` with expected `NormalizedIssue[]` snapshots (stable ordering, fingerprints included).
- **Metric conformance**: cyclomatic/cognitive values checked against hand-computed tables (and cross-checked with reference tools for JS where available).
- **Pathological inputs**: 5 MB single-line minified file, 10k-deep nesting, invalid UTF-8, NUL bytes, symlink loops, `../` archive entries, zip bombs, 100k empty files.
- **Determinism test**: run twice → byte-identical output.
- **Benchmark corpus**: pinned commits of real OSS repos (small/medium/large per language) for performance and false-positive review; results diffed on every engine release.
- **Fuzzing (P1)**: random-mutation fuzzing of source inputs to the adapter's `analyzeFile` — must never throw.
