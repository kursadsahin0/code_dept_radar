import 'server-only';

import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';

import { githubSource } from '../github/source';
import { GitHubError } from '../github/types';
import { isValidBranchName } from './branch';
import { AnalysisFailure, toAnalysisFailure } from './errors';
import type { RepositoryAccess } from './provider';

/*
 * Repository Fetcher. Source is fetched as one compressed archive of a pinned commit, streamed to a
 * private temporary file and read back as a stream. The archive is never unpacked: no repository
 * file is written to disk on its own, and nothing from the repository is executed, imported or
 * passed to a shell.
 */

const ARCHIVE_DIRECTORY = path.join(tmpdir(), 'cdr-analysis');
export type AnalysisTarget = { branch: string; commitSha: string };

/** Resolves the branch to analyze (the requested one, or the repository's default) to a commit. */
export async function resolveTarget(access: RepositoryAccess, requestedBranch: string | null, signal: AbortSignal): Promise<AnalysisTarget> {
  const source = githubSource();
  let branch = requestedBranch;
  if (!branch) {
    try {
      // Read from GitHub rather than trusted from the database: the default branch may have changed.
      branch = (await source.getRepository(access.token, access.ref, signal)).defaultBranch;
    } catch (error) {
      throw toAnalysisFailure(error, 'repository');
    }
  }
  if (!isValidBranchName(branch)) throw new AnalysisFailure('BRANCH_NOT_FOUND');
  try {
    return { branch, commitSha: await source.resolveCommit(access.token, access.ref, branch, signal) };
  } catch (error) {
    throw toAnalysisFailure(error, 'branch');
  }
}

/** Downloads the archive of a commit to a temporary file, refusing anything over `maxBytes`. */
export async function downloadArchive(access: RepositoryAccess, commitSha: string, maxBytes: number, signal: AbortSignal): Promise<string> {
  await mkdir(ARCHIVE_DIRECTORY, { recursive: true, mode: 0o700 });
  const file = path.join(ARCHIVE_DIRECTORY, `${randomUUID()}.tar.gz`);
  let received = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length;
      callback(received > maxBytes ? new AnalysisFailure('ARCHIVE_TOO_LARGE') : null, chunk);
    },
  });
  try {
    const body = await githubSource().downloadArchive(access.token, access.ref, commitSha, signal);
    await pipeline(Readable.from(body), limiter, createWriteStream(file, { mode: 0o600 }), { signal });
    return file;
  } catch (error) {
    await removeArchive(file);
    if (error instanceof AnalysisFailure) throw error;
    // A connection that drops mid-download surfaces as a stream error: retry it like any network failure.
    throw toAnalysisFailure(error instanceof GitHubError ? error : new GitHubError('network', null), 'archive');
  }
}

/** The downloaded archive as a stream of decompressed tar bytes. */
export function openArchive(file: string): AsyncIterable<Uint8Array> {
  const input = createReadStream(file);
  const gunzip = createGunzip();
  input.on('error', (error) => gunzip.destroy(error));
  gunzip.on('close', () => input.destroy());
  input.pipe(gunzip);
  return gunzip;
}

export async function removeArchive(file: string): Promise<void> {
  await rm(file, { force: true }).catch(() => undefined);
}

/** Deletes archives left behind by workers that were killed mid-analysis. */
export async function removeStaleArchives(olderThanMs: number): Promise<void> {
  const names = await readdir(ARCHIVE_DIRECTORY).catch(() => [] as string[]);
  for (const name of names) {
    if (!name.endsWith('.tar.gz')) continue;
    const file = path.join(ARCHIVE_DIRECTORY, name);
    const info = await stat(file).catch(() => null);
    if (info && Date.now() - info.mtimeMs > olderThanMs) await removeArchive(file);
  }
}
