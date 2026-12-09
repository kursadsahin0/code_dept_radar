'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { getI18n } from '@/lib/i18n/server';
import { idSchema } from '@/modules/organizations/schemas';
import { parseInput, runAction } from '@/server/action';
import { getAppContext } from '@/server/auth/session';
import {
  analysisSettingsSchema,
  createProjectSchema,
  githubRepositorySchema,
  updateProjectSchema,
  type AnalysisSettingsInput,
  type CreateProjectInput,
  type UpdateProjectInput,
} from './schemas';
import {
  archiveProject,
  createProject,
  deleteProject,
  linkRepository,
  listProjects,
  restoreProject,
  syncRepository,
  unlinkRepository,
  updateAnalysisSettings,
  updateProject,
} from './service';

function revalidateProject(projectId?: string) {
  revalidatePath('/projects');
  revalidatePath('/dashboard');
  if (projectId) revalidatePath(`/projects/${projectId}`, 'layout');
}

export async function createProjectAction(input: CreateProjectInput): Promise<ActionResult<{ id: string }>> {
  return runAction<{ id: string }>(async () => {
    const parsed = parseInput(createProjectSchema, input);
    if (!parsed.ok) return parsed.result;
    const { tenant } = await getAppContext();
    const project = await createProject(tenant, parsed.data);
    revalidateProject();
    return { ok: true, message: (await getI18n()).t('Created {name}.', { name: project.name }), data: { id: project.id } };
  });
}

export async function updateProjectAction(projectId: string, input: UpdateProjectInput): Promise<ActionResult> {
  return runAction(async () => {
    const parsed = parseInput(updateProjectSchema, input);
    if (!parsed.ok) return parsed.result;
    const { tenant } = await getAppContext();
    await updateProject(tenant, idSchema.parse(projectId), parsed.data);
    revalidateProject(projectId);
    return { ok: true, message: 'Project updated.' };
  });
}

export async function updateAnalysisSettingsAction(projectId: string, input: AnalysisSettingsInput): Promise<ActionResult> {
  return runAction(async () => {
    const parsed = parseInput(analysisSettingsSchema, input);
    if (!parsed.ok) return parsed.result;
    const { tenant } = await getAppContext();
    await updateAnalysisSettings(tenant, idSchema.parse(projectId), parsed.data);
    revalidateProject(projectId);
    return { ok: true, message: 'Analysis settings saved.' };
  });
}

export async function archiveProjectAction(projectId: string): Promise<ActionResult> {
  return runAction(async () => {
    const { tenant } = await getAppContext();
    const project = await archiveProject(tenant, idSchema.parse(projectId));
    revalidateProject(projectId);
    return { ok: true, message: (await getI18n()).t('Archived {name}.', { name: project.name }) };
  });
}

export async function restoreProjectAction(projectId: string): Promise<ActionResult> {
  return runAction(async () => {
    const { tenant } = await getAppContext();
    const project = await restoreProject(tenant, idSchema.parse(projectId));
    revalidateProject(projectId);
    return { ok: true, message: (await getI18n()).t('Restored {name}.', { name: project.name }) };
  });
}

export async function deleteProjectAction(projectId: string): Promise<ActionResult> {
  return runAction(async () => {
    const { tenant } = await getAppContext();
    await deleteProject(tenant, idSchema.parse(projectId));
    revalidateProject();
    return { ok: true, message: 'Project deleted.' };
  });
}

export async function linkRepositoryAction(projectId: string, input: { connectionId: string; repositoryId: string }): Promise<ActionResult> {
  return runAction(async () => {
    const parsed = parseInput(githubRepositorySchema, input);
    if (!parsed.ok) return parsed.result;
    const { tenant } = await getAppContext();
    const { fullName } = await linkRepository(tenant, idSchema.parse(projectId), parsed.data);
    revalidateProject(projectId);
    return { ok: true, message: (await getI18n()).t('Linked {repository}.', { repository: fullName }) };
  });
}

export async function unlinkRepositoryAction(projectId: string): Promise<ActionResult> {
  return runAction(async () => {
    const { tenant } = await getAppContext();
    await unlinkRepository(tenant, idSchema.parse(projectId));
    revalidateProject(projectId);
    return { ok: true, message: 'Repository unlinked.' };
  });
}

/** Refreshes repository metadata from GitHub. On failure the stored status is FAILED and the reason is returned. */
export async function syncRepositoryAction(projectId: string): Promise<ActionResult> {
  return runAction(async () => {
    const { tenant } = await getAppContext();
    try {
      const { fullName } = await syncRepository(tenant, idSchema.parse(projectId));
      return { ok: true, message: (await getI18n()).t('Synchronized {repository}.', { repository: fullName }) };
    } finally {
      // The status changed either way (SYNCED or FAILED).
      revalidateProject(projectId);
    }
  });
}

/** Global search (command menu): projects in the active organization. */
export async function searchProjectsAction(query: string): Promise<ActionResult<{ id: string; name: string; repository: string | null }[]>> {
  return runAction(async () => {
    const q = typeof query === 'string' ? query.trim().slice(0, 80) : '';
    const { tenant } = await getAppContext();
    const projects = await listProjects(tenant, { query: q || undefined });
    return {
      ok: true,
      data: projects.slice(0, 8).map((p) => ({ id: p.id, name: p.name, repository: p.repository?.fullName ?? null })),
    };
  });
}
