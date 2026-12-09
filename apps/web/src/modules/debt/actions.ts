'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { idSchema } from '@/modules/organizations/schemas';
import { parseInput, runAction } from '@/server/action';
import { getAppContext } from '@/server/auth/session';
import { ruleConfigurationSchema, type RuleConfigurationInput } from './schemas';
import { updateRuleConfiguration } from './service';

/** Enables, disables or tunes one debt rule of a project. Applies from the next analysis. */
export async function updateRuleConfigurationAction(projectId: string, input: RuleConfigurationInput): Promise<ActionResult> {
  return runAction(async () => {
    const parsed = parseInput(ruleConfigurationSchema, input);
    if (!parsed.ok) return parsed.result;
    const { tenant } = await getAppContext();
    const id = idSchema.parse(projectId);
    await updateRuleConfiguration(tenant, id, parsed.data);
    revalidatePath(`/projects/${id}`, 'layout');
    return { ok: true, message: 'Rule settings saved. They apply from the next analysis.' };
  });
}
