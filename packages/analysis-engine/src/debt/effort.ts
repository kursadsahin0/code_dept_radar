import type { DebtSeverity } from './types';

/*
 * Remediation effort estimate. See docs/DEBT_SCORE_METHODOLOGY.md §Effort.
 * These are planning ranges, not measurements: the result is always presented as an estimate.
 */

/** Effort range of one issue by severity, in minutes. */
export const EFFORT_RANGE: Record<DebtSeverity, readonly [min: number, max: number]> = {
  INFO: [5, 5],
  LOW: [5, 15],
  MEDIUM: [15, 60],
  HIGH: [60, 240],
  CRITICAL: [240, 480],
};

/** Share of a further issue's estimate that is added when it lies in code already being reworked. */
export const OVERLAP_FACTOR = 0.25;

/**
 *   position = (rule.effortWeight + strength) ÷ 2
 *   effort   = range.min + position × (range.max − range.min), rounded to 5 minutes
 */
export function estimateEffort(input: { severity: DebtSeverity; effortWeight: number; strength: number }): number {
  const [min, max] = EFFORT_RANGE[input.severity];
  const position = (Math.max(0, Math.min(1, input.effortWeight)) + Math.max(0, Math.min(1, input.strength))) / 2;
  return Math.round((min + position * (max - min)) / 5) * 5;
}

export type EffortItem = { filePath: string; scopeLine: number | null; effortMinutes: number };

/**
 * Total estimate without counting the same rework twice: issues inside one function are fixed in
 * one sitting, so the largest counts in full and each further one at OVERLAP_FACTOR.
 */
export function totalEffort(items: readonly EffortItem[]): number {
  const scopes = new Map<string, number[]>();
  let total = 0;
  for (const item of items) {
    if (item.scopeLine === null) {
      total += item.effortMinutes;
      continue;
    }
    const key = `${item.filePath}\n${item.scopeLine}`;
    const list = scopes.get(key);
    if (list) list.push(item.effortMinutes);
    else scopes.set(key, [item.effortMinutes]);
  }
  for (const efforts of scopes.values()) {
    efforts.sort((a, b) => b - a);
    total += efforts.reduce((sum, effort, index) => sum + (index === 0 ? effort : effort * OVERLAP_FACTOR), 0);
  }
  return Math.round(total);
}
