/*
 * Paths and links into a GitHub repository. Everything here validates its input instead of
 * trusting it: a file path recorded by an analysis is still data that came out of a repository.
 */

const NAME = /^[A-Za-z0-9._-]{1,100}$/;
const SHA = /^[0-9a-f]{40,64}$/;
const MAX_PATH_LENGTH = 1024;

/**
 * Segments of a path inside a repository, or null when it is not one: absolute paths, `.` and
 * `..` segments, backslashes and control characters are refused, so a path can never leave the
 * repository or change the URL it is placed in.
 */
export function repositoryPathSegments(path: string): string[] | null {
  if (path.length === 0 || path.length > MAX_PATH_LENGTH) return null;
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return null;
  const segments = path.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return null;
  return segments;
}

/** `owner/name` of a GitHub repository, or null when the text is not a valid repository name. */
export function parseRepositoryFullName(fullName: string | null | undefined): { owner: string; name: string } | null {
  if (!fullName) return null;
  const parts = fullName.split('/');
  const [owner, name] = parts;
  if (parts.length !== 2 || !owner || !name) return null;
  if (!NAME.test(owner) || !NAME.test(name) || owner.startsWith('.') || name === '.' || name === '..') return null;
  return { owner, name };
}

/**
 * Link to a file at a commit on github.com, with the given lines selected. Null when any part is
 * not valid. The commit SHA pins the link to the code the analysis read, not to a moving branch.
 */
export function githubBlobUrl(input: { repository: string | null | undefined; commitSha: string | null | undefined; path: string; startLine?: number | null; endLine?: number | null }): string | null {
  const repository = parseRepositoryFullName(input.repository);
  const segments = repositoryPathSegments(input.path);
  if (!repository || !segments || !input.commitSha || !SHA.test(input.commitSha)) return null;
  const line = (value: number | null | undefined) => (typeof value === 'number' && Number.isInteger(value) && value > 0 && value < 10_000_000 ? value : null);
  const start = line(input.startLine);
  const end = line(input.endLine);
  const anchor = start === null ? '' : end !== null && end > start ? `#L${start}-L${end}` : `#L${start}`;
  return `https://github.com/${repository.owner}/${repository.name}/blob/${input.commitSha}/${segments.map(encodeURIComponent).join('/')}${anchor}`;
}
