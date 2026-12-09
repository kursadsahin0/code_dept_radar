/**
 * ILLUSTRATIVE data for marketing product previews.
 * This is not an analysis of any real repository. Every preview that uses it shows an
 * "Illustrative data" label. Names are generic and invented for the example.
 */
import type { DebtRating, IssueStatus, RunStatus, Severity } from '@cdr/shared/domain';

export const PREVIEW_PROJECT = {
  org: 'example-org',
  name: 'payments-service',
  branch: 'main',
  commit: '4e1c9a2',
  score: 74,
  rating: 'B' as DebtRating,
  scoreDelta: 6,
  openIssues: 412,
  issuesDelta: -38,
  effortMinutes: 5_460,
  effortDeltaMinutes: -720,
  linesOfCode: 48_210,
  filesAnalyzed: 386,
  avgComplexity: 6.8,
  complexityDelta: -0.4,
  maintainability: 'B' as DebtRating,
  duplicatedPercent: 3.2,
};

export const PREVIEW_SEVERITY: readonly { severity: Severity; count: number }[] = [
  { severity: 'CRITICAL', count: 3 },
  { severity: 'HIGH', count: 41 },
  { severity: 'MEDIUM', count: 138 },
  { severity: 'LOW', count: 176 },
  { severity: 'INFO', count: 54 },
];

/** Health score over the last 12 analyses (oldest first). */
export const PREVIEW_TREND: readonly { label: string; score: number }[] = [
  { label: 'Jan', score: 58 },
  { label: 'Feb', score: 57 },
  { label: 'Mar', score: 61 },
  { label: 'Apr', score: 60 },
  { label: 'May', score: 63 },
  { label: 'Jun', score: 62 },
  { label: 'Jul', score: 66 },
  { label: 'Aug', score: 65 },
  { label: 'Sep', score: 68 },
  { label: 'Oct', score: 70 },
  { label: 'Nov', score: 68 },
  { label: 'Dec', score: 74 },
];

/** Function count by cyclomatic complexity band. */
export const PREVIEW_COMPLEXITY: readonly { band: string; functions: number; over: boolean }[] = [
  { band: '1–5', functions: 1_240, over: false },
  { band: '6–10', functions: 412, over: false },
  { band: '11–20', functions: 118, over: true },
  { band: '21–40', functions: 36, over: true },
  { band: '40+', functions: 7, over: true },
];

export const PREVIEW_ISSUES: readonly {
  title: string;
  path: string;
  line: number;
  severity: Severity;
  status: IssueStatus;
  effortMinutes: number;
  rule: string;
}[] = [
  { title: 'Cyclomatic complexity 48 (threshold 15)', path: 'src/billing/invoice-builder.ts', line: 112, severity: 'CRITICAL', status: 'OPEN', effortMinutes: 120, rule: 'complexity/high-cyclomatic' },
  { title: 'Duplicated block in 3 files', path: 'src/payments/providers/card.ts', line: 41, severity: 'HIGH', status: 'OPEN', effortMinutes: 75, rule: 'duplication/clone' },
  { title: 'Function has 9 parameters', path: 'src/ledger/post-entry.ts', line: 18, severity: 'MEDIUM', status: 'REOPENED', effortMinutes: 35, rule: 'size/parameter-count' },
  { title: 'Deprecated package: request', path: 'package.json', line: 27, severity: 'MEDIUM', status: 'ACKNOWLEDGED', effortMinutes: 60, rule: 'dependency/deprecated' },
  { title: 'Nesting depth 6 (threshold 4)', path: 'src/webhooks/dispatch.ts', line: 87, severity: 'LOW', status: 'OPEN', effortMinutes: 30, rule: 'structure/nesting-depth' },
];

export const PREVIEW_RUNS: readonly { number: number; status: RunStatus; branch: string; when: string; delta: string }[] = [
  { number: 128, status: 'PARSING', branch: 'main', when: 'now', delta: '' },
  { number: 127, status: 'COMPLETED', branch: 'main', when: '2h ago', delta: '−12 issues' },
  { number: 126, status: 'COMPLETED', branch: 'main', when: 'yesterday', delta: '+3 issues' },
  { number: 125, status: 'FAILED', branch: 'feature/ledger', when: '2d ago', delta: '' },
];

export const PREVIEW_CATEGORIES = [
  { category: 'COMPLEXITY', effortMinutes: 1_980, issues: 118 },
  { category: 'DUPLICATION', effortMinutes: 1_260, issues: 47 },
  { category: 'LONG_FUNCTION', effortMinutes: 840, issues: 96 },
  { category: 'DEPENDENCY_RISK', effortMinutes: 600, issues: 12 },
  { category: 'DEEP_NESTING', effortMinutes: 480, issues: 64 },
  { category: 'NAMING', effortMinutes: 300, issues: 75 },
] as const;
