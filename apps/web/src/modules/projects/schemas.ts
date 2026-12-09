import { z } from 'zod';

import { githubIdSchema } from '@/modules/github/schemas';
import { idSchema } from '@/modules/organizations/schemas';

const name = z.string().trim().min(2, 'Use at least 2 characters.').max(80, 'Use at most 80 characters.');

const description = z
  .string()
  .trim()
  .max(500, 'Use at most 500 characters.')
  .optional()
  .transform((v) => v || undefined);

const repositoryUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v === '' || /^https:\/\/[^\s/]+\/[^\s]+$/.test(v), 'Enter an https:// repository URL, e.g. https://github.com/owner/name')
  .optional()
  .transform((v) => (v ? v.replace(/\/+$/, '').replace(/\.git$/, '') : undefined));

/** A git branch name, or empty for "the repository's default branch". */
const analysisBranch = z
  .string()
  .trim()
  .max(200, 'Use at most 200 characters.')
  .refine((v) => v === '' || (/^[A-Za-z0-9._\/-]+$/.test(v) && !v.includes('..') && !v.startsWith('/') && !v.endsWith('/')), 'Enter a valid branch name.')
  .optional()
  .transform((v) => v || undefined);

/** One glob pattern per line, e.g. `node_modules/**`. */
const ignoredPaths = z
  .string()
  .max(5000, 'Use at most 50 patterns of up to 200 characters.')
  .optional()
  .transform((v) => [...new Set((v ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean))])
  .refine((lines) => lines.length <= 50 && lines.every((line) => line.length <= 200), 'Use at most 50 patterns of up to 200 characters.');

/** A repository picked from a GitHub connection. It is verified against GitHub before it is saved. */
export const githubRepositorySchema = z.object({ connectionId: idSchema, repositoryId: githubIdSchema });
export type GitHubRepositoryRef = z.output<typeof githubRepositorySchema>;

export const createProjectSchema = z.object({
  name,
  description,
  /** Reference only, used when no GitHub connection is available. Grants and verifies nothing. */
  repositoryUrl,
  githubRepository: githubRepositorySchema.optional(),
  analysisBranch,
  ignoredPaths,
});
export type CreateProjectInput = z.input<typeof createProjectSchema>;
export type CreateProjectData = z.output<typeof createProjectSchema>;

export const updateProjectSchema = z.object({ name, description });
export type UpdateProjectInput = z.input<typeof updateProjectSchema>;
export type UpdateProjectData = z.output<typeof updateProjectSchema>;

export const analysisSettingsSchema = z.object({ analysisBranch, ignoredPaths });
export type AnalysisSettingsInput = z.input<typeof analysisSettingsSchema>;
export type AnalysisSettingsData = z.output<typeof analysisSettingsSchema>;

export const PROJECT_SORTS = ['created', 'synced', 'name'] as const;
export const REPOSITORY_FILTERS = ['all', 'linked', 'unlinked'] as const;
export const STATUS_FILTERS = ['active', 'archived'] as const;
export type ProjectSort = (typeof PROJECT_SORTS)[number];
export type RepositoryFilter = (typeof REPOSITORY_FILTERS)[number];
export type StatusFilter = (typeof STATUS_FILTERS)[number];

/** Derives provider and owner/name from a repository URL. Metadata only — no access is granted or stored. */
export function parseRepositoryUrl(url: string): { provider: 'GITHUB' | 'GITLAB' | 'BITBUCKET' | 'OTHER'; fullName: string; owner: string; name: string } {
  const { hostname, pathname } = new URL(url);
  const path = pathname.replace(/^\/+/, '');
  const provider = hostname === 'github.com' ? 'GITHUB' : hostname === 'gitlab.com' ? 'GITLAB' : hostname === 'bitbucket.org' ? 'BITBUCKET' : 'OTHER';
  const separator = path.lastIndexOf('/');
  return {
    provider,
    fullName: provider === 'OTHER' ? `${hostname}/${path}` : path,
    owner: separator > 0 ? path.slice(0, separator) : '',
    name: separator > 0 ? path.slice(separator + 1) : path,
  };
}
