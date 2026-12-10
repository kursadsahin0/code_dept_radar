import { createHmac, createPublicKey, createVerify } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { toAppError } from '@/modules/github/errors';
import { completeGitHubConnect, disconnectGitHub, getIntegrationOverview, listActiveConnections, listGitHubRepositories, startGitHubConnect } from '@/modules/github/service';
import { handleGitHubWebhook } from '@/modules/github/webhooks';
import { createProject, getProject, linkRepository, listProjects, syncRepository, unlinkRepository } from '@/modules/projects/service';
import type { TenantContext } from '@/server/authz/context';
import { decryptSecret, encryptSecret } from '@/server/crypto';
import { admin as db } from './admin-db';
import { parseServerEnv } from '@/server/env';
import { createAppJwt, createGitHubApi, setGitHubApiForTests } from '@/server/github/client';
import { githubConfig } from '@/server/github/config';
import { createConnectState, verifyConnectState } from '@/server/github/state';
import { GitHubError } from '@/server/github/types';
import { verifyWebhookSignature } from '@/server/github/webhook';
import { installation, MockGitHub, repo } from './github-mock';
import { addMember, signUp } from './helpers';

/** Installs the mock and connects installation 501 to the tenant's organization. */
async function connect(tenant: TenantContext, github = new MockGitHub(), installationId = '501') {
  setGitHubApiForTests(github);
  github.userInstallations.set('good-code', [installation(installationId)]);
  const connection = await completeGitHubConnect(tenant, { installationId, code: 'good-code' });
  return { github, connectionId: connection.id };
}

afterEach(() => vi.unstubAllGlobals());

