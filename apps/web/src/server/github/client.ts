import 'server-only';

import { createSign } from 'node:crypto';

import { unavailable } from '../errors';
import { githubConfig, type GitHubAppConfig } from './config';
import { GitHubError, type GitHubApi, type GitHubInstallation, type GitHubRepository } from './types';

const API = 'https://api.github.com';
const TIMEOUT_MS = 15_000;

type Json = Record<string, unknown>;

const text = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : fallback);

export function toInstallation(raw: Json): GitHubInstallation {
  const account = (raw.account ?? {}) as Json;
  return {
    id: text(raw.id),
    accountId: text(account.id),
    accountLogin: text(account.login ?? account.slug),
    accountType: text(account.type, 'User'),
    repositorySelection: raw.repository_selection === 'all' ? 'all' : 'selected',
    suspended: Boolean(raw.suspended_at),
  };
}

export function toRepository(raw: Json): GitHubRepository {
  const owner = (raw.owner ?? {}) as Json;
  const fullName = text(raw.full_name);
  const visibility = raw.visibility === 'public' ? 'PUBLIC' : raw.visibility === 'internal' ? 'INTERNAL' : raw.visibility === 'private' ? 'PRIVATE' : raw.private === false ? 'PUBLIC' : 'PRIVATE';
  return {
    id: text(raw.id),
    owner: text(owner.login, fullName.split('/')[0] ?? ''),
    name: text(raw.name, fullName.split('/')[1] ?? ''),
    fullName,
    description: typeof raw.description === 'string' && raw.description.trim() ? raw.description.trim().slice(0, 500) : null,
    htmlUrl: text(raw.html_url, `https://github.com/${fullName}`),
    defaultBranch: text(raw.default_branch, 'main'),
    visibility,
    primaryLanguage: typeof raw.language === 'string' && raw.language ? raw.language : null,
    archived: Boolean(raw.archived),
  };
}

function rateLimitReset(headers: Headers): Date | null {
  const retryAfter = Number(headers.get('retry-after'));
  if (Number.isFinite(retryAfter) && retryAfter > 0) return new Date(Date.now() + retryAfter * 1000);
  const reset = Number(headers.get('x-ratelimit-reset'));
  return Number.isFinite(reset) && reset > 0 ? new Date(reset * 1000) : null;
}

/** Maps a failed response to a typed error. The response body is not kept: it can echo request data. */
function errorFor(response: Response): GitHubError {
  const { status, headers } = response;
  const limited = status === 429 || (status === 403 && (headers.get('x-ratelimit-remaining') === '0' || headers.has('retry-after')));
  if (limited) return new GitHubError('rate_limited', status, rateLimitReset(headers));
  if (status === 401) return new GitHubError('unauthorized', status);
  if (status === 403) return new GitHubError('forbidden', status);
  if (status === 404 || status === 410) return new GitHubError('not_found', status);
  return new GitHubError('unexpected', status);
}

export type GitHubRequestInit = {
  method?: string;
  authorization?: string | undefined;
  body?: unknown;
  accept?: string;
  timeoutMs?: number;
  /** Aborts the request (and its response body) in addition to the timeout. */
  signal?: AbortSignal | undefined;
};

