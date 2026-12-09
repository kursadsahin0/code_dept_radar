'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';

import type { ActionResult } from '@/lib/action-result';
import { getI18n } from '@/lib/i18n/server';
import { idSchema } from '@/modules/organizations/schemas';
import { parseInput, runAction } from '@/server/action';
import { getAppContext } from '@/server/auth/session';
import { serverEnv } from '@/server/env';
import { GITHUB_STATE_COOKIE, GITHUB_STATE_TTL_SECONDS } from '@/server/github/state';
import { listRepositoriesSchema, type ListRepositoriesInput } from './schemas';
import { disconnectGitHub, listGitHubRepositories, startGitHubConnect } from './service';

/** Starts the GitHub connect flow: sets the state cookie and returns the GitHub URL to open. */
export async function startGitHubConnectAction(): Promise<ActionResult<{ url: string }>> {
  return runAction<{ url: string }>(async () => {
    const { tenant } = await getAppContext();
    const { url, stateCookie } = startGitHubConnect(tenant);
    (await cookies()).set(GITHUB_STATE_COOKIE, stateCookie, {
      httpOnly: true,
      sameSite: 'lax',
      secure: serverEnv().APP_URL.startsWith('https://'),
      path: '/api/integrations/github',
      maxAge: GITHUB_STATE_TTL_SECONDS,
    });
    return { ok: true, data: { url } };
  });
}

export type RepositoryPage = Awaited<ReturnType<typeof listGitHubRepositories>>;

export async function listGitHubRepositoriesAction(input: ListRepositoriesInput): Promise<ActionResult<RepositoryPage>> {
  return runAction<RepositoryPage>(async () => {
    const parsed = parseInput(listRepositoriesSchema, input);
    if (!parsed.ok) return parsed.result;
    const { tenant } = await getAppContext();
    return { ok: true, data: await listGitHubRepositories(tenant, parsed.data) };
  });
}

export async function disconnectGitHubAction(connectionId: string): Promise<ActionResult> {
  return runAction(async () => {
    const { tenant } = await getAppContext();
    const { accountLogin } = await disconnectGitHub(tenant, idSchema.parse(connectionId));
    revalidatePath('/settings/integrations');
    revalidatePath('/projects', 'layout');
    return { ok: true, message: (await getI18n()).t('Disconnected GitHub account {account}.', { account: accountLogin }) };
  });
}
