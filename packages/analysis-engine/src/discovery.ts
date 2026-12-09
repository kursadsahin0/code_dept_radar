import { IgnoreMatcher, parseIgnoreFile, parseIgnoreLine, type IgnoreRule, type IgnoreSource } from './ignore';
import { displayPath, safeRelativePath, stripArchiveRoot } from './paths';
import type { TarHeader } from './tar';
import { DEFAULT_EXCLUDED_DIRECTORIES, extensionOf, languageOfExtension, LANGUAGES, type EngineLimits, type LanguageId, type SkipReason } from './vocabulary';

/** A file or link found in the repository archive, before any decision is made about it. */
export type DiscoveredFile = {
  /** Repository-relative path, or a printable form of the raw path when it was rejected. */
  path: string;
  size: number;
  kind: 'file' | 'symlink';
  /** False when the archive path failed validation. */
  safe: boolean;
};

export type FileCandidate = { path: string; size: number; extension: string };

export type FilePlan =
  | { path: string; size: number; action: 'SKIP'; reason: SkipReason; language: LanguageId | null }
  | { path: string; size: number; action: 'READ'; language: LanguageId };

const IGNORE_SOURCE_REASON: Record<IgnoreSource, SkipReason> = {
  DEFAULT: 'EXCLUDED_DIRECTORY',
  GITIGNORE: 'GITIGNORED',
  USER: 'USER_IGNORED',
};

/** File names that mark build output or generated code, checked before reading content. */
const GENERATED_NAME = /(\.min\.(js|mjs|cjs)|[.-]bundle\.js|\.generated\.[a-z]+|\.g\.cs|\.designer\.cs|_pb2(_grpc)?\.py|\.pb\.go|_generated\.go|\.gen\.(ts|go))$/i;
const MINIFIED_NAME = /\.min\.(js|mjs|cjs)$/i;

/**
 * File Discovery: turns a raw archive header into a discovered file, or null for entries that are
 * not files (directories, the archive wrapper, device nodes).
 */
export function discoverEntry(header: TarHeader): DiscoveredFile | null {
  if (header.type !== 'file' && header.type !== 'symlink' && header.type !== 'hardlink') return null;
  const kind = header.type === 'file' ? 'file' : 'symlink';
  const safe = safeRelativePath(header.path);
  const inner = safe === null ? null : stripArchiveRoot(safe);
  if (safe !== null && inner === null) return null;
  if (inner === null) return { path: displayPath(header.path), size: header.size, kind, safe: false };
  return { path: inner, size: header.size, kind, safe: true };
}

/** True for `.gitignore` files worth reading during discovery. */
export function isGitignorePath(path: string): boolean {
  return path === '.gitignore' || path.endsWith('/.gitignore');
}

export type IgnoreInputs = {
  /** Contents of the repository's .gitignore files, keyed by their path. */
  gitignores: ReadonlyMap<string, string>;
  /** Patterns from the project settings, in .gitignore syntax. */
  userPatterns: readonly string[];
};

/**
 * Builds the ignore rules in precedence order (last match wins):
 * repository .gitignore files (root first), then the default excluded directories, then the
 * project's own patterns. So a repository cannot un-ignore `node_modules`, but project settings can.
 */
export function buildIgnoreMatcher(inputs: IgnoreInputs): IgnoreMatcher {
  const rules: IgnoreRule[] = [];
  const files = [...inputs.gitignores.entries()].sort(([a], [b]) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  for (const [path, content] of files) {
    const base = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    rules.push(...parseIgnoreFile(content, 'GITIGNORE', base));
  }
  for (const directory of DEFAULT_EXCLUDED_DIRECTORIES) {
    const rule = parseIgnoreLine(`${directory}/`, 'DEFAULT');
    if (rule) rules.push(rule);
  }
  for (const pattern of inputs.userPatterns) {
    const rule = parseIgnoreLine(pattern, 'USER');
    if (rule) rules.push(rule);
  }
  return new IgnoreMatcher(rules);
}

/**
 * File Filtering: decides which discovered files are worth reading at all. Everything it rejects
 * gets a reason. Files that pass are candidates for language detection.
 */
export function filterFiles(files: readonly DiscoveredFile[], matcher: IgnoreMatcher): { candidates: FileCandidate[]; skipped: FilePlan[] } {
  const candidates: FileCandidate[] = [];
  const skipped: FilePlan[] = [];
  const skip = (file: DiscoveredFile, reason: SkipReason) => skipped.push({ path: file.path, size: file.size, action: 'SKIP', reason, language: null });

  for (const file of files) {
    if (!file.safe) skip(file, 'UNSAFE_PATH');
    else if (file.kind === 'symlink') skip(file, 'SYMLINK');
    else {
      const ignoredBy = matcher.ignoredBy(file.path);
      if (ignoredBy) skip(file, IGNORE_SOURCE_REASON[ignoredBy]);
      else candidates.push({ path: file.path, size: file.size, extension: extensionOf(file.path) });
    }
  }
  return { candidates, skipped };
}

/**
 * Language Detection (by extension) and the remaining pre-read decisions: unknown extensions,
 * languages without a parser, size limits, generated file names and the file count limit.
 * Content-based checks happen later, when the file is read.
 */
export function planCandidates(candidates: readonly FileCandidate[], limits: Pick<EngineLimits, 'maxFileBytes' | 'maxAnalyzedFiles'>): FilePlan[] {
  const plans: FilePlan[] = [];
  let toParse = 0;
  // Stable order, so the files kept under the file limit are the same on every run.
  const ordered = [...candidates].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  for (const file of ordered) {
    const language = languageOfExtension(file.extension);
    const skip = (reason: SkipReason) => plans.push({ path: file.path, size: file.size, action: 'SKIP', reason, language });
    if (!language) skip('UNSUPPORTED_EXTENSION');
    else if (file.size === 0) skip('EMPTY');
    else if (file.size > limits.maxFileBytes) skip('TOO_LARGE');
    else if (MINIFIED_NAME.test(file.path)) skip('MINIFIED');
    else if (GENERATED_NAME.test(file.path)) skip('GENERATED');
    else if (LANGUAGES[language].parser !== null && toParse >= limits.maxAnalyzedFiles) skip('FILE_LIMIT');
    else {
      if (LANGUAGES[language].parser !== null) toParse += 1;
      plans.push({ path: file.path, size: file.size, action: 'READ', language });
    }
  }
  return plans;
}
