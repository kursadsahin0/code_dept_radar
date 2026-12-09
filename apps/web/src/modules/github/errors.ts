import { AppError, unavailable } from '@/server/errors';
import { GitHubError, type GitHubErrorKind } from '@/server/github/types';

/** Why the last synchronization failed. Stored on the repository; shown through `SYNC_ERROR_MESSAGE`. */
export type SyncErrorCode = GitHubErrorKind | 'connection_inactive';

export const SYNC_ERROR_MESSAGE: Record<SyncErrorCode, string> = {
  rate_limited: 'GitHub rate limit reached. Try again in a few minutes.',
  unauthorized: 'GitHub rejected the request. Reconnect GitHub in Settings → Integrations.',
  forbidden: 'GitHub denied access to this repository. Check the repository access of the GitHub App.',
  not_found: 'GitHub could not find this repository. It was deleted or the GitHub App no longer has access to it.',
  network: 'Could not reach GitHub. Check the connection and try again.',
  unexpected: 'GitHub returned an unexpected response. Try again later.',
  connection_inactive: 'The GitHub connection for this repository is not active. Reconnect GitHub in Settings → Integrations.',
};

export const isSyncErrorCode = (value: string | null | undefined): value is SyncErrorCode => Boolean(value && value in SYNC_ERROR_MESSAGE);

/** Turns a GitHub failure into a user-safe application error. Other errors pass through unchanged. */
export function toAppError(error: unknown): unknown {
  if (!(error instanceof GitHubError)) return error;
  if (error.kind === 'rate_limited' && error.resetAt) {
    const minutes = Math.max(1, Math.ceil((error.resetAt.getTime() - Date.now()) / 60_000));
    return unavailable('GitHub rate limit reached. Try again in about {minutes} min.', { minutes });
  }
  const code = error.kind === 'not_found' ? 'NOT_FOUND' : error.kind === 'unauthorized' || error.kind === 'forbidden' ? 'FORBIDDEN' : 'UNAVAILABLE';
  return new AppError(code, SYNC_ERROR_MESSAGE[error.kind]);
}
