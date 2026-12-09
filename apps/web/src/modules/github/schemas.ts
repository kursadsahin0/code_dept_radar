import { z } from 'zod';

import { idSchema } from '@/modules/organizations/schemas';

export const listRepositoriesSchema = z.object({
  connectionId: idSchema,
  page: z.number().int().min(1).max(10_000).optional(),
  query: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => v || undefined),
});
export type ListRepositoriesInput = z.input<typeof listRepositoriesSchema>;

/** GitHub ids are numeric; anything else never reaches the API. */
export const githubIdSchema = z.string().regex(/^\d{1,20}$/, 'Choose a repository.');
