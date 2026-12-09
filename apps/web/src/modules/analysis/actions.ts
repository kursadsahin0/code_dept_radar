'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { getI18n } from '@/lib/i18n/server';
import { idSchema } from '@/modules/organizations/schemas';
import { parseInput, runAction } from '@/server/action';
import { getAppContext } from '@/server/auth/session';
import { startAnalysisSchema, type StartAnalysisInput } from './schemas';
import { cancelAnalysis, retryAnalysis, startAnalysis } from './service';

function revalidateAnalyses(projectId: string) {
  revalidatePath('/dashboard');
  revalidatePath('/analyses');
  revalidatePath(`/projects/${projectId}`, 'layout');
}

/** Queues an analysis of a project. The analysis itself runs in the worker, not in this request. */
export async function startAnalysisAction(projectId: string, input: StartAnalysisInput = {}): Promise<ActionResult<{ id: string }>> {
  return runAction<{ id: string }>(async () => {
    const parsed = parseInput(startAnalysisSchema, input);
    if (!parsed.ok) return parsed.result;
    const { tenant } = await getAppContext();
    const analysis = await startAnalysis(tenant, idSchema.parse(projectId), { branch: parsed.data.branch });
    revalidateAnalyses(analysis.projectId);
    return { ok: true, message: (await getI18n()).t('Analysis #{number} queued.', { number: analysis.number }), data: { id: analysis.id } };
  });
}

export async function cancelAnalysisAction(analysisId: string): Promise<ActionResult> {
  return runAction(async () => {
    const { tenant } = await getAppContext();
    const { projectId, state } = await cancelAnalysis(tenant, idSchema.parse(analysisId));
    revalidateAnalyses(projectId);
    return { ok: true, message: state === 'CANCELLED' ? 'Analysis cancelled.' : 'Cancellation requested. The analysis stops at its next step.' };
  });
}

export async function retryAnalysisAction(analysisId: string): Promise<ActionResult<{ id: string }>> {
  return runAction<{ id: string }>(async () => {
    const { tenant } = await getAppContext();
    const analysis = await retryAnalysis(tenant, idSchema.parse(analysisId));
    revalidateAnalyses(analysis.projectId);
    return { ok: true, message: (await getI18n()).t('Analysis #{number} queued.', { number: analysis.number }), data: { id: analysis.id } };
  });
}
