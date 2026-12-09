export type GitHubInstallation = {
  id: string;
  accountId: string;
  accountLogin: string;
  /** "User" | "Organization" */
  accountType: string;
  repositorySelection: 'all' | 'selected';
  suspended: boolean;
};

export type GitHubRepository = {
  id: string;
  owner: string;
  name: string;
  fullName: string;
  description: string | null;
  htmlUrl: string;
  defaultBranch: string;
  visibility: 'PUBLIC' | 'PRIVATE' | 'INTERNAL';
  primaryLanguage: string | null;
  archived: boolean;
};

export type GitHubErrorKind = 'rate_limited' | 'unauthorized' | 'forbidden' | 'not_found' | 'network' | 'unexpected';

/** A failed GitHub call. Carries no token, request header or response body. */
export class GitHubError extends Error {
  constructor(
    public readonly kind: GitHubErrorKind,
    public readonly status: number | null,
    /** When the rate limit resets, if GitHub said so. */
    public readonly resetAt: Date | null = null,
  ) {
    super(`GitHub request failed (${kind}${status ? `, HTTP ${status}` : ''})`);
    this.name = 'GitHubError';
  }
}

/**
 * Everything the application asks of GitHub. The real implementation talks to api.github.com;
 * tests substitute a mock (see `setGitHubApiForTests`). Tokens are arguments and return values of
 * server code only — they are never serialized to the client.
 */
export interface GitHubApi {
  /** Exchanges the OAuth `code` from the installation callback for a short-lived user token. */
  exchangeUserCode(code: string): Promise<string>;
  /** Installations of this app the user can access — proves the user may link an installation. */
  listUserInstallations(userToken: string): Promise<GitHubInstallation[]>;
  getInstallation(installationId: string): Promise<GitHubInstallation>;
  createInstallationToken(installationId: string): Promise<{ token: string; expiresAt: Date }>;
  listInstallationRepositories(token: string, options: { page: number; perPage: number }): Promise<{ totalCount: number; repositories: GitHubRepository[] }>;
  getRepository(token: string, repositoryId: string): Promise<GitHubRepository>;
  /** Uninstalls the app from the account, revoking all access. */
  deleteInstallation(installationId: string): Promise<void>;
}
