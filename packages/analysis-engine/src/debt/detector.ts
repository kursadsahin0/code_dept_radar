import type { LanguageId } from '../vocabulary';
import { calculateConfidence } from './confidence';
import { estimateEffort } from './effort';
import { issueFingerprint } from './fingerprint';
import { DEBT_RULES, resolveRuleSettings, type ResolvedRule } from './registry';
import { calculateSeverity } from './severity';
import { DEBT_SEVERITIES, type DebtFile, type DebtReport, type DebtRule, type DetectedIssue, type FunctionLimits, type RawFinding, type RuleContext, type RuleRun, type RuleSettingsMap } from './types';

/*
 * Debt Detection Engine: runs every enabled rule over the parsed files of one analysis.
 *
 *   addFile(file)  → Rule Executor: file rules run now, repository rules collect what they need
 *   finish()       → repository rules report, findings covered by another rule are suppressed,
 *                    severity / confidence / effort / fingerprint are derived, caps are applied
 *
 * A rule that throws is switched off for the rest of the analysis and reported as FAILED with no
 * issues; the other rules are unaffected. Given the same files, settings and rule versions the
 * report is identical, whatever order the files arrive in.
 */

/** Issues kept per rule in one analysis (most severe first). The rest is counted as dropped. */
export const MAX_ISSUES_PER_RULE = 2_000;
/** A class that spans at least this share of its file makes a "large file" issue redundant. */
const COVERS_FILE_SHARE = 0.8;

type SuppressionMatch = 'same-range' | 'same-function' | 'covers-file';

/**
 * Duplicate Issue Detector, across rules: when `by` reports a piece of code, the issue of
 * `suppresses` for the same code says nothing new and is dropped.
 */
export const SUPPRESSIONS: readonly { by: string; suppresses: string; when: SuppressionMatch }[] = [
  { by: 'smell/god-class', suppresses: 'maintainability/large-class', when: 'same-range' },
  { by: 'smell/god-class', suppresses: 'maintainability/large-file', when: 'covers-file' },
  { by: 'maintainability/large-class', suppresses: 'maintainability/large-file', when: 'covers-file' },
  { by: 'complexity/high-cyclomatic', suppresses: 'complexity/complex-condition', when: 'same-function' },
];

type FileInfo = { language: LanguageId; totalLines: number; truncated: boolean };
type RuleState = { rule: DebtRule; settings: ResolvedRule; context: RuleContext; error: string | null; findings: RawFinding[]; collector: { add(file: DebtFile): void; finish(): RawFinding[] } | null };

const describeRuleError = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown error').slice(0, 300);
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const severityRank = (issue: { severity: DetectedIssue['severity'] }) => DEBT_SEVERITIES.indexOf(issue.severity);

