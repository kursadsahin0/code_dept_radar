import { gzipSync } from 'node:zlib';

import type { GitHubSource, RepositoryRef } from '@/server/github/source';
import { GitHubError, type GitHubRepository } from '@/server/github/types';
import { repo } from './github-mock';

const BLOCK = 512;

export type ArchiveEntry = { path: string; content?: string | Buffer; type?: 'file' | 'symlink' | 'directory'; linkTarget?: string };

function tarHeader(path: string, size: number, flag: string, linkTarget = ''): Buffer {
  if (Buffer.byteLength(path) > 100) throw new Error(`Test archive paths must fit the 100 byte name field: ${path}`);
  const block = Buffer.alloc(BLOCK);
  block.write(path, 0, 'utf8');
  block.write('0000644\0', 100, 'ascii');
  block.write('0000000\0', 108, 'ascii');
  block.write('0000000\0', 116, 'ascii');
  block.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 'ascii');
  block.write('00000000000\0', 136, 'ascii');
  block.write('        ', 148, 'ascii'); // the checksum is computed with its own field as spaces
  block.write(flag, 156, 'ascii');
  block.write(linkTarget, 157, 'utf8');
  block.write('ustar\0', 257, 'ascii');
  block.write('00', 263, 'ascii');
  let sum = 0;
  for (const byte of block) sum += byte;
  block.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
  return block;
}

/** An uncompressed tar stream. Paths are written exactly as given (no wrapper directory is added). */
export function tar(entries: readonly ArchiveEntry[]): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const type = entry.type ?? 'file';
    if (type !== 'file') {
      blocks.push(tarHeader(entry.path, 0, type === 'symlink' ? '2' : '5', entry.linkTarget));
      continue;
    }
    const content = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content ?? '', 'utf8');
    blocks.push(tarHeader(entry.path, content.length, '0'), content, Buffer.alloc((BLOCK - (content.length % BLOCK)) % BLOCK));
  }
  blocks.push(Buffer.alloc(BLOCK * 2));
  return Buffer.concat(blocks);
}

export const ARCHIVE_ROOT = 'acme-alpha-0123abc';

/** A repository archive the way GitHub serves it: gzip-compressed, wrapped in one top-level directory. */
export function repositoryArchive(entries: readonly ArchiveEntry[]): Buffer {
  return gzipSync(tar([{ path: `${ARCHIVE_ROOT}/`, type: 'directory' }, ...entries.map((entry) => ({ ...entry, path: `${ARCHIVE_ROOT}/${entry.path}` }))]));
}

export const COMMIT_SHA = '0123456789abcdef0123456789abcdef01234567';

type Method = keyof GitHubSource;

/** In-memory stand-in for repository source on GitHub (see `setGitHubSourceForTests`). */
export class FakeGitHubSource implements GitHubSource {
  repository: GitHubRepository = repo(1, { owner: 'acme', name: 'alpha', fullName: 'acme/alpha', defaultBranch: 'main' });
  archive: Buffer = repositoryArchive([{ path: 'src/index.ts', content: 'export const answer = 42;\n' }]);
  calls: { method: Method; token: string | null; ref: RepositoryRef; argument?: string }[] = [];
  /** Errors thrown by the next calls of a method, one per call, in order. */
  failures: Partial<Record<Method, unknown[]>> = {};
  /** Runs while the archive download is "in flight", before the first byte is delivered. */
  duringDownload: (() => Promise<void>) | null = null;
  /** Files served by `getFileContent`, by path. A path that is not here answers "not found". */
  files: Record<string, string | Buffer> = {};

  private step(method: Method, token: string | null, ref: RepositoryRef, argument?: string) {
    this.calls.push({ method, token, ref, ...(argument === undefined ? {} : { argument }) });
    const failure = this.failures[method]?.shift();
    if (failure) throw failure;
  }

  async getRepository(token: string | null, ref: RepositoryRef) {
    this.step('getRepository', token, ref);
    return this.repository;
  }

  async resolveCommit(token: string | null, ref: RepositoryRef, branch: string) {
    this.step('resolveCommit', token, ref, branch);
    return COMMIT_SHA;
  }

  async downloadArchive(token: string | null, ref: RepositoryRef, commitSha: string) {
    this.step('downloadArchive', token, ref, commitSha);
    await this.duringDownload?.();
    const archive = this.archive;
    return (async function* () {
      // Small chunks, so the reader has to assemble headers and content across chunk boundaries.
      for (let offset = 0; offset < archive.length; offset += 700) yield archive.subarray(offset, offset + 700);
    })();
  }

  async getFileContent(token: string | null, ref: RepositoryRef, commitSha: string, path: string, maxBytes: number) {
    this.step('getFileContent', token, ref, `${commitSha}:${path}`);
    const file = this.files[path];
    if (file === undefined) throw new GitHubError('not_found', 404);
    const content = Buffer.isBuffer(file) ? file : Buffer.from(file, 'utf8');
    return content.length > maxBytes ? null : content;
  }
}
