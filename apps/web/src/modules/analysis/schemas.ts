import { z } from 'zod';

import { isValidBranchName } from '@/server/analysis/branch';

export const startAnalysisSchema = z.object({
  /** Empty means: the project's configured branch, or the repository's default branch. */
  branch: z
    .string()
    .trim()
    .max(255, 'Use at most 255 characters.')
    .refine((value) => value === '' || isValidBranchName(value), 'Enter a valid branch name.')
    .transform((value) => value || null)
    .optional(),
});

export type StartAnalysisInput = z.input<typeof startAnalysisSchema>;

export const FILE_FILTERS = ['all', 'parsed', 'skipped', 'failed'] as const;
export type FileFilter = (typeof FILE_FILTERS)[number];

export const parseFileFilter = (value: unknown): FileFilter => (typeof value === 'string' && (FILE_FILTERS as readonly string[]).includes(value) ? (value as FileFilter) : 'all');
