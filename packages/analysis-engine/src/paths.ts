import { MAX_PATH_LENGTH } from './vocabulary';

/**
 * Validates a path taken from an archive and returns it as a clean repository-relative path
 * (`src/app/page.tsx`), or null when it is not safe to use.
 *
 * The engine never writes repository files to disk, so a hostile path cannot escape a directory —
 * but paths are stored and displayed, matched against ignore rules and used to pick a parser, so
 * anything that is not a plain relative path is rejected: absolute paths, `..` or `.` segments,
 * empty segments, backslashes, control characters (including NUL) and overlong paths.
 */
export function safeRelativePath(raw: string): string | null {
  if (raw.length === 0 || raw.length > MAX_PATH_LENGTH) return null;
  if (raw.startsWith('/') || raw.includes('\\') || /^[A-Za-z]:/.test(raw)) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  const path = raw.endsWith('/') ? raw.slice(0, -1) : raw;
  if (path.length === 0) return null;
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.' || segment === '..') return null;
  }
  return path;
}

/**
 * GitHub archives wrap the repository in one top-level directory (`owner-repo-sha/`).
 * Returns the path inside it, or null for the wrapper directory itself.
 */
export function stripArchiveRoot(path: string): string | null {
  const slash = path.indexOf('/');
  if (slash === -1) return null;
  const rest = path.slice(slash + 1);
  return rest.length > 0 ? rest : null;
}

/** A printable, bounded version of an untrusted path, for records about rejected entries. */
export function displayPath(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f]/g, '�').slice(0, 512);
}