describe('GitHub configuration', () => {
  const base = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db', APP_URL: 'http://localhost:3100' };
  const app = { GITHUB_APP_ID: '1', GITHUB_APP_SLUG: 'app', GITHUB_APP_CLIENT_ID: 'id', GITHUB_APP_CLIENT_SECRET: 'secret', GITHUB_APP_PRIVATE_KEY: 'key' };

  it('is optional: without GitHub variables the integration is simply off', () => {
    expect(parseServerEnv(base).githubAppConfigured).toBe(false);
  });

  it('refuses to start with a GitHub App but no encryption key (never stores tokens in plain text)', () => {
    expect(() => parseServerEnv({ ...base, ...app })).toThrow(/ENCRYPTION_KEY is required/);
    expect(() => parseServerEnv({ ...base, ...app, ENCRYPTION_KEY: 'too-short' })).toThrow(/ENCRYPTION_KEY must be 32 bytes/);
    expect(parseServerEnv({ ...base, ...app, ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') }).githubAppConfigured).toBe(true);
  });

  it('rejects a partial GitHub App configuration and names the missing variable, not its value', () => {
    expect(() => parseServerEnv({ ...base, ...app, GITHUB_APP_PRIVATE_KEY: undefined, ENCRYPTION_KEY: Buffer.alloc(32).toString('base64') })).toThrow(/GITHUB_APP_PRIVATE_KEY is required/);
  });

  it('requires the webhook secret in production', () => {
    const env = { ...base, ...app, ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'), APP_URL: 'https://app.example.com', NODE_ENV: 'production' };
    expect(() => parseServerEnv(env)).toThrow(/GITHUB_WEBHOOK_SECRET is required in production/);
  });
});

describe('token encryption', () => {
  it('round-trips, uses a fresh nonce each time and rejects tampering', () => {
    const a = encryptSecret('ghs_token');
    const b = encryptSecret('ghs_token');
    expect(a).not.toBe(b);
    expect(a).not.toContain('ghs_token');
    expect(decryptSecret(a)).toBe('ghs_token');
    const parts = a.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(decryptSecret(parts.join('.'))).toBeNull();
    expect(decryptSecret('not-a-payload')).toBeNull();
  });
});

describe('GitHub connect flow', () => {
  it('starts with a GitHub install URL and a signed state bound to the user and organization', async () => {
    const { tenant, user, organization } = await signUp('Ada', 'ada@example.com');
    const { url, stateCookie } = startGitHubConnect(tenant);

    const parsed = new URL(url);
    expect(`${parsed.origin}${parsed.pathname}`).toBe('https://github.com/apps/code-debt-radar-test/installations/new');
    const state = parsed.searchParams.get('state')!;
    expect(state.length).toBeGreaterThanOrEqual(32);
    expect(verifyConnectState(state, stateCookie)).toEqual({ ok: true, userId: user.id, organizationId: organization.id });
    // The cookie holds a hash of the state, not the state itself.
    expect(stateCookie).not.toContain(state);
  });

  it('only lets owners and admins start or complete a connection', async () => {
    const owner = await signUp('Ada', 'ada@example.com');
    const bob = await signUp('Bob', 'bob@example.com');
    const member = (await addMember(owner.organization.id, bob.user.id, 'MEMBER')).tenant;
    const github = new MockGitHub();
    setGitHubApiForTests(github);
    github.userInstallations.set('good-code', [installation('501')]);

    expect(() => startGitHubConnect(member)).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));
    await expect(completeGitHubConnect(member, { installationId: '501', code: 'good-code' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(github.calls).toEqual([]);
    expect(await db.gitHubConnection.count()).toBe(0);
  });

  it('rejects a missing, forged, mismatched or expired state', () => {
    const now = Date.now();
    const { state, cookie } = createConnectState('user-1', 'org-1', now);
    const other = createConnectState('user-2', 'org-2', now);

    expect(verifyConnectState(state, cookie, now)).toMatchObject({ ok: true });
    expect(verifyConnectState(null, cookie, now)).toEqual({ ok: false, reason: 'missing' });
    expect(verifyConnectState(state, undefined, now)).toEqual({ ok: false, reason: 'missing' });
    expect(verifyConnectState(other.state, cookie, now)).toEqual({ ok: false, reason: 'mismatch' });
    expect(verifyConnectState(state, cookie, now + 11 * 60_000)).toEqual({ ok: false, reason: 'expired' });

    // Re-signing with another key, or editing the payload, invalidates the cookie.
    const [body] = cookie.split('.');
    expect(verifyConnectState(state, `${body}.${createHmac('sha256', 'wrong').update(body!).digest('base64url')}`, now)).toEqual({ ok: false, reason: 'invalid' });
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body!, 'base64url').toString()), o: 'org-evil' })).toString('base64url');
    expect(verifyConnectState(state, `${forged}.${cookie.split('.')[1]}`, now)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('saves the connection after GitHub confirms the user can access the installation', async () => {
    const { tenant, organization, user } = await signUp('Ada', 'ada@example.com');
    const { github } = await connect(tenant);

    const row = await db.gitHubConnection.findUniqueOrThrow({ where: { installationId: '501' } });
    expect(row).toMatchObject({ organizationId: organization.id, accountLogin: 'acme', accountType: 'Organization', repositorySelection: 'selected', status: 'ACTIVE', connectedById: user.id });
    // The user token was only used for the check: nothing derived from it is stored.
    expect(row.tokenCiphertext).toBeNull();
    expect(github.calls).toEqual(['exchangeUserCode', 'listUserInstallations']);
  });

  it('refuses an installation the GitHub user cannot access (guessing an installation id)', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const github = new MockGitHub();
    setGitHubApiForTests(github);
    github.userInstallations.set('good-code', [installation('501')]);

    await expect(completeGitHubConnect(tenant, { installationId: '999', code: 'good-code' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(completeGitHubConnect(tenant, { installationId: '501', code: 'stolen-or-bad-code' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await db.gitHubConnection.count()).toBe(0);
  });

  it('does not attach an installation that another organization already connected', async () => {
    const ada = await signUp('Ada', 'ada@example.com');
    const bob = await signUp('Bob', 'bob@example.com');
    const { github } = await connect(ada.tenant);

    await expect(completeGitHubConnect(bob.tenant, { installationId: '501', code: 'good-code' })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await db.gitHubConnection.findUniqueOrThrow({ where: { installationId: '501' } })).organizationId).toBe(ada.organization.id);
    // Reconnecting in the same organization updates the existing row instead of duplicating it.
    github.userInstallations.set('good-code', [installation('501', { repositorySelection: 'all' })]);
    await completeGitHubConnect(ada.tenant, { installationId: '501', code: 'good-code' });
    expect(await db.gitHubConnection.findMany({ select: { repositorySelection: true } })).toEqual([{ repositorySelection: 'all' }]);
  });
});

describe('repository listing', () => {
  it('pages through public and private repositories using GitHub pagination', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);
    github.repositories = Array.from({ length: 45 }, (_, i) => repo(i + 1));

    const first = await listGitHubRepositories(tenant, { connectionId });
    expect(first).toMatchObject({ page: 1, pageSize: 20, totalCount: 45, totalPages: 3, truncated: false });
    expect(first.repositories).toHaveLength(20);
    expect(first.repositories[0]).toMatchObject({ fullName: 'acme/repo-1', visibility: 'PUBLIC', defaultBranch: 'main', primaryLanguage: 'TypeScript', htmlUrl: 'https://github.com/acme/repo-1', description: 'Repository 1' });
    expect(first.repositories[1]).toMatchObject({ fullName: 'acme/repo-2', visibility: 'PRIVATE' });

    const last = await listGitHubRepositories(tenant, { connectionId, page: 3 });
    expect(last.repositories.map((r) => r.name)).toEqual(['repo-41', 'repo-42', 'repo-43', 'repo-44', 'repo-45']);
  });

  it('searches across all pages and paginates the matches', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);
    github.repositories = Array.from({ length: 230 }, (_, i) => repo(i + 1, i % 10 === 0 ? { name: `billing-${i}`, fullName: `acme/billing-${i}` } : {}));

    const result = await listGitHubRepositories(tenant, { connectionId, query: 'BILLING' });
    expect(result).toMatchObject({ totalCount: 23, totalPages: 2, truncated: false });
    expect(result.repositories).toHaveLength(20);
    expect((await listGitHubRepositories(tenant, { connectionId, query: 'billing', page: 2 })).repositories).toHaveLength(3);
    expect((await listGitHubRepositories(tenant, { connectionId, query: 'nothing-like-this' })).repositories).toEqual([]);
    // 230 repositories = 3 scan pages of 100 per search.
    expect(github.calls.filter((c) => c === 'listInstallationRepositories')).toHaveLength(9);
  });

  it('marks repositories that are already linked to a project', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);
    github.repositories = [repo(1), repo(2)];
    const project = await createProject(tenant, { name: 'Billing', githubRepository: { connectionId, repositoryId: '2' } });

    const { repositories } = await listGitHubRepositories(tenant, { connectionId });
    expect(repositories.map((r) => r.linkedProject)).toEqual([null, { id: project.id, name: 'Billing' }]);
  });

  it('caches the installation token encrypted and never returns it', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);
    github.repositories = [repo(1)];

    const page = await listGitHubRepositories(tenant, { connectionId });
    await listGitHubRepositories(tenant, { connectionId });
    expect(github.tokensIssued).toBe(1);

    const row = await db.gitHubConnection.findUniqueOrThrow({ where: { id: connectionId } });
    expect(row.tokenCiphertext).toMatch(/^v1\./);
    expect(row.tokenCiphertext).not.toContain('ghs_SECRET');
    expect(decryptSecret(row.tokenCiphertext!)).toBe('ghs_SECRET_installation_501_1');

    // Nothing that is sent to the browser carries a token or its ciphertext.
    const sent = JSON.stringify([page, await getIntegrationOverview(tenant), await listActiveConnections(tenant), await listProjects(tenant)]);
    expect(sent).not.toMatch(/ghs_|ghu_|tokenCiphertext|v1\./);
  });

  it('mints a new token when the cached one is about to expire', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);
    await listGitHubRepositories(tenant, { connectionId });
    await db.gitHubConnection.update({ where: { id: connectionId }, data: { tokenExpiresAt: new Date(Date.now() + 60_000) } });
    await listGitHubRepositories(tenant, { connectionId });
    expect(github.tokensIssued).toBe(2);
  });

  it('turns a GitHub rate limit into a clear, retryable error', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);
    github.failNext.listInstallationRepositories = new GitHubError('rate_limited', 403, new Date(Date.now() + 12 * 60_000));

    await expect(listGitHubRepositories(tenant, { connectionId })).rejects.toMatchObject({
      code: 'UNAVAILABLE',
      message: 'GitHub rate limit reached. Try again in about {minutes} min.',
      params: { minutes: 12 },
    });
    // The next attempt works: nothing was left in a broken state.
    await expect(listGitHubRepositories(tenant, { connectionId })).resolves.toMatchObject({ page: 1 });
  });

  it('does not expose a connection to another organization or work on an inactive one', async () => {
    const ada = await signUp('Ada', 'ada@example.com');
    const bob = await signUp('Bob', 'bob@example.com');
    const { connectionId } = await connect(ada.tenant);

    await expect(listGitHubRepositories(bob.tenant, { connectionId })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await getIntegrationOverview(bob.tenant)).connections).toEqual([]);

    await db.gitHubConnection.update({ where: { id: connectionId }, data: { status: 'SUSPENDED' } });
    await expect(listGitHubRepositories(ada.tenant, { connectionId })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await listActiveConnections(ada.tenant)).toEqual([]);
  });
});

