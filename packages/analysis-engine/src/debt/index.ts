/** Technical debt detection: rules over the syntax-tree facts of parsed files. */
export * from './types';
export { AGGRAVATION_STEP, calculateSeverity, exceedance, functionPressure } from './severity';
export { calculateConfidence, confidenceBand, CONFIDENCE_BANDS, METHOD_FACTOR, PARSER_FACTOR, TRUNCATED_FACTOR, type ConfidenceBand } from './confidence';
export { EFFORT_RANGE, estimateEffort, OVERLAP_FACTOR, totalEffort, type EffortItem } from './effort';
export { issueFingerprint } from './fingerprint';
export { DEBT_ENGINE_VERSION, DEBT_RULES, getDebtRule, resolveRuleSettings, type ResolvedRule } from './registry';
export { createDebtDetector, MAX_ISSUES_PER_RULE, SUPPRESSIONS, type DebtDetector } from './detector';
export * from './score';
