/**
 * Vocabulary of the analysis engine: languages, skip reasons and limits.
 * This module has no dependencies, so UI code can import it without pulling in a parser.
 */

/** Languages the engine recognizes by file extension. `parser` is null when no parser is implemented. */
export const LANGUAGES = {
  javascript: { label: 'JavaScript', extensions: ['.js', '.jsx', '.mjs', '.cjs'], parser: 'javascript' },
  typescript: { label: 'TypeScript', extensions: ['.ts', '.tsx', '.mts', '.cts'], parser: 'typescript' },
  vue: { label: 'Vue', extensions: ['.vue'], parser: 'vue' },
  python: { label: 'Python', extensions: ['.py'], parser: null },
  java: { label: 'Java', extensions: ['.java'], parser: null },
  go: { label: 'Go', extensions: ['.go'], parser: null },
  php: { label: 'PHP', extensions: ['.php'], parser: null },
  ruby: { label: 'Ruby', extensions: ['.rb'], parser: null },
  csharp: { label: 'C#', extensions: ['.cs'], parser: null },
} as const satisfies Record<string, { label: string; extensions: readonly string[]; parser: string | null }>;

export type LanguageId = keyof typeof LANGUAGES;

export const LANGUAGE_IDS = Object.keys(LANGUAGES) as LanguageId[];

/** Languages with an implemented parser — the only ones that get AST metrics. */
export const PARSED_LANGUAGES = LANGUAGE_IDS.filter((id) => LANGUAGES[id].parser !== null);

export const isLanguageId = (value: unknown): value is LanguageId => typeof value === 'string' && value in LANGUAGES;

const EXTENSION_TO_LANGUAGE = new Map<string, LanguageId>(LANGUAGE_IDS.flatMap((id) => LANGUAGES[id].extensions.map((ext) => [ext, id] as const)));

/** Lower-cased extension including the dot, or '' when the file name has none. */
export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot).toLowerCase();
}

export function languageOfExtension(extension: string): LanguageId | null {
  return EXTENSION_TO_LANGUAGE.get(extension) ?? null;
}

/** Why a file was not analyzed. Every skipped file records exactly one reason. */
export const SKIP_REASONS = [
  'EXCLUDED_DIRECTORY',
  'GITIGNORED',
  'USER_IGNORED',
  'UNSUPPORTED_EXTENSION',
  'UNSUPPORTED_LANGUAGE',
  'CONTENT_MISMATCH',
  'TOO_LARGE',
  'EMPTY',
  'BINARY',
  'MINIFIED',
  'GENERATED',
  'SYMLINK',
  'UNSAFE_PATH',
  'FILE_LIMIT',
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export const SKIP_REASON_LABEL: Record<SkipReason, string> = {
  EXCLUDED_DIRECTORY: 'Excluded directory',
  GITIGNORED: 'Ignored by .gitignore',
  USER_IGNORED: 'Ignored by project settings',
  UNSUPPORTED_EXTENSION: 'Unsupported file type',
  UNSUPPORTED_LANGUAGE: 'No parser for this language',
  CONTENT_MISMATCH: 'Content does not match the file type',
  TOO_LARGE: 'Larger than the file size limit',
  EMPTY: 'Empty file',
  BINARY: 'Binary file',
  MINIFIED: 'Minified file',
  GENERATED: 'Generated file',
  SYMLINK: 'Symbolic link',
  UNSAFE_PATH: 'Unsafe file path',
  FILE_LIMIT: 'Over the file count limit',
};

/** Directories skipped by default, at any depth. Project settings can re-include one with `!name/`. */
export const DEFAULT_EXCLUDED_DIRECTORIES = ['node_modules', 'vendor', 'dist', 'build', 'coverage', '.git', '.next', '.nuxt', '.output', 'generated'] as const;

export type EngineLimits = {
  /** Files larger than this are skipped (TOO_LARGE). */
  maxFileBytes: number;
  /** At most this many files are parsed; the rest are skipped (FILE_LIMIT). */
  maxAnalyzedFiles: number;
  /** Compressed archive size limit; a larger archive fails the analysis. */
  maxArchiveBytes: number;
  /** Decompressed size limit (guards against decompression bombs). */
  maxExtractedBytes: number;
  /** Entry count limit of the archive. */
  maxArchiveEntries: number;
  /** At most this many skipped files are stored as rows; all of them are counted per reason. */
  maxRecordedSkips: number;
};

export const DEFAULT_LIMITS: EngineLimits = {
  maxFileBytes: 512 * 1024,
  maxAnalyzedFiles: 5_000,
  maxArchiveBytes: 200 * 1024 * 1024,
  maxExtractedBytes: 1024 * 1024 * 1024,
  maxArchiveEntries: 100_000,
  maxRecordedSkips: 10_000,
};

/** Longest path the engine accepts, in characters. */
export const MAX_PATH_LENGTH = 1024;
