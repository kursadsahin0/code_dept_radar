import { GitHubError, type GitHubApi, type GitHubInstallation, type GitHubRepository } from '@/server/github/types';

export const repo = (id: number, overrides: Partial<GitHubRepository> = {}): GitHubRepository => ({
  id: String(id),
  owner: 'acme',
  name: `repo-${id}`,
  fullName: `acme/repo-${id}`,
  description: `Repository ${id}`,
  htmlUrl: `https://github.com/acme/repo-${id}`,
  defaultBranch: 'main',
  visibility: id % 2 === 0 ? 'PRIVATE' : 'PUBLIC',
  primaryLanguage: 'TypeScript',
  archived: false,
  ...overrides,
});

export const installation = (id: string, overrides: Partial<GitHubInstallation> = {}): GitHubInstallation => ({
  id,
  accountId: '9001',
  accountLogin: 'acme',
  accountType: 'Organization',
  repositorySelection: 'selected',
  suspended: false,
  ...overrides,
});

/** In-memory stand-in for GitHub, used only by tests (see `setGitHubApiForTests`). */
export class MockGitHub implements GitHubApi {
  /** Installations the "signed-in GitHub user" can access, by OAuth code. */
  userInstallations = new Map<string, GitHubInstallation[]>();
  repositories: GitHubRepository[] = [];
  deletedInstallations: string[] = [];
  calls: string[] = [];
  tokensIssued = 0;
  /** Throw this on the next call of the named method (once). */
  failNext: Partial<Record<keyof GitHubApi, GitHubError>> = {};

  private step(method: keyof GitHubApi) {
    this.calls.push(method);
    const failure = this.failNext[method];
    if (failure) {
      delete this.failNext[method];
      throw failure;
    }
  }

  async exchangeUserCode(code: string) {
    this.step('exchangeUserCode');
    if (!this.userInstallations.has(code)) throw new GitHubError('unauthorized', 200);
    return `ghu_usertoken_${code}`;
  }

  async listUserInstallations(userToken: string) {
    this.step('listUserInstallations');
    return this.userInstallations.get(userToken.replace('ghu_usertoken_', '')) ?? [];
  }

  async getInstallation(installationId: string) {
    this.step('getInstallation');
    return installation(installationId);
  }

  async createInstallationToken(installationId: string) {
    this.step('createInstallationToken');
    this.tokensIssued += 1;
    return { token: `ghs_SECRET_installation_${installationId}_${this.tokensIssued}`, expiresAt: new Date(Date.now() + 60 * 60_000) };
  }

  async listInstallationRepositories(_token: string, { page, perPage }: { page: number; perPage: number }) {
    this.step('listInstallationRepositories');
    return { totalCount: this.repositories.length, repositories: this.repositories.slice((page - 1) * perPage, page * perPage) };
  }

  async getRepository(_token: string, repositoryId: string) {
    this.step('getRepository');
    const found = this.repositories.find((r) => r.id === repositoryId);
    if (!found) throw new GitHubError('not_found', 404);
    return found;
  }

  async deleteInstallation(installationId: string) {
    this.step('deleteInstallation');
    this.deletedInstallations.push(installationId);
  }
}
