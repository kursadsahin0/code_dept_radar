import 'server-only';

import { installationTokenForConnection } from '@/modules/github/service';
import { db } from '../db';
import type { RepositoryRef } from '../github/source';
import { AnalysisFailure } from './errors';

export type RepositoryAccess = {
  ref: RepositoryRef;
  /** Installation token for connected repositories; null reads a public repository anonymously. */
  token: string | null;
  /** Default branch recorded at the last synchronization, when the repository is connected. */
  knownDefaultBranch: string | null;
};

/**
 * Repository Provider: decides how an analysis may read its repository, using the organization's
 * existing GitHub App connection. The repository is looked up through the analysis' own
 * organization, so a job can never read a repository of another organization.
 *
 * - Connected repository (public or private): a short-lived installation token.
 * - Repository referenced by URL only: anonymous access, which GitHub grants to public repositories.
 */
export async function resolveRepositoryAccess(analysis: { organizationId: string; repositoryId: string | null }): Promise<RepositoryAccess> {
  if (!analysis.repositoryId) throw new AnalysisFailure('REPOSITORY_MISSING');
  const repository = await db.repository.findFirst({
    where: { id: analysis.repositoryId, organizationId: analysis.organizationId },
    select: { provider: true, owner: true, name: true, defaultBranch: true, connectionId: true, accessRevokedAt: true, connection: { select: { status: true, organizationId: true } } },
  });
  if (!repository) throw new AnalysisFailure('REPOSITORY_MISSING');
  if (repository.provider !== 'GITHUB') throw new AnalysisFailure('UNSUPPORTED_PROVIDER');
  const ref = { owner: repository.owner, name: repository.name };

  if (repository.accessRevokedAt) throw new AnalysisFailure('CONNECTION_INACTIVE');
  if (!repository.connectionId || !repository.connection) return { ref, token: null, knownDefaultBranch: null };
  if (repository.connection.status !== 'ACTIVE' || repository.connection.organizationId !== analysis.organizationId) throw new AnalysisFailure('CONNECTION_INACTIVE');

  return { ref, token: await installationTokenForConnection(repository.connectionId), knownDefaultBranch: repository.defaultBranch };
}
