import type { SourceFacts } from '../parsers/types';
import type { LanguageId } from '../vocabulary';

/** Mirrors the `Severity` database enum, least to most severe. */
export const DEBT_SEVERITIES = ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type DebtSeverity = (typeof DEBT_SEVERITIES)[number];

/** Categories the rules of this engine use (a subset of the `IssueCategory` database enum). */
export type DebtCategory = 'COMPLEXITY' | 'DEEP_NESTING' | 'EXCESSIVE_PARAMETERS' | 'LONG_FUNCTION' | 'LARGE_FILE' | 'MAINTAINABILITY' | 'DUPLICATION' | 'CODE_SMELL' | 'DEAD_CODE' | 'SECURITY';

/**
 * How a rule establishes its finding. This is the first factor of an issue's confidence.
 * - AST: a value measured on the syntax tree (complexity, length, nesting, parameters).
 * - AST_NAME: decided by names in the syntax tree, without type information.
 * - TOKEN: comparison of normalized token sequences.
 * - COMMENT: a word found in a comment.
 * - HEURISTIC: a combination of measurements that suggests a design problem.
 */
export type DetectionMethod = 'AST' | 'AST_NAME' | 'TOKEN' | 'COMMENT' | 'HEURISTIC';

/** DEFINITE: the reported fact is certain. POTENTIAL: the fact is measured, the problem is a judgment. */
export type Certainty = 'DEFINITE' | 'POTENTIAL';

export type ThresholdSpec = { default: number; min: number; max: number; unit: string; description: string };

/** A parsed file as rules see it: metrics plus syntax-tree facts. Rules never see source text. */
export type DebtFile = {
  path: string;
  language: LanguageId;
  totalLines: number;
  codeLines: number;
  functionCount: number;
  totalComplexity: number;
  facts: SourceFacts;
};

export type EvidenceValue = string | number | boolean | null | readonly EvidenceValue[] | { readonly [key: string]: EvidenceValue };
export type Evidence = { readonly [key: string]: EvidenceValue };

/** What a rule reports. Severity, confidence, effort and the fingerprint are derived from it centrally. */
export type RawFinding = {
  filePath: string;
  startLine: number;
  endLine: number;
  /** Function or class the finding is about, when there is one. */
  symbol: string | null;
  /** First line of the enclosing function, for findings inside one. Findings sharing it are fixed together. */
  scopeLine: number | null;
  title: string;
  description: string;
  /** Measured values behind the finding. */
  evidence: Evidence;
  /** Severity from this rule's own measurement. */
  severity: DebtSeverity;
  /** Other measured problems of the same code that make this one costlier (see docs/SEVERITY_METHODOLOGY.md). */
  aggravating: number;
  /** 0..1: how far beyond the rule's limit the measurement is, or how much evidence was found. */
  strength: number;
  /** Stable key of the finding within its file. Never a line number. */
  identity: string;
};

/** Limits of the four function-level dimensions, as configured for the analysis. */
export type FunctionLimits = { complexity: number; length: number; nesting: number; parameters: number };

export type RuleContext = { thresholds: Readonly<Record<string, number>>; limits: FunctionLimits };

type RuleBase = {
  /** Stable identifier, `<group>/<name>`. Never reused for different logic. */
  id: string;
  /** Raised whenever the detection logic or its default thresholds change. */
  version: number;
  name: string;
  description: string;
  category: DebtCategory;
  languages: readonly LanguageId[];
  detection: DetectionMethod;
  certainty: Certainty;
  /** Severity of a finding just past the rule's limit. */
  defaultSeverity: DebtSeverity;
  /** A finding of this rule is never rated above this. */
  maxSeverity: DebtSeverity;
  /** 0..1: where in its severity's effort range a typical fix lies. */
  effortWeight: number;
  thresholds: Readonly<Record<string, ThresholdSpec>>;
  remediation: readonly string[];
  /** Anchor in docs/DEBT_RULES.md. */
  documentation: string;
};

/** A rule that judges one file at a time. */
export type FileRule = RuleBase & { scope: 'file'; detect(file: DebtFile, context: RuleContext): RawFinding[] };

/** A rule that needs the whole repository (for example duplicates across files). */
export type RepositoryRule = RuleBase & { scope: 'repository'; start(context: RuleContext): { add(file: DebtFile): void; finish(): RawFinding[] } };

export type DebtRule = FileRule | RepositoryRule;

/** Per-project settings of one rule. Missing values fall back to the rule's defaults. */
export type RuleSettings = { enabled?: boolean; thresholds?: Readonly<Record<string, number>>; severityOverride?: DebtSeverity | null };
export type RuleSettingsMap = Readonly<Record<string, RuleSettings>>;

export type DetectedIssue = {
  ruleId: string;
  ruleVersion: number;
  category: DebtCategory;
  certainty: Certainty;
  title: string;
  description: string;
  filePath: string;
  /** Language of the file the issue is in. */
  language: LanguageId;
  startLine: number;
  endLine: number;
  symbol: string | null;
  scopeLine: number | null;
  severity: DebtSeverity;
  /** 0–100. */
  confidence: number;
  evidence: Evidence;
  remediation: string;
  effortMinutes: number;
  /** Identity across analyses: rule + file + symbol, independent of line numbers and rule version. */
  fingerprint: string;
};

export type RuleRunStatus = 'COMPLETED' | 'FAILED' | 'DISABLED';

export type RuleRun = {
  ruleId: string;
  ruleVersion: number;
  status: RuleRunStatus;
  /** Issues reported after suppression and caps. */
  issues: number;
  /** Findings dropped because another rule already reports the same code. */
  suppressed: number;
  /** Findings dropped by the per-rule cap. */
  dropped: number;
  errorMessage: string | null;
  /** Thresholds the rule ran with (defaults merged with the project's overrides). */
  thresholds: Record<string, number>;
  severityOverride: DebtSeverity | null;
};

export type DebtReport = { issues: DetectedIssue[]; rules: RuleRun[] };
