import { complexCondition } from './rules/complex-condition';
import { deepNesting } from './rules/deep-nesting';
import { duplicateCode } from './rules/duplicate-code';
import { excessiveParameters } from './rules/excessive-parameters';
import { godClass } from './rules/god-class';
import { highComplexity } from './rules/high-complexity';
import { highFanOut } from './rules/high-fan-out';
import { largeClass } from './rules/large-class';
import { largeFile } from './rules/large-file';
import { longFunction } from './rules/long-function';
import { magicNumbers } from './rules/magic-numbers';
import { SECURITY_RULES } from './rules/security';
import { todoMarkers } from './rules/todo-markers';
import { unreachableCode } from './rules/unreachable-code';
import { unusedImports } from './rules/unused-imports';
import { unusedVariables } from './rules/unused-variables';
import type { DebtRule, DebtSeverity, RuleSettings } from './types';

/**
 * Rule Registry. Adding a rule means writing its module and adding it here; nothing else in the
 * engine names individual rules except the suppression table in `detector.ts`.
 */
export const DEBT_RULES: readonly DebtRule[] = [
  highComplexity,
  deepNesting,
  excessiveParameters,
  complexCondition,
  longFunction,
  largeFile,
  largeClass,
  highFanOut,
  duplicateCode,
  godClass,
  magicNumbers,
  unreachableCode,
  unusedImports,
  unusedVariables,
  todoMarkers,
  ...SECURITY_RULES,
];

/** Raised when shared logic changes (severity, confidence, effort, suppression, fingerprints). */
export const DEBT_ENGINE_VERSION = 1;

export function getDebtRule(ruleId: string): DebtRule | undefined {
  return DEBT_RULES.find((rule) => rule.id === ruleId);
}

export type ResolvedRule = { enabled: boolean; thresholds: Record<string, number>; severityOverride: DebtSeverity | null };

/** A rule's effective settings: project values where valid, defaults otherwise. Unknown keys are ignored. */
export function resolveRuleSettings(rule: DebtRule, settings: RuleSettings | undefined): ResolvedRule {
  const thresholds: Record<string, number> = {};
  for (const [key, spec] of Object.entries(rule.thresholds)) {
    const value = settings?.thresholds?.[key];
    thresholds[key] = typeof value === 'number' && Number.isFinite(value) ? Math.min(spec.max, Math.max(spec.min, value)) : spec.default;
  }
  return { enabled: settings?.enabled ?? true, thresholds, severityOverride: settings?.severityOverride ?? null };
}
