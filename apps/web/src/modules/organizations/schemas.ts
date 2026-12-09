import { z } from 'zod';

export const ORG_ROLES = ['OWNER', 'ADMIN', 'MEMBER'] as const;

export const organizationNameSchema = z.string().trim().min(2, 'Use at least 2 characters.').max(60, 'Use at most 60 characters.');

export const inviteMemberSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.')),
  role: z.enum(ORG_ROLES, { error: 'Choose a role.' }),
});

export const idSchema = z.string().min(1).max(64);
