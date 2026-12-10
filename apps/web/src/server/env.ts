import 'server-only';

import { z } from 'zod';

/**
 * Server environment, validated once on first use (not at import time, so `next build` can
 * compile without production secrets). Never import this from client components.
 */
const optionalText = z.string().optional().transform((v) => v?.trim() || undefined);

/** Optional whole number within a range; empty means "use the default". */
const positiveInt = (min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((value, ctx) => {
      const text = value?.trim();
      if (!text) return undefined;
      const number = Number(text);
      if (!Number.isInteger(number) || number < min || number > max) {
        ctx.addIssue({ code: 'custom', message: `must be a whole number between ${min} and ${max}` });
        return z.NEVER;
      }
      return number;
    });

const GITHUB_APP_KEYS = ['GITHUB_APP_ID', 'GITHUB_APP_SLUG', 'GITHUB_APP_CLIENT_ID', 'GITHUB_APP_CLIENT_SECRET', 'GITHUB_APP_PRIVATE_KEY'] as const;

/** Decodes ENCRYPTION_KEY (base64, base64url or hex) and returns it only if it is exactly 32 bytes. */
export function decodeEncryptionKey(value: string): Buffer | null {
  const key = /^[0-9a-fA-F]{64}$/.test(value) ? Buffer.from(value, 'hex') : Buffer.from(value, 'base64');
  return key.length === 32 ? key : null;
}

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z
      .string()
      .min(1, 'DATABASE_URL is required')
      .refine((v) => /^postgres(ql)?:\/\//.test(v), 'DATABASE_URL must be a postgresql:// URL'),
    APP_URL: z.url({ protocol: /^https?$/, error: 'APP_URL must be an http(s) URL' }),
    // Firebase Admin service account JSON (path on disk). Used only to verify Google sign-in ID tokens.
    FIREBASE_SERVICE_ACCOUNT_PATH: optionalText,
    // The same key as raw or base64 JSON, for hosts that store secrets as values (preferred in production).
    FIREBASE_SERVICE_ACCOUNT_JSON: optionalText,
    // Set to true only when a reverse proxy overwrites X-Forwarded-For with the real client address.
    // undefined = not set (refused in production); true/false = explicit choice.
    TRUST_PROXY_HEADERS: z
      .enum(['true', 'false', ''])
      .optional()
      .transform((v) => (v === undefined || v === '' ? undefined : v === 'true')),
    RESEND_API_KEY: z.string().optional().transform((v) => v?.trim() || undefined),
    // Analysis sandbox: 'ipc' for development and tests, 'container' in production (docker/scanner.Dockerfile).
    SANDBOX_MODE: z.enum(['ipc', 'stdio', 'container']).optional().transform((v) => v ?? 'ipc'),
    SANDBOX_IMAGE: z.string().optional().transform((v) => v?.trim() || 'cdr-analysis-sandbox:latest'),
    // SMTP for local catchers such as Mailpit (smtp://user:pass@host:port). Use this or RESEND_API_KEY, not both.
    SMTP_URL: z.string().optional().transform((v) => v?.trim() || undefined),
    EMAIL_FROM: z.string().optional().transform((v) => v?.trim() || undefined),
    // GitHub App (optional as a group). See docs/GITHUB_INTEGRATION.md.
    GITHUB_APP_ID: optionalText,
    GITHUB_APP_SLUG: optionalText,
    GITHUB_APP_CLIENT_ID: optionalText,
    GITHUB_APP_CLIENT_SECRET: optionalText,
    GITHUB_APP_PRIVATE_KEY: optionalText,
    GITHUB_WEBHOOK_SECRET: optionalText,
    // 32-byte key (base64 or hex) for encrypting stored access tokens.
    ENCRYPTION_KEY: optionalText,
    // Analysis worker limits (all optional). See docs/WORKER_SETUP.md.
    ANALYSIS_WORKER_CONCURRENCY: positiveInt(1, 16),
    ANALYSIS_TIMEOUT_SECONDS: positiveInt(10, 3600),
    ANALYSIS_MAX_ATTEMPTS: positiveInt(1, 10),
    ANALYSIS_MAX_FILE_KB: positiveInt(1, 10_240),
    ANALYSIS_MAX_FILES: positiveInt(1, 100_000),
    ANALYSIS_MAX_ARCHIVE_MB: positiveInt(1, 2_048),
    // Reports (all optional in development). See docs/P11_REPORTS_EXPORT.md.
    REPORT_STORAGE_DRIVER: z.enum(['local', 's3', '']).optional().transform((v) => v || undefined),
    REPORT_STORAGE_DIR: optionalText,
    REPORT_S3_ENDPOINT: optionalText,
    REPORT_S3_REGION: optionalText,
    REPORT_S3_BUCKET: optionalText,
    REPORT_S3_ACCESS_KEY_ID: optionalText,
    REPORT_S3_SECRET_ACCESS_KEY: optionalText,
    REPORT_S3_FORCE_PATH_STYLE: z.enum(['true', 'false', '']).optional().transform((v) => v || undefined),
    REPORT_RETENTION_DAYS: positiveInt(1, 3650),
    REPORT_TIMEOUT_SECONDS: positiveInt(10, 3600),
    REPORT_MAX_ATTEMPTS: positiveInt(1, 10),
    REPORT_INLINE_RUNNER: z.enum(['true', 'false', '']).optional().transform((v) => v || undefined),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.FIREBASE_SERVICE_ACCOUNT_JSON && !env.FIREBASE_SERVICE_ACCOUNT_PATH) {
      ctx.addIssue({ code: 'custom', path: ['FIREBASE_SERVICE_ACCOUNT_JSON'], message: 'Set FIREBASE_SERVICE_ACCOUNT_JSON in production (Google sign-in)' });
    }
    if (env.NODE_ENV === 'production' && env.TRUST_PROXY_HEADERS === undefined) {
      ctx.addIssue({ code: 'custom', path: ['TRUST_PROXY_HEADERS'], message: 'Set TRUST_PROXY_HEADERS=true in production only when the proxy overwrites X-Forwarded-For; otherwise sign-in rate limits cannot tell clients apart' });
    }
    // https is mandatory in production; plain http is tolerated only for a local `next start`.
    const isLocal = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(env.APP_URL);
    if (env.NODE_ENV === 'production' && !env.APP_URL.startsWith('https://') && !isLocal) {
      ctx.addIssue({ code: 'custom', path: ['APP_URL'], message: 'APP_URL must use https:// in production' });
    }
    const providers = Number(Boolean(env.RESEND_API_KEY)) + Number(Boolean(env.SMTP_URL));
    if (providers > 1) {
      ctx.addIssue({ code: 'custom', path: ['SMTP_URL'], message: 'Set either RESEND_API_KEY or SMTP_URL, not both' });
    }
    if ((providers > 0) !== Boolean(env.EMAIL_FROM)) {
      ctx.addIssue({ code: 'custom', path: ['EMAIL_FROM'], message: 'EMAIL_FROM is required with RESEND_API_KEY or SMTP_URL, and only then' });
    }
    if (env.ENCRYPTION_KEY && !decodeEncryptionKey(env.ENCRYPTION_KEY)) {
      ctx.addIssue({ code: 'custom', path: ['ENCRYPTION_KEY'], message: 'ENCRYPTION_KEY must be 32 bytes, base64 or hex encoded (openssl rand -base64 32)' });
    }
    if (env.REPORT_STORAGE_DRIVER === 's3') {
      for (const key of ['REPORT_S3_REGION', 'REPORT_S3_BUCKET', 'REPORT_S3_ACCESS_KEY_ID', 'REPORT_S3_SECRET_ACCESS_KEY'] as const) {
        if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: `${key} is required when REPORT_STORAGE_DRIVER is s3` });
      }
      if (env.REPORT_S3_ENDPOINT && !/^https?:\/\//.test(env.REPORT_S3_ENDPOINT)) ctx.addIssue({ code: 'custom', path: ['REPORT_S3_ENDPOINT'], message: 'REPORT_S3_ENDPOINT must be an http(s) URL' });
    }
    const githubSet = GITHUB_APP_KEYS.filter((key) => env[key]);
    if (githubSet.length > 0 || env.GITHUB_WEBHOOK_SECRET) {
      for (const key of GITHUB_APP_KEYS) {
        if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: `${key} is required when the GitHub App is configured` });
      }
      // Fail closed: access tokens are never stored without encryption.
      if (!env.ENCRYPTION_KEY) {
        ctx.addIssue({ code: 'custom', path: ['ENCRYPTION_KEY'], message: 'ENCRYPTION_KEY is required when the GitHub App is configured' });
      }
      if (env.GITHUB_APP_ID && !/^\d+$/.test(env.GITHUB_APP_ID)) {
        ctx.addIssue({ code: 'custom', path: ['GITHUB_APP_ID'], message: 'GITHUB_APP_ID must be the numeric App ID' });
      }
      if (env.GITHUB_APP_SLUG && !/^[a-z0-9-]+$/i.test(env.GITHUB_APP_SLUG)) {
        ctx.addIssue({ code: 'custom', path: ['GITHUB_APP_SLUG'], message: 'GITHUB_APP_SLUG must be the app name from its public URL (github.com/apps/<slug>)' });
      }
      if (env.NODE_ENV === 'production' && !env.GITHUB_WEBHOOK_SECRET) {
        ctx.addIssue({ code: 'custom', path: ['GITHUB_WEBHOOK_SECRET'], message: 'GITHUB_WEBHOOK_SECRET is required in production when the GitHub App is configured' });
      }
    }
  });

export type ServerEnv = z.infer<typeof schema> & {
  emailDeliveryConfigured: boolean;
  githubAppConfigured: boolean;
};

/** Validates an environment. Throws with variable names and rules only — never values. */
export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.') || 'env'}: ${i.message}`).join('\n');
    throw new Error(`Invalid server environment:\n${problems}\nSee .env.example.`);
  }
  const emailDeliveryConfigured = Boolean(parsed.data.EMAIL_FROM && (parsed.data.RESEND_API_KEY || parsed.data.SMTP_URL));
  return {
    ...parsed.data,
    emailDeliveryConfigured,
    githubAppConfigured: GITHUB_APP_KEYS.every((key) => Boolean(parsed.data[key])),
  };
}

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}
