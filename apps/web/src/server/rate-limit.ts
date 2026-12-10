import 'server-only';

import { db } from './db';
import { rateLimited } from './errors';

const CLEANUP_PROBABILITY = 0.05;
const RETENTION_MS = 24 * 60 * 60 * 1000;

/**
 * Fixed-window request counter stored in PostgreSQL (`rate_limits`), so limits hold across server
 * instances. Returns false once `max` requests were made for `name` + `key` in the current window.
 */
export async function consumeRateLimit(name: string, key: string, max: number, windowMs: number, now = Date.now()): Promise<boolean> {
  const bucket = Math.floor(now / windowMs);
  const id = `${name}:${key}:${bucket}`;
  const row = await db.rateLimit.upsert({
    where: { key: id },
    create: { key: id, count: 1, lastRequest: BigInt(now) },
    update: { count: { increment: 1 }, lastRequest: BigInt(now) },
  });
  if (Math.random() < CLEANUP_PROBABILITY) {
    await db.rateLimit.deleteMany({ where: { lastRequest: { lt: BigInt(now - RETENTION_MS) } } });
  }
  return row.count <= max;
}

/** Throws RATE_LIMITED once `max` actions were taken for `name` + `key` in the window. */
export async function enforceRateLimit(name: string, key: string, max: number, windowMs: number): Promise<void> {
  if (!(await consumeRateLimit(name, key, max, windowMs))) throw rateLimited();
}

const HOUR = 60 * 60 * 1000;
const TEN_MINUTES = 10 * 60 * 1000;

/** Per-user limits for actions that send email, create work for the server or change data in bulk. */
export const LIMITS = {
  invitation: { max: 20, windowMs: HOUR },
  reportCreate: { max: 30, windowMs: HOUR },
  reportRetry: { max: 30, windowMs: HOUR },
  issueStatus: { max: 120, windowMs: TEN_MINUTES },
  ruleChange: { max: 60, windowMs: TEN_MINUTES },
} as const;
