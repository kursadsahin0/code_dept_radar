import { z } from 'zod';

const serviceAccountSchema = z.object({
  type: z.literal('service_account'),
  project_id: z.string().min(1),
  private_key: z.string().min(1),
  client_email: z.string().min(1),
});

export type FirebaseServiceAccount = z.infer<typeof serviceAccountSchema>;

/**
 * Parses a Firebase service account given as raw JSON or base64-encoded JSON (what most secret
 * managers store as a single value). Throws a generic error so the key material is never echoed.
 */
export function parseServiceAccount(value: string): FirebaseServiceAccount {
  const trimmed = value.trim();
  const json = trimmed.startsWith('{') ? trimmed : Buffer.from(trimmed, 'base64').toString('utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON (raw or base64).');
  }
  const result = serviceAccountSchema.safeParse(parsed);
  if (!result.success) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not a Firebase service account key.');
  return result.data;
}
