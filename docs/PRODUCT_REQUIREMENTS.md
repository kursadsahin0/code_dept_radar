# Code Debt Radar — Product Requirements

> Status: **Draft for approval (Phase 01)** · Last updated: 2026-12-07
> Related: [SYSTEM_ARCHITECTURE](./SYSTEM_ARCHITECTURE.md) · [ANALYSIS_ENGINE_DESIGN](./ANALYSIS_ENGINE_DESIGN.md) · [DEVELOPMENT_ROADMAP](./DEVELOPMENT_ROADMAP.md)

## 1. Problem

Technical debt is real, expensive, and mostly invisible. Teams know their codebase "feels slow to change" but cannot answer:

- *Where* is the debt concentrated?
- *How much* would it cost to fix, in time?
- Is it getting better or worse release over release?
- Which problems should we fix *first*?

Existing tools are either linters (noisy, per-line, no aggregate view, no history), or heavyweight enterprise platforms (expensive, complex to self-host, poor UX for small teams and freelancers).

## 2. Product vision

Code Debt Radar connects to a repository, statically analyzes it **without ever executing its code**, turns findings into a normalized, prioritized list of technical debt items with remediation estimates, and tracks how debt evolves over time — presented in a clear, fast, modern dashboard.

**Positioning:** "Know exactly where your technical debt lives, what it costs, and whether you're winning."

## 3. Target users and personas

| Persona | Context | Primary jobs-to-be-done |
|---|---|---|
| **Solo developer** | Side projects, open source, personal repos | See problem hotspots quickly; learn what to refactor |
| **Freelancer** | Inherits client codebases; quotes refactoring work | Produce a credible audit report for a client; estimate effort |
| **Team developer** | Works in a shared product codebase | Know which files are risky before touching them; track own impact |
| **Engineering manager / tech lead** | Owns quality of one or more services | Trends, prioritization, justify refactoring time to stakeholders |
| **Agency** | Many clients, many repos | Multi-organization management, branded/client-ready reports |

## 4. Product principles

1. **Honest results.** Every finding must be traceable to a rule, a file, and a line. No invented numbers. Heuristic rules are labeled with a confidence level.
2. **Explainable scores.** Any score can be decomposed down to the issues that produced it.
3. **Never execute customer code.** Analysis is static: parse and inspect only. No `npm install`, no builds, no test runs.
4. **Tenant isolation by default.** One organization can never see another's data, under any failure mode we can design against.
5. **Signal over noise.** Sensible default thresholds, easy exclusions, ability to mark false positives / won't-fix.
6. **Progressive language support.** We ship languages when they are genuinely good, and state support levels openly.

## 5. Scope by module

Priority: **P0** = required for first paid launch (MVP), **P1** = shortly after launch, **P2** = later.

### 5.1 Marketing website — P0
- Landing page, features, pricing, language-support matrix (generated from the real adapter registry — never hand-maintained claims), docs/FAQ, legal pages (privacy, terms, DPA later), changelog.
- SEO-friendly, statically rendered, fast (LCP < 2.0s on 4G).

### 5.2 Authentication — P0
- Sign in with GitHub (OAuth) and email magic link. Google OAuth P1.
- Session management, sign-out from all devices (P1), account deletion (P0, GDPR).
- 2FA is delegated to the identity provider in MVP; native TOTP is P2.

### 5.3 User profile — P0
- Name, avatar, email, timezone, notification preferences, connected accounts, delete account.

### 5.4 Organizations and teams
- **Every user has a personal organization** created at sign-up (P0). All projects belong to an organization — there is no separate "personal project" model.
- Team organizations: create, invite by email, roles `OWNER`, `ADMIN`, `MEMBER`, `VIEWER` (P0).
- Teams *within* an organization with per-project access restrictions (P2; schema anticipates it).
- Agency use case: a user belongs to many organizations and switches between them (P0).

### 5.5 Project management — P0
- A **project** = one analyzable codebase (usually one repository, optionally a subdirectory for monorepos — P1).
- Create, rename, archive, delete; select tracked branch; configure analysis settings (exclusions, thresholds, enabled rules).

### 5.6 Repository integration
- **GitHub App** (P0): org-level installation, choose repositories, read-only contents permission, webhooks for push events.
- **Archive upload** (`.zip` / `.tar.gz`) (P0): for freelancers auditing client code without repo access, and for non-GitHub users.
- GitLab (P1), Bitbucket (P2), Azure DevOps (P2).