export function createDebtDetector(options: { settings?: RuleSettingsMap | undefined; rules?: readonly DebtRule[] } = {}) {
  const rules = options.rules ?? DEBT_RULES;
  const resolved = new Map(rules.map((rule) => [rule.id, resolveRuleSettings(rule, options.settings?.[rule.id])]));
  const limit = (ruleId: string, fallback: number) => resolved.get(ruleId)?.thresholds.threshold ?? fallback;
  const limits: FunctionLimits = {
    complexity: limit('complexity/high-cyclomatic', 15),
    length: limit('maintainability/long-function', 50),
    nesting: limit('complexity/deep-nesting', 4),
    parameters: limit('complexity/excessive-parameters', 5),
  };

  const states: RuleState[] = rules.map((rule) => {
    const settings = resolved.get(rule.id) as ResolvedRule;
    return { rule, settings, context: { thresholds: settings.thresholds, limits }, error: null, findings: [], collector: null };
  });
  const files = new Map<string, FileInfo>();

  const fail = (state: RuleState, error: unknown) => {
    state.error = describeRuleError(error);
    state.findings = [];
    state.collector = null;
  };

  for (const state of states) {
    if (!state.settings.enabled || state.rule.scope !== 'repository') continue;
    try {
      state.collector = state.rule.start(state.context);
    } catch (error) {
      fail(state, error);
    }
  }

  return {
    /** Runs the file rules on one parsed file. Never throws. */
    addFile(file: DebtFile): void {
      files.set(file.path, { language: file.language, totalLines: file.totalLines, truncated: file.facts.truncated });
      for (const state of states) {
        if (!state.settings.enabled || state.error || !state.rule.languages.includes(file.language)) continue;
        try {
          if (state.rule.scope === 'file') state.findings.push(...state.rule.detect(file, state.context));
          else state.collector?.add(file);
        } catch (error) {
          fail(state, error);
        }
      }
    },

    finish(): DebtReport {
      for (const state of states) {
        if (!state.collector) continue;
        try {
          state.findings.push(...state.collector.finish());
        } catch (error) {
          fail(state, error);
        }
      }

      // ── Suppression across rules ──
      const byRule = new Map(states.map((state) => [state.rule.id, state.findings]));
      const suppressed = new Map<string, number>();
      const isCovered = (ruleId: string, finding: RawFinding) =>
        SUPPRESSIONS.some((entry) => {
          if (entry.suppresses !== ruleId) return false;
          return (byRule.get(entry.by) ?? []).some((other) => {
            if (other.filePath !== finding.filePath) return false;
            if (entry.when === 'same-range') return other.startLine === finding.startLine && other.endLine === finding.endLine;
            if (entry.when === 'same-function') return other.scopeLine !== null && other.scopeLine === finding.scopeLine;
            const total = files.get(finding.filePath)?.totalLines ?? 0;
            return total > 0 && (other.endLine - other.startLine + 1) / total >= COVERS_FILE_SHARE;
          });
        });

      const issues: DetectedIssue[] = [];
      const runs: RuleRun[] = [];
      for (const state of states) {
        const { rule, settings } = state;
        const configuration = { thresholds: { ...settings.thresholds }, severityOverride: settings.severityOverride };
        if (!settings.enabled) {
          runs.push({ ruleId: rule.id, ruleVersion: rule.version, status: 'DISABLED', issues: 0, suppressed: 0, dropped: 0, errorMessage: null, ...configuration });
          continue;
        }
        if (state.error) {
          runs.push({ ruleId: rule.id, ruleVersion: rule.version, status: 'FAILED', issues: 0, suppressed: 0, dropped: 0, errorMessage: state.error, ...configuration });
          continue;
        }

        const kept = state.findings.filter((finding) => !isCovered(rule.id, finding));
        suppressed.set(rule.id, state.findings.length - kept.length);
        // Source order within a file decides the ordinal of findings that share an identity.
        kept.sort((a, b) => compareText(a.filePath, b.filePath) || a.startLine - b.startLine || a.endLine - b.endLine || compareText(a.identity, b.identity));
        const ordinals = new Map<string, number>();
        const remediation = rule.remediation.map((step) => `- ${step}`).join('\n');

        const ruleIssues = kept.map((finding): DetectedIssue => {
          const key = `${finding.filePath}\n${finding.identity}`;
          const ordinal = ordinals.get(key) ?? 0;
          ordinals.set(key, ordinal + 1);
          const file = files.get(finding.filePath);
          const severity = calculateSeverity({ base: finding.severity, aggravating: finding.aggravating, max: rule.maxSeverity, override: settings.severityOverride });
          return {
            ruleId: rule.id,
            ruleVersion: rule.version,
            category: rule.category,
            certainty: rule.certainty,
            title: finding.title.slice(0, 300),
            description: finding.description.slice(0, 2_000),
            filePath: finding.filePath,
            language: file?.language ?? 'javascript',
            startLine: finding.startLine,
            endLine: Math.max(finding.startLine, finding.endLine),
            symbol: finding.symbol ? finding.symbol.slice(0, 200) : null,
            scopeLine: finding.scopeLine,
            severity,
            confidence: calculateConfidence({ method: rule.detection, language: file?.language ?? 'javascript', truncated: file?.truncated ?? false, strength: finding.strength }),
            evidence: finding.evidence,
            remediation,
            effortMinutes: estimateEffort({ severity, effortWeight: rule.effortWeight, strength: finding.strength }),
            fingerprint: issueFingerprint({ ruleId: rule.id, filePath: finding.filePath, identity: finding.identity, ordinal }),
          };
        });

        // Over the cap the most severe issues are the ones kept, in a fixed order.
        const ranked = ruleIssues.length > MAX_ISSUES_PER_RULE ? [...ruleIssues].sort((a, b) => severityRank(b) - severityRank(a) || compareText(a.filePath, b.filePath) || a.startLine - b.startLine).slice(0, MAX_ISSUES_PER_RULE) : ruleIssues;
        issues.push(...ranked);
        runs.push({ ruleId: rule.id, ruleVersion: rule.version, status: 'COMPLETED', issues: ranked.length, suppressed: suppressed.get(rule.id) ?? 0, dropped: ruleIssues.length - ranked.length, errorMessage: null, ...configuration });
      }

      issues.sort((a, b) => compareText(a.filePath, b.filePath) || a.startLine - b.startLine || compareText(a.ruleId, b.ruleId) || compareText(a.fingerprint, b.fingerprint));
      return { issues, rules: runs };
    },
  };
}

export type DebtDetector = ReturnType<typeof createDebtDetector>;
