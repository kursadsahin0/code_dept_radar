import { describe, expect, it } from 'vitest';

import { parseServerEnv } from '@/server/env';

const base = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db', APP_URL: 'http://localhost:3100' };

describe('email delivery configuration', () => {
  it('is off without a provider, and never claims delivery', () => {
    expect(parseServerEnv(base).emailDeliveryConfigured).toBe(false);
  });

  it('accepts SMTP (Mailpit, a relay) with a sender address', () => {
    const env = parseServerEnv({ ...base, SMTP_URL: 'smtp://localhost:1025', EMAIL_FROM: 'Dev <dev@localhost>' });
    expect(env.emailDeliveryConfigured).toBe(true);
  });

  it('accepts Resend with a sender address', () => {
    const env = parseServerEnv({ ...base, RESEND_API_KEY: 're_test', EMAIL_FROM: 'Dev <dev@example.com>' });
    expect(env.emailDeliveryConfigured).toBe(true);
  });

  it('refuses a provider without a sender address', () => {
    expect(() => parseServerEnv({ ...base, SMTP_URL: 'smtp://localhost:1025' })).toThrow(/EMAIL_FROM is required/);
    expect(() => parseServerEnv({ ...base, RESEND_API_KEY: 're_test' })).toThrow(/EMAIL_FROM is required/);
  });

  it('refuses two providers at once and a sender without any provider', () => {
    expect(() => parseServerEnv({ ...base, SMTP_URL: 'smtp://localhost:1025', RESEND_API_KEY: 're_test', EMAIL_FROM: 'a@b.c' })).toThrow(/not both/);
    expect(() => parseServerEnv({ ...base, EMAIL_FROM: 'a@b.c' })).toThrow(/only then/);
  });

  it('treats an empty SMTP_URL as unset', () => {
    expect(parseServerEnv({ ...base, SMTP_URL: '  ' }).emailDeliveryConfigured).toBe(false);
  });

  it('defaults the sandbox to the development process mode', () => {
    const env = parseServerEnv(base);
    expect(env.SANDBOX_MODE).toBe('ipc');
    expect(env.SANDBOX_IMAGE).toBe('cdr-analysis-sandbox:latest');
    expect(parseServerEnv({ ...base, SANDBOX_MODE: 'container' }).SANDBOX_MODE).toBe('container');
    expect(() => parseServerEnv({ ...base, SANDBOX_MODE: 'host' })).toThrow();
  });
});
