import 'server-only';

import { assertCan, type TenantContext } from '@/server/authz/context';
import { can } from '@/server/authz/permissions';
import { decryptSecret, encryptSecret } from '@/server/crypto';
import { db } from '@/server/db';
import { conflict, forbidden, notFound, unavailable } from '@/server/errors';
import { githubApi } from '@/server/github/client';
import { githubConfig } from '@/server/github/config';
import { createConnectState } from '@/server/github/state';
import { GitHubError, type GitHubRepository } from '@/server/github/types';
import { toAppError } from './errors';
import { asSystem, tenantService } from '@/server/tenant-scope';

/*
 * GitHub App connections of an organization. Every query is scoped by `ctx.organizationId`.
 * Access tokens stay inside this module: nothing returned from here contains one.
 */

export const REPOSITORIES_PAGE_SIZE = 20;
/** Search filters GitHub's list on our side; this bounds how many repositories one search reads. */
const SEARCH_SCAN_PAGES = 10;
const SEARCH_SCAN_PAGE_SIZE = 100;
/** Refresh a cached installation token this long before GitHub expires it. */
const TOKEN_REFRESH_MARGIN_MS = 5 * 60_000;

type ConnectionTokenFields = { id: string; installationId: string; status: 'ACTIVE' | 'SUSPENDED' | 'REVOKED'; tokenCiphertext: string | null; tokenExpiresAt: Date | null };

function requireConfigured() {
  const config = githubConfig();
  if (!config) throw unavailable('The GitHub integration is not configured on this deployment.');
  return config;
}

export const getIntegrationOverview = tenantService(
async function getIntegrationOverview(ctx: TenantContext) {
  assertCan(ctx, 'integration:read');
  const connections = await db.gitHubConnection.findMany({
    where: { organizationId: ctx.organizationId },
    select: {
      id: true,
      installationId: true,
      accountLogin: true,
      accountType: true,
      repositorySelection: true,
      status: true,
      createdAt: true,
      connectedBy: { select: { name: true } },
      _count: { select: { repositories: { where: { project: { isNot: null } } } } },
    },
    orderBy: { createdAt: 'asc' },
  });
  return {
    configured: githubConfig() !== null,
    canManage: can(ctx.role, 'integration:manage'),
    connections: connections.map(({ _count, ...connection }) => ({ ...connection, linkedRepositories: _count.repositories })),
  };
}
);

/** Active connections, for the repository picker. */
export const listActiveConnections = tenantService(
async function listActiveConnections(ctx: TenantContext) {
  assertCan(ctx, 'integration:read');
  return db.gitHubConnection.findMany({
    where: { organizationId: ctx.organizationId, status: 'ACTIVE' },
    select: { id: true, accountLogin: true, accountType: true, repositorySelection: true },
    orderBy: { createdAt: 'asc' },
  });
}
);

/** Step 1 of connecting: where to send the browser, and the cookie that binds the round trip to this user. */
export const startGitHubConnect = tenantService(
function startGitHubConnect(ctx: TenantContext): { url: string; stateCookie: string } {
  assertCan(ctx, 'integration:manage');
  const config = requireConfigured();
  const { state, cookie } = createConnectState(ctx.userId, ctx.organizationId);
  return { url: `https://github.com/apps/${config.slug}/installations/new?state=${encodeURIComponent(state)}`, stateCookie: cookie };
}
);

/**
 * Step 2, after GitHub redirected back with a verified `state`. The OAuth `code` proves that the
 * person in the browser can access the installation: without that check, anyone could attach
 * somebody else's installation by guessing its numeric id. The user token is used once and dropped.
 */
