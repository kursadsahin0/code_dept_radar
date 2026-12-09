import 'server-only';

import { notFound } from 'next/navigation';
import { cache } from 'react';

import { getProject } from '@/modules/projects/service';
import { getAppContext } from '@/server/auth/session';
import { AppError } from '@/server/errors';

/** The project of this route, once per request. Projects of other organizations are a 404. */
export const loadProject = cache(async (projectId: string) => {
  const ctx = await getAppContext();
  const project = await getProject(ctx.tenant, projectId.slice(0, 64)).catch((error: unknown) => {
    if (error instanceof AppError && error.code === 'NOT_FOUND') notFound();
    throw error;
  });
  return { ctx, project };
});
