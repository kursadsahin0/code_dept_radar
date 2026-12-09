import { DEBT_SEVERITIES, type DebtSeverity, type FunctionLimits } from './types';
import type { FunctionFacts } from '../parsers/types';

/*
 * Severity Calculator. See docs/SEVERITY_METHODOLOGY.md.
 *
 *   severity = min(rule.maxSeverity, base + (aggravating ≥ 2 ? 1 : 0))      unless overridden per project
 *
 * `base` comes from the rule's own measurement, `aggravating` counts other measured problems of
 * the same code. Confidence plays no part: how sure a finding is and how bad it is are separate.
 */

const rank = (severity: DebtSeverity) => DEBT_SEVERITIES.indexOf(severity);

export function maxSeverityOf(a: DebtSeverity, b: DebtSeverity): DebtSeverity {
  return rank(a) >= rank(b) ? a : b;
}

/** Other problems of the same code needed to raise a finding by one level. */
export const AGGRAVATION_STEP = 2;

export function calculateSeverity(input: { base: DebtSeverity; aggravating: number; max: DebtSeverity; override?: DebtSeverity | null | undefined }): DebtSeverity {
  if (input.override) return input.override;
  const raised = rank(input.base) + (input.aggravating >= AGGRAVATION_STEP ? 1 : 0);
  return DEBT_SEVERITIES[Math.min(raised, rank(input.max))] ?? input.base;
}

/** How many of a function's four measured dimensions are over their limits, not counting `except`. */
export function functionPressure(fn: FunctionFacts, limits: FunctionLimits, except: keyof FunctionLimits): number {
  const over: Record<keyof FunctionLimits, boolean> = {
    complexity: fn.complexity > limits.complexity,
    length: fn.length > limits.length,
    nesting: fn.nestingDepth > limits.nesting,
    parameters: fn.parameters > limits.parameters,
  };
  return (Object.keys(over) as (keyof FunctionLimits)[]).filter((key) => key !== except && over[key]).length;
}

/**
 * 0 at the limit, 1 at one and a half times the limit or more. Used as evidence strength: a value
 * far past a limit is a problem under any reasonable choice of limit, one just past it is not.
 */
export function exceedance(value: number, limit: number): number {
  if (limit <= 0) return 1;
  return Math.max(0, Math.min(1, (value / limit - 1) / 0.5));
}