export const completeGitHubConnect = tenantService(
async function completeGitHubConnect(ctx: TenantContext, input: { installationId: string; code: string }) {
  assertCan(ctx, 'integration:manage');
  requireConfigured();
  const api = githubApi();

  let installation;
  try {
    const userToken = await api.exchangeUserCode(input.code);
    installation = (await api.listUserInstallations(userToken)).find((i) => i.id === input.installationId);
  } catch (error) {
    throw toAppError(error);
  }
  if (!installation) throw forbidden('Your GitHub account does not have access to that installation.');

  // Installation ids are global: the check must see another organization's connection to refuse it.
  const existing = await asSystem(() => db.gitHubConnection.findUnique({ where: { installationId: installation.id }, select: { id: true, organizationId: true } }));
  if (existing && existing.organizationId !== ctx.organizationId) throw conflict('This GitHub installation is already connected to another organization.');

  const data = {
    accountId: installation.accountId,
    accountLogin: installation.accountLogin,
    accountType: installation.accountType,
    repositorySelection: installation.repositorySelection,
    status: installation.suspended ? ('SUSPENDED' as const) : ('ACTIVE' as const),
  };
  if (existing) {
    return db.gitHubConnection.update({ where: { id: existing.id }, data, select: { id: true, accountLogin: true } });
  }
  return db.gitHubConnection.create({
    data: { ...data, organizationId: ctx.organizationId, installationId: installation.id, connectedById: ctx.userId },
    select: { id: true, accountLogin: true },
  });
}
);

/** A valid installation token: the encrypted cached one, or a fresh one that is then cached encrypted. */
async function installationToken(connection: ConnectionTokenFields): Promise<string> {
  if (connection.status !== 'ACTIVE') throw conflict('This GitHub connection is not active. Reconnect GitHub in Settings → Integrations.');
  if (connection.tokenCiphertext && connection.tokenExpiresAt && connection.tokenExpiresAt.getTime() - Date.now() > TOKEN_REFRESH_MARGIN_MS) {
    const cached = decryptSecret(connection.tokenCiphertext);
    if (cached) return cached;
  }
  const { token, expiresAt } = await githubApi().createInstallationToken(connection.installationId);
  // encryptSecret throws when ENCRYPTION_KEY is missing: the token is then neither stored nor used.
  await db.gitHubConnection.update({ where: { id: connection.id }, data: { tokenCiphertext: encryptSecret(token), tokenExpiresAt: expiresAt } });
  return token;
}

/**
 * Installation token for the analysis worker, which acts for an analysis rather than a signed-in
 * user. The caller must already have established that the repository belongs to the analysis'
 * organization; the token is used for that one repository and never stored or logged by the caller.
 */
export async function installationTokenForConnection(connectionId: string): Promise<string> {
  const connection = await db.gitHubConnection.findUnique({
    where: { id: connectionId },
    select: { id: true, installationId: true, status: true, tokenCiphertext: true, tokenExpiresAt: true },
  });
  if (!connection) throw notFound('GitHub connection not found.');
  return installationToken(connection);
}

async function requireConnection(ctx: TenantContext, connectionId: string) {
  const connection = await db.gitHubConnection.findFirst({
    where: { id: connectionId, organizationId: ctx.organizationId },
    select: { id: true, installationId: true, status: true, tokenCiphertext: true, tokenExpiresAt: true, accountLogin: true },
  });
  if (!connection) throw notFound('GitHub connection not found.');
  return connection;
}

export type RepositoryListItem = Omit<GitHubRepository, 'archived'> & { archived: boolean; linkedProject: { id: string; name: string } | null };

/**
 * Repositories the installation can read (public and private), a page at a time. Without a search
 * term GitHub's own pagination is used. With one, GitHub offers no server-side filter for this
 * list, so up to 1,000 repositories are read and filtered here; `truncated` reports when the
 * installation has more than that.
 */
