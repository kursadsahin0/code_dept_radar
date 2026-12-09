import 'server-only';

import { createHash, randomBytes } from 'node:crypto';

import { SESSION_COOKIE } from '@/lib/session-cookie';
import { db } from '../db';

export { SESSION_COOKIE };
export const SESSION_TTL_MS = 60 * 60 * 24 * 30 * 1000; // 30 days, fixed from sign-in

/** Only a hash of the token is stored, so a database leak does not reveal live sessions. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

export type NewSession = { token: string; expiresAt: Date };

export async function createSession(input: { userId: string; ipAddress?: string | null; userAgent?: string | null }): Promise<NewSession> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.session.create({
    data: {
      userId: input.userId,
      token: hashSessionToken(token),
      expiresAt,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent?.slice(0, 500) ?? null,
    },
  });
  return { token, expiresAt };
}

/** Returns the session and its user for a raw cookie token, or null when missing, unknown or expired. */
export async function findSessionByToken(token: string | undefined) {
  if (!token || token.length > 200) return null;
  const row = await db.session.findUnique({ where: { token: hashSessionToken(token) }, include: { user: true } });
  if (!row || row.expiresAt.getTime() <= Date.now()) return null;
  return row;
}

export async function deleteSessionByToken(token: string | undefined): Promise<void> {
  if (!token || token.length > 200) return;
  await db.session.deleteMany({ where: { token: hashSessionToken(token) } });
}
