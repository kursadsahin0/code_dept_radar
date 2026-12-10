import { SESSION_COOKIE } from '@/lib/session-cookie';
import { ensurePersonalWorkspace } from '@/modules/organizations/service';
import type { TenantContext } from '@/server/authz/context';
import { createSession } from '@/server/auth/sessions';
import { admin as db } from './admin-db';

export const ORIGIN = 'http://localhost:3100';

export const sentEmails: { to: string; subject: string; text: string; actionUrl?: string }[] = [];

let ipCounter = 0;
/** A fresh client IP, so tests do not share rate-limit buckets unless they mean to. */
export const nextIp = () => `10.0.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

/**
 * Creates a user the way Google sign-in does (no password): user row, personal workspace and a
 * session row. Returns the cookie a browser would send.
 */
export async function signUp(name: string, email: string) {
  const user = await db.user.create({ data: { name, email, emailVerified: true } });
  const organization = await ensurePersonalWorkspace({ id: user.id, name: user.name, email: user.email });
  const { token, expiresAt } = await createSession({ userId: user.id, userAgent: 'vitest' });
  const tenant: TenantContext = { userId: user.id, organizationId: organization.id, role: 'OWNER' };
  return { user, organization, tenant, token, expiresAt, cookie: `${SESSION_COOKIE}=${token}` };
}

/** Adds an existing user to an organization with a role and returns their tenant context. */
export async function addMember(organizationId: string, userId: string, role: 'OWNER' | 'ADMIN' | 'MEMBER') {
  const member = await db.organizationMember.create({ data: { organizationId, userId, role } });
  const tenant: TenantContext = { userId, organizationId, role };
  return { member, tenant };
}