### 5.7 Source code scanner — P0
- Fetch the code at a specific commit, discover files, apply exclusions, detect languages, dispatch to language adapters, run cross-file analysis, normalize and persist results.
- Triggers: manual, on push to tracked branch (P0), scheduled (P1), pull request analysis with diff-only results (P2).

### 5.8 Technical debt detection — P0
Unified issue model across all analyzers; see §6.

### 5.9 Code complexity analysis — P0
- Cyclomatic complexity and cognitive complexity per function; file-level aggregates; nesting depth; function length; parameter count.

### 5.10 Duplicate code detection — P0 (JS/TS), then per language
- Token-based clone detection (Type-1 and Type-2 clones: exact and renamed-identifier), cross-file, with configurable minimum size.

### 5.11 Dead code detection — P1
- Unused exports, unused files (unreferenced modules), unreachable statements. Language-specific and confidence-labeled (dynamic imports, reflection and framework conventions create false positives).

### 5.12 Code smell detection — P0 (core set)
- Long functions, large files, excessive parameters, deep nesting, god files, poor naming (heuristic, low confidence), magic numbers (P1), empty catch blocks, commented-out code blocks (P1).

### 5.13 Dependency analysis — P0 (npm), then per ecosystem
- Parse manifests/lockfiles; detect known vulnerabilities (OSV database), deprecated packages, severely outdated majors, unpinned versions.
- **Read-only**: no package installation ever.

