'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { idSchema } from '@/modules/organizations/schemas';
import { parseInput, runAction } from '@/server/action';
import { getAppContext } from '@/server/auth/session';
import { issueStatusSchema, type IssueStatusInput } from './schemas';
import { updateIssueStatus } from './service';

/** Changes the status of an issue: acknowledge, resolve, ignore or reopen. */
export async function updateIssueStatusAction(issueId: string, input: IssueStatusInput): Promise<ActionResult> {
  return runAction(async () => {
    const parsed = parseInput(issueStatusSchema, input);
    if (!parsed.ok) return parsed.result;
    const { tenant } = await getAppContext();
    const result = await updateIssueStatus(tenant, idSchema.parse(issueId), parsed.data);
    revalidatePath('/dashboard');
    revalidatePath('/issues');
    revalidatePath(`/projects/${result.projectId}`, 'layout');
    return { ok: true, message: 'Issue status updated.' };
  });
}
