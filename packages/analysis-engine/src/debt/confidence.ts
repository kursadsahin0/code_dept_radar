import type { LanguageId } from '../vocabulary';
import type { DetectionMethod } from './types';

/*
 * Confidence Calculator. See docs/SEVERITY_METHODOLOGY.md §Confidence.
 *
 *   confidence = round(100 × method × parser × analyzability × (0.8 + 0.2 × strength))
 *
 * Every factor is a fixed table value or a measured ratio; nothing is random or tuned per issue.
 */

/** How reliable each way of establishing a finding is. */
export const METHOD_FACTOR: Record<DetectionMethod, number> = {
  AST: 1,
  AST_NAME: 0.9,
  TOKEN: 0.9,
  COMMENT: 0.85,
  HEURISTIC: 0.7,
};

/** How completely a language's files are parsed. Vue: only `<script>` blocks, found by a tag scan. */
export const PARSER_FACTOR: Partial<Record<LanguageId, number>> = { typescript: 1, javascript: 1, vue: 0.9 };

/** Applied when a file's facts were cut at a cap, so the file was not seen completely. */
export const TRUNCATED_FACTOR = 0.9;

export const CONFIDENCE_BANDS = { HIGH: 80, MEDIUM: 60 } as const;
export type ConfidenceBand = 'LOW' | 'MEDIUM' | 'HIGH';

export function calculateConfidence(input: { method: DetectionMethod; language: LanguageId; truncated: boolean; strength: number }): number {
  const strength = Math.max(0, Math.min(1, input.strength));
  const value = 100 * METHOD_FACTOR[input.method] * (PARSER_FACTOR[input.language] ?? 0) * (input.truncated ? TRUNCATED_FACTOR : 1) * (0.8 + 0.2 * strength);
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function confidenceBand(confidence: number): ConfidenceBand {
  return confidence >= CONFIDENCE_BANDS.HIGH ? 'HIGH' : confidence >= CONFIDENCE_BANDS.MEDIUM ? 'MEDIUM' : 'LOW';
}