describe('linking a repository to a project', () => {
  it('verifies the repository with GitHub and stores its metadata as synced', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);
    github.repositories = [repo(7, { defaultBranch: 'trunk', primaryLanguage: 'Go', visibility: 'PRIVATE', description: 'Payments core' })];
    const project = await createProject(tenant, { name: 'Billing' });

    await linkRepository(tenant, project.id, { connectionId, repositoryId: '7' });

    const { repository } = await getProject(tenant, project.id);
    expect(repository).toMatchObject({
      provider: 'GITHUB',
      connectionId,
      owner: 'acme',
      name: 'repo-7',
      fullName: 'acme/repo-7',
      description: 'Payments core',
      url: 'https://github.com/acme/repo-7',
      defaultBranch: 'trunk',
      visibility: 'PRIVATE',
      primaryLanguage: 'Go',
      syncStatus: 'SYNCED',
      syncError: null,
      accessRevokedAt: null,
    });
    expect(repository!.lastSyncedAt).toBeInstanceOf(Date);
    expect((await db.repository.findFirstOrThrow()).externalId).toBe('7');
  });

  it('fails without saving anything when the connection cannot read the repository', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { connectionId } = await connect(tenant);
    const project = await createProject(tenant, { name: 'Billing' });

    await expect(linkRepository(tenant, project.id, { connectionId, repositoryId: '404' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(createProject(tenant, { name: 'Other', githubRepository: { connectionId, repositoryId: '404' } })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await db.repository.count()).toBe(0);
    expect(await db.project.count()).toBe(1);
    expect((await getProject(tenant, project.id)).repository).toBeNull();
  });

  it('refuses to link a repository that another project already uses, and names that project', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);
    github.repositories = [repo(1), repo(2)];
    await createProject(tenant, { name: 'Billing', githubRepository: { connectionId, repositoryId: '1' } });
    const other = await createProject(tenant, { name: 'Search' });

    const taken = { code: 'CONFLICT', message: 'This repository is already linked to the project “{name}”.', params: { name: 'Billing' } };
    await expect(linkRepository(tenant, other.id, { connectionId, repositoryId: '1' })).rejects.toMatchObject(taken);
    await expect(createProject(tenant, { name: 'Third', githubRepository: { connectionId, repositoryId: '1' } })).rejects.toMatchObject(taken);
    expect((await getProject(tenant, other.id)).repository).toBeNull();
    expect(await db.project.count()).toBe(2);
  });

  it('is idempotent for the same project and replaces the repository when another is linked', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);
    github.repositories = [repo(1), repo(2)];
    const project = await createProject(tenant, { name: 'Billing', githubRepository: { connectionId, repositoryId: '1' } });

    await linkRepository(tenant, project.id, { connectionId, repositoryId: '1' });
    expect(await db.repository.count()).toBe(1);

    await linkRepository(tenant, project.id, { connectionId, repositoryId: '2' });
    expect((await getProject(tenant, project.id)).repository?.fullName).toBe('acme/repo-2');
    expect(await db.repository.count()).toBe(1);

    // The released repository can now be linked elsewhere.
    const other = await createProject(tenant, { name: 'Search' });
    await expect(linkRepository(tenant, other.id, { connectionId, repositoryId: '1' })).resolves.toEqual({ fullName: 'acme/repo-1' });
  });

  it('upgrades a URL-only reference of the same repository instead of duplicating it', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);
    github.repositories = [repo(1)];
    const project = await createProject(tenant, { name: 'Billing', repositoryUrl: 'https://github.com/acme/repo-1' });
    expect((await getProject(tenant, project.id)).repository).toMatchObject({ connectionId: null, syncStatus: 'NOT_SYNCED' });

    await linkRepository(tenant, project.id, { connectionId, repositoryId: '1' });
    expect(await db.repository.count()).toBe(1);
    expect((await getProject(tenant, project.id)).repository).toMatchObject({ connectionId, syncStatus: 'SYNCED' });
  });

  it('cannot link through a connection or into a project of another organization', async () => {
    const ada = await signUp('Ada', 'ada@example.com');
    const bob = await signUp('Bob', 'bob@example.com');
    const { github, connectionId } = await connect(ada.tenant);
    github.repositories = [repo(1)];
    const adasProject = await createProject(ada.tenant, { name: 'Billing' });
    const bobsProject = await createProject(bob.tenant, { name: 'Billing' });

    await expect(linkRepository(bob.tenant, bobsProject.id, { connectionId, repositoryId: '1' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(linkRepository(bob.tenant, adasProject.id, { connectionId, repositoryId: '1' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await db.repository.count()).toBe(0);
  });

  it('unlinks without touching the GitHub installation', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);
    github.repositories = [repo(1)];
    const project = await createProject(tenant, { name: 'Billing', githubRepository: { connectionId, repositoryId: '1' } });

    await unlinkRepository(tenant, project.id);
    expect((await getProject(tenant, project.id)).repository).toBeNull();
    expect(await db.repository.count()).toBe(0);
    expect(github.deletedInstallations).toEqual([]);
    await expect(unlinkRepository(tenant, project.id)).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

describe('repository metadata sync', () => {
  async function linked() {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);
    github.repositories = [repo(1)];
    const project = await createProject(tenant, { name: 'Billing', githubRepository: { connectionId, repositoryId: '1' } });
    return { tenant, github, project, connectionId };
  }

  it('refreshes name, branch, visibility and language from GitHub', async () => {
    const { tenant, github, project } = await linked();
    await db.repository.updateMany({ data: { lastSyncedAt: new Date('2026-01-01') } });
    github.repositories = [repo(1, { name: 'billing-core', fullName: 'acme/billing-core', htmlUrl: 'https://github.com/acme/billing-core', defaultBranch: 'develop', visibility: 'PUBLIC', primaryLanguage: 'Rust' })];

    await expect(syncRepository(tenant, project.id)).resolves.toEqual({ fullName: 'acme/billing-core' });

    const { repository } = await getProject(tenant, project.id);
    expect(repository).toMatchObject({ fullName: 'acme/billing-core', name: 'billing-core', defaultBranch: 'develop', visibility: 'PUBLIC', primaryLanguage: 'Rust', syncStatus: 'SYNCED', syncError: null });
    expect(repository!.lastSyncedAt!.getTime()).toBeGreaterThan(new Date('2026-06-01').getTime());
  });

  it('records FAILED with the reason, reports the error, and succeeds on retry', async () => {
    const { tenant, github, project } = await linked();
    github.failNext.getRepository = new GitHubError('rate_limited', 429);

    await expect(syncRepository(tenant, project.id)).rejects.toMatchObject({ code: 'UNAVAILABLE', message: 'GitHub rate limit reached. Try again in a few minutes.' });
    expect((await getProject(tenant, project.id)).repository).toMatchObject({ syncStatus: 'FAILED', syncError: 'rate_limited' });

    await syncRepository(tenant, project.id);
    expect((await getProject(tenant, project.id)).repository).toMatchObject({ syncStatus: 'SYNCED', syncError: null });
  });

  it('marks the repository as revoked when GitHub no longer finds it', async () => {
    const { tenant, github, project } = await linked();
    github.repositories = [];

    await expect(syncRepository(tenant, project.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const { repository } = await getProject(tenant, project.id);
    expect(repository).toMatchObject({ syncStatus: 'FAILED', syncError: 'not_found' });
    expect(repository!.accessRevokedAt).toBeInstanceOf(Date);
  });

  it('runs one synchronization at a time and recovers from a stuck one', async () => {
    const { tenant, project } = await linked();
    await db.repository.updateMany({ data: { syncStatus: 'SYNCING' } });
    await expect(syncRepository(tenant, project.id)).rejects.toMatchObject({ code: 'CONFLICT' });

    await db.$executeRawUnsafe(`UPDATE repositories SET updated_at = now() - interval '10 minutes'`);
    await expect(syncRepository(tenant, project.id)).resolves.toBeTruthy();
  });

  it('refuses URL-only references, projects without a repository and other organizations', async () => {
    const ada = await signUp('Ada', 'ada@example.com');
    const bob = await signUp('Bob', 'bob@example.com');
    const reference = await createProject(ada.tenant, { name: 'Reference', repositoryUrl: 'https://github.com/acme/x' });
    const empty = await createProject(ada.tenant, { name: 'Empty' });

    await expect(syncRepository(ada.tenant, reference.id)).rejects.toMatchObject({ code: 'INVALID' });
    await expect(syncRepository(ada.tenant, empty.id)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(syncRepository(bob.tenant, reference.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('disconnecting GitHub', () => {
  it('uninstalls the app on GitHub, removes the connection and flags linked repositories', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);
    github.repositories = [repo(1)];
    const project = await createProject(tenant, { name: 'Billing', githubRepository: { connectionId, repositoryId: '1' } });

    await expect(disconnectGitHub(tenant, connectionId)).resolves.toEqual({ accountLogin: 'acme' });

    expect(github.deletedInstallations).toEqual(['501']);
    expect(await db.gitHubConnection.count()).toBe(0);
    const { repository } = await getProject(tenant, project.id);
    expect(repository).toMatchObject({ fullName: 'acme/repo-1', connectionId: null, syncStatus: 'NOT_SYNCED' });
    expect(repository!.accessRevokedAt).toBeInstanceOf(Date);
  });

  it('keeps the connection when GitHub cannot be reached, and tolerates an already removed installation', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);

    github.failNext.deleteInstallation = new GitHubError('network', null);
    await expect(disconnectGitHub(tenant, connectionId)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(await db.gitHubConnection.count()).toBe(1);

    github.failNext.deleteInstallation = new GitHubError('not_found', 404);
    await disconnectGitHub(tenant, connectionId);
    expect(await db.gitHubConnection.count()).toBe(0);
  });

  it('is limited to owners and admins of the owning organization', async () => {
    const owner = await signUp('Ada', 'ada@example.com');
    const bob = await signUp('Bob', 'bob@example.com');
    const outsider = await signUp('Eve', 'eve@example.com');
    const member = (await addMember(owner.organization.id, bob.user.id, 'MEMBER')).tenant;
    const { github, connectionId } = await connect(owner.tenant);

    await expect(disconnectGitHub(member, connectionId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(disconnectGitHub(outsider.tenant, connectionId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(github.deletedInstallations).toEqual([]);
    expect(await db.gitHubConnection.count()).toBe(1);
  });
});

describe('GitHub webhooks', () => {
  it('verifies the signature over the raw body', () => {
    const body = JSON.stringify({ action: 'deleted' });
    const sign = (secret: string, payload = body) => `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`;

    expect(verifyWebhookSignature(body, sign('s3cret'), 's3cret')).toBe(true);
    expect(verifyWebhookSignature(body, sign('other'), 's3cret')).toBe(false);
    expect(verifyWebhookSignature(`${body} `, sign('s3cret'), 's3cret')).toBe(false);
    expect(verifyWebhookSignature(body, null, 's3cret')).toBe(false);
    expect(verifyWebhookSignature(body, 'sha1=abc', 's3cret')).toBe(false);
    expect(verifyWebhookSignature(body, 'sha256=short', 's3cret')).toBe(false);
  });

  it('processes a delivery once: a redelivery is acknowledged without running again', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { connectionId } = await connect(tenant);
    const event = { deliveryId: 'd-1', event: 'installation', payload: { action: 'suspend', installation: { id: 501 } } };

    expect(await handleGitHubWebhook(event)).toBe('processed');
    await db.gitHubConnection.update({ where: { id: connectionId }, data: { status: 'ACTIVE' } });
    expect(await handleGitHubWebhook(event)).toBe('duplicate');

    expect((await db.gitHubConnection.findUniqueOrThrow({ where: { id: connectionId } })).status).toBe('ACTIVE');
    expect(await db.webhookDelivery.count()).toBe(1);
  });

  it('revokes the connection and its repositories when the app is uninstalled on GitHub', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);
    github.repositories = [repo(1)];
    const project = await createProject(tenant, { name: 'Billing', githubRepository: { connectionId, repositoryId: '1' } });
    await listGitHubRepositories(tenant, { connectionId });

    await handleGitHubWebhook({ deliveryId: 'd-2', event: 'installation', payload: { action: 'deleted', installation: { id: 501 } } });

    expect(await db.gitHubConnection.findUniqueOrThrow({ where: { id: connectionId } })).toMatchObject({ status: 'REVOKED', tokenCiphertext: null, tokenExpiresAt: null });
    expect((await getProject(tenant, project.id)).repository!.accessRevokedAt).toBeInstanceOf(Date);
    await expect(listGitHubRepositories(tenant, { connectionId })).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('follows repository access changes and renames', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const { github, connectionId } = await connect(tenant);
    github.repositories = [repo(1)];
    const project = await createProject(tenant, { name: 'Billing', githubRepository: { connectionId, repositoryId: '1' } });
    const current = async () => (await getProject(tenant, project.id)).repository!;

    await handleGitHubWebhook({ deliveryId: 'd-3', event: 'installation_repositories', payload: { action: 'removed', installation: { id: 501 }, repository_selection: 'selected', repositories_removed: [{ id: 1 }] } });
    expect((await current()).accessRevokedAt).toBeInstanceOf(Date);

    await handleGitHubWebhook({ deliveryId: 'd-4', event: 'installation_repositories', payload: { action: 'added', installation: { id: 501 }, repository_selection: 'all', repositories_added: [{ id: 1 }] } });
    expect((await current()).accessRevokedAt).toBeNull();
    expect((await db.gitHubConnection.findUniqueOrThrow({ where: { id: connectionId } })).repositorySelection).toBe('all');

    await handleGitHubWebhook({
      deliveryId: 'd-5',
      event: 'repository',
      payload: { action: 'renamed', installation: { id: 501 }, repository: { id: 1, name: 'ledger', full_name: 'acme/ledger', owner: { login: 'acme' }, html_url: 'https://github.com/acme/ledger', default_branch: 'main', private: true, language: 'Go' } },
    });
    expect(await current()).toMatchObject({ fullName: 'acme/ledger', name: 'ledger', primaryLanguage: 'Go', visibility: 'PRIVATE' });
  });

  it('ignores events for installations it does not know, and unknown event types', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    await connect(tenant);
    expect(await handleGitHubWebhook({ deliveryId: 'd-6', event: 'installation', payload: { action: 'deleted', installation: { id: 777 } } })).toBe('ignored');
    expect(await handleGitHubWebhook({ deliveryId: 'd-7', event: 'push', payload: { installation: { id: 501 } } })).toBe('ignored');
    expect(await handleGitHubWebhook({ deliveryId: 'd-8', event: 'ping', payload: 'not-an-object' })).toBe('ignored');
    expect(await db.gitHubConnection.count({ where: { status: 'ACTIVE' } })).toBe(1);
  });
});

describe('GitHub API client (HTTP stubbed)', () => {
  const config = () => githubConfig()!;
  const stubFetch = (handler: (url: string, init: RequestInit) => Response) => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return handler(url, init);
    });
    return calls;
  };
  const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' }, ...init });

  it('signs a short-lived RS256 app JWT with the configured private key', () => {
    const now = Date.UTC(2026, 0, 1);
    const [header, payload, signature] = createAppJwt(config(), now).split('.');
    expect(JSON.parse(Buffer.from(header!, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' });
    const claims = JSON.parse(Buffer.from(payload!, 'base64url').toString());
    expect(claims).toEqual({ iss: '123456', iat: now / 1000 - 60, exp: now / 1000 + 540 });
    const publicKey = createPublicKey(config().privateKey);
    expect(createVerify('RSA-SHA256').update(`${header}.${payload}`).verify(publicKey, Buffer.from(signature!, 'base64url'))).toBe(true);
  });

  it('lists installation repositories with GitHub page parameters and maps the fields', async () => {
    const calls = stubFetch(() =>
      json({
        total_count: 61,
        repositories: [
          { id: 11, name: 'api', full_name: 'acme/api', owner: { login: 'acme' }, description: ' Core API ', html_url: 'https://github.com/acme/api', default_branch: 'main', private: true, visibility: 'private', language: 'TypeScript', archived: false },
          { id: 12, name: 'site', full_name: 'acme/site', owner: { login: 'acme' }, description: null, html_url: 'https://github.com/acme/site', default_branch: 'gh-pages', private: false, visibility: 'public', language: null, archived: true },
        ],
      }),
    );

    const result = await createGitHubApi(config()).listInstallationRepositories('ghs_installation', { page: 3, perPage: 20 });

    expect(calls[0]!.url).toBe('https://api.github.com/installation/repositories?per_page=20&page=3');
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer ghs_installation');
    expect(result.totalCount).toBe(61);
    expect(result.repositories).toEqual([
      { id: '11', owner: 'acme', name: 'api', fullName: 'acme/api', description: 'Core API', htmlUrl: 'https://github.com/acme/api', defaultBranch: 'main', visibility: 'PRIVATE', primaryLanguage: 'TypeScript', archived: false },
      { id: '12', owner: 'acme', name: 'site', fullName: 'acme/site', description: null, htmlUrl: 'https://github.com/acme/site', defaultBranch: 'gh-pages', visibility: 'PUBLIC', primaryLanguage: null, archived: true },
    ]);
  });

  it('follows pagination when listing the installations of a user', async () => {
    const calls = stubFetch((url) => {
      const page = Number(new URL(url).searchParams.get('page'));
      const count = page === 1 ? 100 : 3;
      return json({ installations: Array.from({ length: count }, (_, i) => ({ id: page * 1000 + i, account: { id: 1, login: 'acme', type: 'Organization' }, repository_selection: 'all' })) });
    });
    const installations = await createGitHubApi(config()).listUserInstallations('ghu_user');
    expect(installations).toHaveLength(103);
    expect(calls.map((c) => new URL(c.url).searchParams.get('page'))).toEqual(['1', '2']);
  });

  it('recognizes primary and secondary rate limits and reads the reset time', async () => {
    const reset = Math.floor(Date.now() / 1000) + 900;
    stubFetch(() => json({ message: 'API rate limit exceeded' }, { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) } }));
    const primary = await createGitHubApi(config()).getRepository('ghs_x', '1').catch((e: unknown) => e);
    expect(primary).toMatchObject({ name: 'GitHubError', kind: 'rate_limited', status: 403 });
    expect((primary as GitHubError).resetAt?.getTime()).toBe(reset * 1000);

    stubFetch(() => json({ message: 'secondary rate limit' }, { status: 429, headers: { 'retry-after': '30' } }));
    const secondary = (await createGitHubApi(config()).getRepository('ghs_x', '1').catch((e: unknown) => e)) as GitHubError;
    expect(secondary.kind).toBe('rate_limited');
    expect(secondary.resetAt!.getTime() - Date.now()).toBeGreaterThan(25_000);

    expect(toAppError(primary)).toMatchObject({ code: 'UNAVAILABLE', params: { minutes: 15 } });
  });

  it('maps other failures without leaking the token or the response body', async () => {
    const kinds: Record<number, string> = { 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 500: 'unexpected' };
    for (const [status, kind] of Object.entries(kinds)) {
      stubFetch(() => json({ message: 'Bad credentials ghs_SECRET_in_body' }, { status: Number(status) }));
      const error = (await createGitHubApi(config()).getRepository('ghs_SECRET_token', '1').catch((e: unknown) => e)) as GitHubError;
      expect(error.kind).toBe(kind);
      expect(`${error.message} ${error.stack} ${JSON.stringify(error)}`).not.toContain('ghs_SECRET');
    }

    vi.stubGlobal('fetch', async () => {
      throw new Error('socket hang up while sending Authorization: Bearer ghs_SECRET_token');
    });
    const network = (await createGitHubApi(config()).getRepository('ghs_SECRET_token', '1').catch((e: unknown) => e)) as GitHubError;
    expect(network.kind).toBe('network');
    expect(`${network.message} ${String(network.cause)}`).not.toContain('ghs_SECRET');
  });

  it('exchanges the OAuth code without putting the client secret in the URL', async () => {
    const calls = stubFetch(() => json({ access_token: 'ghu_abc', token_type: 'bearer' }));
    await expect(createGitHubApi(config()).exchangeUserCode('the-code')).resolves.toBe('ghu_abc');
    expect(calls[0]!.url).toBe('https://github.com/login/oauth/access_token');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ client_id: 'Iv1.testclientid', client_secret: 'test-client-secret', code: 'the-code' });

    stubFetch(() => json({ error: 'bad_verification_code' }));
    await expect(createGitHubApi(config()).exchangeUserCode('expired')).rejects.toMatchObject({ kind: 'unauthorized' });
  });

  it('only allows the mock adapter in the test environment', () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      expect(() => setGitHubApiForTests(new MockGitHub())).toThrow(/only available in tests/);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
