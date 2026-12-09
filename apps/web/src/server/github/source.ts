import 'server-only';

import { githubJson, githubRequest, toRepository } from './client';
import { repositoryPathSegments } from '@/lib/github-url';
import { GitHubError, type GitHubRepository } from './types';

const API = 'https://api.github.com';
/** The whole archive download, including the body. */
const ARCHIVE_TIMEOUT_MS = 5 * 60_000;
const FILE_TIMEOUT_MS = 15_000;

export type RepositoryRef = { owner: string; name: string };

/**
 * Read-only access to repository source on GitHub. `token` is an installation token for connected
 * repositories, or null for public repositories read anonymously. Nothing here writes to GitHub.
 */
export interface GitHubSource {
  getRepository(token: string | null, ref: RepositoryRef, signal?: AbortSignal): Promise<GitHubRepository>;
  /** Commit SHA a branch (or any ref) points at. */
  resolveCommit(token: string | null, ref: RepositoryRef, branch: string, signal?: AbortSignal): Promise<string>;
  /** The repository at a commit as a gzip-compressed tar stream. */
  downloadArchive(token: string | null, ref: RepositoryRef, commitSha: string, signal?: AbortSignal): Promise<AsyncIterable<Uint8Array>>;
  /**
   * One file at a commit. `null` when the file is larger than `maxBytes` (nothing more than
   * `maxBytes` is ever read). A missing file is a `not_found` GitHubError.
   */
  getFileContent(token: string | null, ref: RepositoryRef, commitSha: string, path: string, maxBytes: number, signal?: AbortSignal): Promise<Buffer | null>;
}

const NAME = /^[A-Za-z0-9._-]{1,100}$/;

function repositoryUrl(ref: RepositoryRef): string {
  // Names are validated, not just encoded: nothing but a GitHub repository path can be requested.
  if (!NAME.test(ref.owner) || !NAME.test(ref.name) || ref.owner.startsWith('.') || ref.name === '.' || ref.name === '..') throw new GitHubError('not_found', null);
  return `${API}/repos/${ref.owner}/${ref.name}`;
}

const authorization = (token: string | null) => (token ? `Bearer ${token}` : undefined);

export function createGitHubSource(): GitHubSource {
  return {
    async getRepository(token, ref, signal) {
      return toRepository(await githubJson(await githubRequest(repositoryUrl(ref), { authorization: authorization(token), signal })));
    },

    async resolveCommit(token, ref, branch, signal) {
      const response = await githubRequest(`${repositoryUrl(ref)}/commits/${encodeURIComponent(branch)}`, {
        authorization: authorization(token),
        accept: 'application/vnd.github.sha',
        signal,
      });
      const sha = (await response.text().catch(() => '')).trim();
      if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(sha)) throw new GitHubError('unexpected', response.status);
      return sha;
    },

    async downloadArchive(token, ref, commitSha, signal) {
      if (!/^[0-9a-f]{40,64}$/.test(commitSha)) throw new GitHubError('unexpected', null);
      // GitHub redirects to a short-lived download URL; fetch drops the Authorization header on that hop.
      const response = await githubRequest(`${repositoryUrl(ref)}/tarball/${commitSha}`, { authorization: authorization(token), timeoutMs: ARCHIVE_TIMEOUT_MS, signal });
      if (!response.body) throw new GitHubError('unexpected', response.status);
      return response.body as unknown as AsyncIterable<Uint8Array>;
    },

    async getFileContent(token, ref, commitSha, path, maxBytes, signal) {
      if (!/^[0-9a-f]{40,64}$/.test(commitSha)) throw new GitHubError('unexpected', null);
      const segments = repositoryPathSegments(path);
      if (!segments) throw new GitHubError('not_found', null);
      const url = `${repositoryUrl(ref)}/contents/${segments.map(encodeURIComponent).join('/')}?ref=${commitSha}`;
      const response = await githubRequest(url, { authorization: authorization(token), accept: 'application/vnd.github.raw+json', timeoutMs: FILE_TIMEOUT_MS, signal });
      const declared = Number(response.headers.get('content-length') ?? Number.NaN);
      if (Number.isFinite(declared) && declared > maxBytes) {
        await response.body?.cancel().catch(() => undefined);
        return null;
      }
      if (!response.body) throw new GitHubError('unexpected', response.status);
      const chunks: Uint8Array[] = [];
      let size = 0;
      const reader = response.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > maxBytes) {
            await reader.cancel().catch(() => undefined);
            return null;
          }
          chunks.push(value);
        }
      } catch {
        throw new GitHubError('network', null);
      }
      return Buffer.concat(chunks);
    },
  };
}

let override: GitHubSource | null = null;

/** Test seam. Refuses to run outside the test environment, so production always talks to GitHub. */
export function setGitHubSourceForTests(source: GitHubSource | null): void {
  if (process.env.NODE_ENV !== 'test') throw new Error('setGitHubSourceForTests is only available in tests.');
  override = source;
}

export function githubSource(): GitHubSource {
  return override && process.env.NODE_ENV === 'test' ? override : createGitHubSource();
}
