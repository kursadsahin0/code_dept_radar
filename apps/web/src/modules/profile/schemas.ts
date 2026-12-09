import { z } from 'zod';

export const profileSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name.').max(80, 'Use at most 80 characters.'),
  image: z
    .string()
    .trim()
    .max(500, 'Use at most 500 characters.')
    .refine((v) => v === '' || /^https:\/\/\S+$/.test(v), 'Use an https:// image URL, or leave it empty.')
    .transform((v) => v || null),
});

export const deleteAccountSchema = z.object({
  confirmEmail: z.string().trim().min(1, 'Enter your account email address to confirm.').max(320),
});