/** One request to GitHub with a timeout and typed errors. Throws `GitHubError`, never a raw fetch error. */
export async function githubRequest(url: string, init: GitHubRequestInit = {}): Promise<Response> {
  let response: Response;
  const timeout = AbortSignal.timeout(init.timeoutMs ?? TIMEOUT_MS);
  try {
    response = await fetch(url, {
      method: init.method ?? 'GET',
      headers: {
        accept: init.accept ?? 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'code-debt-radar',
        ...(init.authorization ? { authorization: init.authorization } : {}),
        ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: init.body === undefined ? null : JSON.stringify(init.body),
      signal: init.signal ? AbortSignal.any([timeout, init.signal]) : timeout,
      cache: 'no-store',
    });
  } catch {
    // The cause may contain the request (and its Authorization header): drop it.
    throw new GitHubError('network', null);
  }
  if (!response.ok) throw errorFor(response);
  return response;
}

const request = githubRequest;

export async function githubJson(response: Response): Promise<Json> {
  try {
    return (await response.json()) as Json;
  } catch {
    throw new GitHubError('unexpected', response.status);
  }
}

const json = githubJson;

const base64url = (input: string | Buffer) => Buffer.from(input).toString('base64url');

/** Short-lived (9 minute) JWT that authenticates as the GitHub App itself. */
export function createAppJwt(config: Pick<GitHubAppConfig, 'appId' | 'privateKey'>, now = Date.now()): string {
  const seconds = Math.floor(now / 1000);
  const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(JSON.stringify({ iat: seconds - 60, exp: seconds + 540, iss: config.appId }))}`;
  try {
    return `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(config.privateKey).toString('base64url')}`;
  } catch {
    // Do not surface key material or parser details.
    throw unavailable('The GitHub App private key on this deployment is not valid.');
  }
}

export function createGitHubApi(config: GitHubAppConfig): GitHubApi {
  const asApp = () => `Bearer ${createAppJwt(config)}`;

  return {
    async exchangeUserCode(code) {
      const response = await request('https://github.com/login/oauth/access_token', {
        method: 'POST',
        body: { client_id: config.clientId, client_secret: config.clientSecret, code },
      });
      const body = await json(response);
      if (typeof body.access_token !== 'string' || !body.access_token) throw new GitHubError('unauthorized', response.status);
      return body.access_token;
    },

    async listUserInstallations(userToken) {
      const installations: GitHubInstallation[] = [];
      for (let page = 1; page <= 10; page += 1) {
        const body = await json(await request(`${API}/user/installations?per_page=100&page=${page}`, { authorization: `Bearer ${userToken}` }));
        const items = Array.isArray(body.installations) ? (body.installations as Json[]) : [];
        installations.push(...items.map(toInstallation));
        if (items.length < 100) break;
      }
      return installations;
    },

    async getInstallation(installationId) {
      return toInstallation(await json(await request(`${API}/app/installations/${encodeURIComponent(installationId)}`, { authorization: asApp() })));
    },

    async createInstallationToken(installationId) {
      const response = await request(`${API}/app/installations/${encodeURIComponent(installationId)}/access_tokens`, { method: 'POST', authorization: asApp() });
      const body = await json(response);
      const expiresAt = new Date(text(body.expires_at));
      if (typeof body.token !== 'string' || !body.token || Number.isNaN(expiresAt.getTime())) throw new GitHubError('unexpected', response.status);
      return { token: body.token, expiresAt };
    },

    async listInstallationRepositories(token, { page, perPage }) {
      const body = await json(await request(`${API}/installation/repositories?per_page=${perPage}&page=${page}`, { authorization: `Bearer ${token}` }));
      const items = Array.isArray(body.repositories) ? (body.repositories as Json[]) : [];
      return { totalCount: typeof body.total_count === 'number' ? body.total_count : items.length, repositories: items.map(toRepository) };
    },

    async getRepository(token, repositoryId) {
      return toRepository(await json(await request(`${API}/repositories/${encodeURIComponent(repositoryId)}`, { authorization: `Bearer ${token}` })));
    },

    async deleteInstallation(installationId) {
      await request(`${API}/app/installations/${encodeURIComponent(installationId)}`, { method: 'DELETE', authorization: asApp() });
    },
  };
}

let override: GitHubApi | null = null;

/** Test seam. Refuses to run outside the test environment, so production always talks to GitHub. */
export function setGitHubApiForTests(api: GitHubApi | null): void {
  if (process.env.NODE_ENV !== 'test') throw new Error('setGitHubApiForTests is only available in tests.');
  override = api;
}

export function githubApi(): GitHubApi {
  if (override && process.env.NODE_ENV === 'test') return override;
  const config = githubConfig();
  if (!config) throw unavailable('The GitHub integration is not configured on this deployment.');
  return createGitHubApi(config);
}
