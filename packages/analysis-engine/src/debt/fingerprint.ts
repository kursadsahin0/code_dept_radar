import { createHash } from 'node:crypto';

/**
 * Identity of a finding across analyses: rule, file, symbol and its ordinal among findings with
 * the same three. Line numbers are left out so that code moving within a file keeps its identity;
 * the rule version is left out so that history survives a rule update.
 */
export function issueFingerprint(input: { ruleId: string; filePath: string; identity: string; ordinal: number }): string {
  return createHash('sha256').update([input.ruleId, input.filePath, input.identity, String(input.ordinal)].join('\n')).digest('hex').slice(0, 40);
}