export const listGitHubRepositories = tenantService(
async function listGitHubRepositories(ctx: TenantContext, input: { connectionId: string; page?: number | undefined; query?: string | undefined }) {
  assertCan(ctx, 'integration:read');
  const connection = await requireConnection(ctx, input.connectionId);
  const page = Math.max(1, Math.floor(input.page ?? 1));
  const query = input.query?.trim().toLowerCase() ?? '';

  let repositories: GitHubRepository[];
  let totalCount: number;
  let truncated = false;
  try {
    const token = await installationToken(connection);
    const api = githubApi();
    if (!query) {
      ({ repositories, totalCount } = await api.listInstallationRepositories(token, { page, perPage: REPOSITORIES_PAGE_SIZE }));
    } else {
      const matches: GitHubRepository[] = [];
      let seen = 0;
      let available = 0;
      for (let scanPage = 1; scanPage <= SEARCH_SCAN_PAGES; scanPage += 1) {
        const result = await api.listInstallationRepositories(token, { page: scanPage, perPage: SEARCH_SCAN_PAGE_SIZE });
        available = result.totalCount;
        seen += result.repositories.length;
        matches.push(...result.repositories.filter((r) => r.fullName.toLowerCase().includes(query)));
        if (result.repositories.length < SEARCH_SCAN_PAGE_SIZE || seen >= available) break;
      }
      truncated = seen < available;
      totalCount = matches.length;
      repositories = matches.slice((page - 1) * REPOSITORIES_PAGE_SIZE, page * REPOSITORIES_PAGE_SIZE);
    }
  } catch (error) {
    throw toAppError(error);
  }

  const linked = repositories.length
    ? await db.repository.findMany({
        where: { organizationId: ctx.organizationId, provider: 'GITHUB', externalId: { in: repositories.map((r) => r.id) }, project: { isNot: null } },
        select: { externalId: true, project: { select: { id: true, name: true } } },
      })
    : [];
  const linkedById = new Map(linked.map((r) => [r.externalId, r.project]));

  return {
    repositories: repositories.map((r): RepositoryListItem => ({ ...r, linkedProject: linkedById.get(r.id) ?? null })),
    page,
    pageSize: REPOSITORIES_PAGE_SIZE,
    totalCount,
    totalPages: Math.max(1, Math.ceil(totalCount / REPOSITORIES_PAGE_SIZE)),
    truncated,
  };
}
);

/** Reads one repository through the organization's connection — proof that it is accessible. */
export const fetchGitHubRepository = tenantService(
async function fetchGitHubRepository(ctx: TenantContext, connectionId: string, repositoryId: string): Promise<GitHubRepository> {
  const connection = await requireConnection(ctx, connectionId);
  const token = await installationToken(connection);
  return githubApi().getRepository(token, repositoryId);
}
);

/**
 * Disconnects GitHub: uninstalls the app on GitHub (revoking every token) and removes the
 * connection. Linked repositories stay on their projects, marked as no longer accessible.
 * If GitHub cannot be reached nothing changes here — the connection is not reported as removed.
 */
export const disconnectGitHub = tenantService(
async function disconnectGitHub(ctx: TenantContext, connectionId: string) {
  assertCan(ctx, 'integration:manage');
  const connection = await requireConnection(ctx, connectionId);

  if (connection.status !== 'REVOKED') {
    try {
      await githubApi().deleteInstallation(connection.installationId);
    } catch (error) {
      // Already uninstalled on GitHub: nothing left to revoke.
      if (!(error instanceof GitHubError && error.kind === 'not_found')) throw toAppError(error);
    }
  }

  await db.$transaction(async (tx) => {
    await markRepositoriesRevoked(tx, { connectionId: connection.id });
    await tx.gitHubConnection.deleteMany({ where: { id: connection.id, organizationId: ctx.organizationId } });
  });
  return { accountLogin: connection.accountLogin };
}
);

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

export async function markRepositoriesRevoked(tx: Tx, where: { connectionId: string; externalIds?: string[] }) {
  await tx.repository.updateMany({
    where: { connectionId: where.connectionId, ...(where.externalIds ? { externalId: { in: where.externalIds } } : {}) },
    data: { accessRevokedAt: new Date(), syncStatus: 'NOT_SYNCED', syncError: null },
  });
}

/** Column values for a repository row from GitHub's metadata. */
export function repositoryFields(repository: GitHubRepository) {
  return {
    externalId: repository.id,
    owner: repository.owner,
    name: repository.name,
    fullName: repository.fullName,
    description: repository.description,
    url: repository.htmlUrl,
    defaultBranch: repository.defaultBranch,
    visibility: repository.visibility,
    primaryLanguage: repository.primaryLanguage,
  };
}
