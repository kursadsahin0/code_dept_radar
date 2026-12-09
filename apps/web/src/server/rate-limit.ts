import 'server-only';

import { db } from './db';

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
