import { SEVERITIES } from '@cdr/shared/domain';
import { z } from 'zod';

/** A change to one rule of a project. Omitted fields keep their value; `null` restores the default. */
export const ruleConfigurationSchema = z.object({
  ruleId: z.string().trim().min(1).max(100),
  enabled: z.boolean().optional(),
  /** Threshold values by key. `null` as the whole object restores every default. */
  thresholds: z.record(z.string().max(50), z.number({ error: 'Enter a number.' }).int('Enter a whole number.')).nullable().optional(),
  severityOverride: z.enum(SEVERITIES).nullable().optional(),
});
export type RuleConfigurationInput = z.input<typeof ruleConfigurationSchema>;