### 5.14 Technical debt scoring — P0
- Total remediation effort (hours), Technical Debt Ratio, A–E rating, 0–100 health score, per-category and per-directory breakdown. Versioned scoring model. See [ANALYSIS_ENGINE_DESIGN §10](./ANALYSIS_ENGINE_DESIGN.md#10-technical-debt-scoring).

### 5.15 Analysis history — P0
- Every run is retained (subject to plan retention). Issue lifecycle: first seen, last seen, resolved, reopened. "New since last run" and "fixed since last run" views.

### 5.16 Analytics dashboard — P0
- Org overview (all projects, ratings, trends), project overview (score, trend chart, category breakdown, hotspots), issue explorer (filter/sort/search, group by file/rule/category), file view (metrics + issues for a file).

### 5.17 Reports and exports — P1 (CSV/JSON P0)
- CSV and JSON export of issues (P0). PDF executive report (P1). Agency white-label branding (P2). Scheduled report email (P2).

### 5.18 Notifications — P1 (in-app P0)
- In-app notifications for: analysis completed/failed, rating changed, new critical issues, invitation received. Email (P1), Slack (P2).

### 5.19 Subscription management — P0
- Plans with enforced entitlements, Stripe Checkout + Customer Portal, trial, usage display, graceful downgrade behavior.

### 5.20 Admin and settings — P0 (basic)
- Organization settings (members, billing, integrations, danger zone).
- **Platform admin** (staff-only, separate from org admins): user/org lookup, impersonation-free support view, job queue health, analysis failure inspection, plan overrides, audit log viewer.

## 6. Technical debt classification

### 6.1 Categories (normalized enum)

| Category key | Description | Example rules |
|---|---|---|
| `COMPLEXITY` | High cyclomatic / cognitive complexity | `complexity/cyclomatic`, `complexity/cognitive` |
| `DUPLICATION` | Duplicated code blocks | `duplication/clone` |
| `DEAD_CODE` | Unused/unreachable code | `dead-code/unused-export`, `dead-code/unreachable` |
| `LONG_FUNCTION` | Functions exceeding length threshold | `size/function-length` |
| `LARGE_FILE` | Files exceeding size threshold | `size/file-length` |
| `EXCESSIVE_PARAMETERS` | Too many parameters | `size/parameter-count` |
| `DEEP_NESTING` | Nesting depth over threshold | `structure/nesting-depth` |
| `NAMING` | Poor naming (heuristic) | `naming/too-short`, `naming/non-descriptive` |
| `MAINTAINABILITY` | General maintainability problems | `maintainability/empty-catch`, `maintainability/todo-density` |
| `DEPENDENCY_RISK` | Vulnerable / unpinned / outdated dependencies | `dependency/vulnerability`, `dependency/outdated-major` |
| `DEPRECATED_PACKAGE` | Package marked deprecated by registry | `dependency/deprecated` |
| `CODE_SMELL` | Other recognized smells | `smell/god-file`, `smell/magic-number` |

### 6.2 Severity
`INFO`, `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`. Severity is determined by the rule, may scale with magnitude (e.g. cyclomatic 12 → MEDIUM, 30 → HIGH), and is overridable per project.

### 6.3 Confidence
`HIGH`, `MEDIUM`, `LOW`. Displayed in UI; low-confidence rules are excluded from the score by default (configurable).

### 6.4 Required issue fields
Every issue has: unique ID, project ID, file path, line number (start/end), category, severity, title, description, detection rule (rule ID + rule version), suggested improvement, estimated remediation effort (minutes), first detected date, last detected date, resolution status. Plus: organization ID (tenant key), fingerprint (stable identity across runs), confidence, language, optional symbol name, optional metric value/threshold.

### 6.5 Resolution status
`OPEN` · `RESOLVED` (no longer detected) · `REOPENED` (detected again after resolution) · `ACKNOWLEDGED` (accepted, still counted) · `WONT_FIX` (excluded from score) · `FALSE_POSITIVE` (excluded from score; feeds rule-quality metrics).

`RESOLVED`/`REOPENED` are system-set by the analysis engine. `ACKNOWLEDGED`/`WONT_FIX`/`FALSE_POSITIVE` are user-set and persist across runs via the fingerprint.

## 7. Language support policy

Support levels are published in-product:

| Level | Meaning |
|---|---|
| **Full** | Complexity, size, nesting, params, naming, duplication, dead code, dependencies |
| **Standard** | Complexity, size, nesting, params, naming, duplication, dependencies |
| **Basic** | File-level metrics and size rules only |
| **Planned** | Not analyzed; files counted as "unsupported" |

Target at launch: **TypeScript, JavaScript, React (JSX/TSX) — Standard**, dead code following at P1 → Full. Then Python, Vue, Go, Java, PHP in that order (see roadmap). Unsupported files are reported transparently, never silently ignored.

## 8. Plans (initial proposal — pricing TBD)

| Entitlement | Free | Pro | Team | Agency |
|---|---|---|---|---|
| Organizations | Personal only | Personal | 1 team org | Multiple client orgs |
| Members | 1 | 1 | up to 25 | up to 50 |
| Private projects | 2 | 15 | 50 | 200 |
| Max LOC per project | 50k | 500k | 2M | 2M |
| Analyses / month | 20 | 300 | 2,000 | 5,000 |
| History retention | 30 days | 1 year | 2 years | 2 years |
| Exports | CSV | CSV/JSON/PDF | CSV/JSON/PDF | + white-label PDF |

Entitlements are data, not code branches (see [DATABASE_SCHEMA](./DATABASE_SCHEMA.md)).

## 9. Non-functional requirements

| Area | Requirement |
|---|---|
| Performance | Dashboard pages TTFB < 500ms p95; issue explorer paginated, < 300ms p95 queries for 100k issues/project |
| Analysis throughput | 100k LOC TypeScript repo analyzed in < 3 min (cold), < 60s incremental |
| Availability | 99.5% for web app at launch; analysis is asynchronous and retryable |
| Security | See [SECURITY_PLAN](./SECURITY_PLAN.md); tenant isolation tested in CI |
| Privacy | Source code not retained after analysis beyond short snippets (configurable); data deletion on request within 30 days |
| Accessibility | WCAG 2.2 AA for all app surfaces |
| Browser support | Last 2 versions of evergreen browsers |
| Internationalization | English at launch; copy kept in a structure that allows i18n later (no premature i18n framework) |

## 10. Success metrics

- Activation: % of sign-ups who complete a first successful analysis within 24h (target ≥ 50%).
- Time to first result: median < 5 minutes from sign-up.
- Retention: % of active projects with ≥ 1 analysis in the last 14 days.
- Trust: false-positive rate per rule (from user feedback) < 5% for HIGH-confidence rules.
- Conversion: free → paid ≥ 3%.

## 11. Out of scope (explicitly)

- Executing tests, builds, or coverage collection.
- Auto-fixing code / opening refactoring PRs (possible future P3).
- Runtime/production monitoring.
- Self-hosted / on-prem distribution (architecture should not preclude it).
- AI-generated refactoring suggestions (possible future; suggestions at launch are rule-authored text).
