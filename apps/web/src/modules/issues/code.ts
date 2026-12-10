import 'server-only';

import { highlightLines, isLanguageId, type HighlightLine } from '@cdr/analysis-engine';

import { githubBlobUrl } from '@/lib/github-url';
import { AnalysisFailure } from '@/server/analysis/errors';
import { resolveRepositoryAccess } from '@/server/analysis/provider';
import { assertCan, type TenantContext } from '@/server/authz/context';
import { db } from '@/server/db';
import { notFound } from '@/server/errors';
import { githubSource } from '@/server/github/source';
import { GitHubError } from '@/server/github/types';
import { tenantService } from '@/server/tenant-scope';

/*
 * Source code around an issue (docs/CODE_VIEWER.md).
 *
 * Analyses store metrics and findings, never file content. The code shown with an issue is read
 * again from the repository — at the exact commit the analysis read — through the organization's
 * own repository access. The issue is looked up inside the caller's organization first, so the
 * content of a private repository can only reach members of the organization that connected it.
 *
 * When the file cannot be read, the answer says why. Nothing is ever shown in its place.
 */

/** Lines shown before and after the issue. */
export const CODE_CONTEXT_LINES = 8;
/** Most lines returned for one issue; a longer range is cut off after this many. */
export const MAX_CODE_LINES = 160;
/** Files above this size are not fetched in full. */
export const MAX_CODE_FILE_BYTES = 512 * 1024;

export const CODE_UNAVAILABLE_MESSAGE = {
  NO_COMMIT: 'This analysis did not record the commit it read, so its code cannot be shown.',
  REPOSITORY_UNAVAILABLE: 'The repository is no longer linked to this project, so its code cannot be shown.',
  ACCESS_REVOKED: 'Code Debt Radar no longer has access to this repository.',
  FILE_NOT_FOUND: 'This file was not found in the repository at the analyzed commit.',
  FILE_TOO_LARGE: 'This file is too large to show here.',
  BINARY_FILE: 'This file is not text and cannot be shown.',
  LINE_OUT_OF_RANGE: 'The file is shorter than the line this issue points at.',
  RATE_LIMITED: 'GitHub is limiting requests right now. Try again in a few minutes.',
  PROVIDER_UNAVAILABLE: 'The code could not be loaded from GitHub. Try again.',
} as const;
export type CodeUnavailableReason = keyof typeof CODE_UNAVAILABLE_MESSAGE;

type Location = { filePath: string; startLine: number; endLine: number; commitSha: string | null; repository: string | null; githubUrl: string | null };
export type IssueCode =
  | (Location & { available: true; language: string | null; highlighted: boolean; from: number; to: number; totalLines: number; truncated: boolean; lines: HighlightLine[] })
  | (Location & { available: false; reason: CodeUnavailableReason; message: string });

const PROVIDER_REASON: Partial<Record<string, CodeUnavailableReason>> = { REPOSITORY_MISSING: 'REPOSITORY_UNAVAILABLE', UNSUPPORTED_PROVIDER: 'REPOSITORY_UNAVAILABLE', CONNECTION_INACTIVE: 'ACCESS_REVOKED' };

function reasonOf(error: unknown): CodeUnavailableReason | null {
  if (error instanceof AnalysisFailure) return PROVIDER_REASON[error.code] ?? 'PROVIDER_UNAVAILABLE';
  if (error instanceof GitHubError) {
    if (error.kind === 'not_found') return 'FILE_NOT_FOUND';
    if (error.kind === 'rate_limited') return 'RATE_LIMITED';
    if (error.kind === 'unauthorized' || error.kind === 'forbidden') return 'ACCESS_REVOKED';
    return 'PROVIDER_UNAVAILABLE';
  }
  return null;
}

/** The lines of an issue with their surroundings, as classified text segments. */
export const getIssueCode = tenantService(
async function getIssueCode(ctx: TenantContext, issueId: string): Promise<IssueCode> {
  assertCan(ctx, 'project:read');
  const issue = await db.analysisIssue.findFirst({
    where: { id: issueId, organizationId: ctx.organizationId },
    select: { filePath: true, language: true, startLine: true, endLine: true, analysis: { select: { organizationId: true, repositoryId: true, repositoryFullName: true, commitSha: true } } },
  });
  if (!issue) throw notFound('Issue not found.');

  const { analysis } = issue;
  const startLine = Math.max(1, issue.startLine);
  const endLine = Math.max(startLine, issue.endLine ?? startLine);
  const location: Location = {
    filePath: issue.filePath,
    startLine,
    endLine,
    commitSha: analysis.commitSha,
    repository: analysis.repositoryFullName,
    githubUrl: githubBlobUrl({ repository: analysis.repositoryFullName, commitSha: analysis.commitSha, path: issue.filePath, startLine, endLine }),
  };
  const unavailable = (reason: CodeUnavailableReason): IssueCode => ({ ...location, available: false, reason, message: CODE_UNAVAILABLE_MESSAGE[reason] });
  if (!analysis.commitSha) return unavailable('NO_COMMIT');

  let content: Buffer | null;
  try {
    const access = await resolveRepositoryAccess({ organizationId: ctx.organizationId, repositoryId: analysis.repositoryId });
    content = await githubSource().getFileContent(access.token, access.ref, analysis.commitSha, issue.filePath, MAX_CODE_FILE_BYTES);
  } catch (error) {
    const reason = reasonOf(error);
    if (!reason) throw error;
    return unavailable(reason);
  }
  if (content === null) return unavailable('FILE_TOO_LARGE');
  if (content.includes(0)) return unavailable('BINARY_FILE');

  const text = new TextDecoder('utf-8').decode(content);
  const from = Math.max(1, startLine - CODE_CONTEXT_LINES);
  const wanted = endLine + CODE_CONTEXT_LINES;
  const to = Math.min(wanted, from + MAX_CODE_LINES - 1);
  const language = isLanguageId(issue.language) ? issue.language : null;
  const result = highlightLines({ path: issue.filePath, language, text, from, to });
  if (startLine > result.totalLines) return unavailable('LINE_OUT_OF_RANGE');
  const last = result.lines[result.lines.length - 1]?.number ?? from;
  return { ...location, available: true, language, highlighted: result.highlighted, from: result.lines[0]?.number ?? from, to: last, totalLines: result.totalLines, truncated: last < Math.min(wanted, result.totalLines), lines: result.lines };
}
);
