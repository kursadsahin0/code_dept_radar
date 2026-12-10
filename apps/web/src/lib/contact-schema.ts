import { z } from 'zod';

export const CONTACT_TOPICS = [
  { value: 'general', label: 'General question' },
  { value: 'early-access', label: 'Early access' },
  { value: 'pricing', label: 'Pricing' },
  { value: 'feedback', label: 'Product feedback' },
  { value: 'privacy', label: 'Privacy request' },
] as const;

export type ContactTopic = (typeof CONTACT_TOPICS)[number]['value'];

const topicValues = CONTACT_TOPICS.map((t) => t.value) as [ContactTopic, ...ContactTopic[]];

/** Shared by the client form (instant feedback) and the server action (authoritative). */
export const contactSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name.').max(100, 'Use at most 100 characters.'),
  email: z.string().trim().max(254, 'Use at most 254 characters.').pipe(z.email('Enter a valid email address.')),
  subject: z.enum(topicValues, { error: 'Choose a subject.' }),
  message: z
    .string()
    .trim()
    .min(20, 'Write at least 20 characters so we can help.')
    .max(5000, 'Use at most 5,000 characters.'),
});

export type ContactInput = z.infer<typeof contactSchema>;
export type ContactField = keyof ContactInput;
export type ContactFieldErrors = Partial<Record<ContactField, string>>;

export function fieldErrors(error: z.ZodError): ContactFieldErrors {
  const out: ContactFieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === 'string' && !(key in out)) out[key as ContactField] = issue.message;
  }
  return out;
}

export type ContactState =
  | { status: 'idle' }
  | { status: 'invalid'; errors: ContactFieldErrors }
  /** Delivered to the configured endpoint. */
  | { status: 'sent' }
  /** No delivery endpoint configured — the message was NOT sent. */
  | { status: 'unavailable' }
  /** The endpoint was configured but delivery failed — the message was NOT sent. */
  | { status: 'failed' }
  /** Too many submissions from this client recently — the message was NOT sent. */
  | { status: 'limited' };
