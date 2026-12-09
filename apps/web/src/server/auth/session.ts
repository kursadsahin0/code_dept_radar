import 'server-only';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';

import type { OrgRole } from '@cdr/db/enums';
import { ensurePersonalWorkspace, listMemberships } from '@/modules/organizations/service';
import type { TenantContext } from '../authz/context';
import { db } from '../db';
import { serverEnv } from '../env';
import { SESSION_COOKIE, SESSION_TTL_MS, findSessionByToken } from './sessions';

/** Writes the session cookie (HttpOnly, SameSite=Lax; Secure whenever the app is served over https). */
export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: serverEnv().APP_URL.startsWith('https://'),
    path: '/',
    expires: expiresAt,
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/** The session token from the request's Cookie header, if present. */
export async function readSessionToken(): Promise<string | undefined> {
  const header = (await headers()).get('cookie') ?? '';
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator > 0 && part.slice(0, separator).trim() === SESSION_COOKIE) return part.slice(separator + 1).trim();
  }
  return undefined;
}

/** Validates the session cookie against the database (once per request). */
export const getSession = cache(async () => {
  const row = await findSessionByToken(await readSessionToken());
  if (!row) return null;
  const { user, ...session } = row;
  return { session, user };
});

export async function requireSession() {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  return session;
}

export type AppContext = {
  user: { id: string; name: string; email: string; emailVerified: boolean; image: string | null | undefined };
  sessionId: string;
  organization: { id: string; name: string; slug: string; kind: 'PERSONAL' | 'TEAM' };
  role: OrgRole;
  organizations: { id: string; name: string; slug: string; kind: 'PERSONAL' | 'TEAM'; role: OrgRole }[];
  tenant: TenantContext;
};

/**
 * Resolves the signed-in user and their active organization for the app shell and pages.
 * The active organization stored on the session is honored only if the user is still a member;
 * otherwise it falls back to their first organization (and self-heals a missing workspace).
 */
export const getAppContext = cache(async (): Promise<AppContext> => {
  const { session, user } = await requireSession();

  let memberships = await listMemberships(user.id);
  if (memberships.length === 0) {
    await ensurePersonalWorkspace({ id: user.id, name: user.name, email: user.email });
    memberships = await listMemberships(user.id);
  }

  const activeId = session.activeOrganizationId;
  const active = memberships.find((m) => m.organization.id === activeId) ?? memberships[0];
  if (!active) redirect('/sign-in');

  if (active.organization.id !== activeId) {
    await db.session.update({ where: { id: session.id }, data: { activeOrganizationId: active.organization.id } });
  }

  return {
    user: { id: user.id, name: user.name, email: user.email, emailVerified: user.emailVerified, image: user.image },
    sessionId: session.id,
    organization: active.organization,
    role: active.role,
    organizations: memberships.map((m) => ({ ...m.organization, role: m.role })),
    tenant: { userId: user.id, organizationId: active.organization.id, role: active.role },
  };
});
