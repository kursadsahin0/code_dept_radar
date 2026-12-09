import type { Db } from '../db-types';
import type { OrgRole } from '@cdr/db/enums';

import { forbidden, notFound } from '../errors';
import { can, type Permission } from './permissions';

/**
 * Who is acting, in which organization, with which role. Always built on the server from the
 * validated session and a membership lookup — never from client-supplied values.
 */
export type TenantContext = {
  userId: string;
  organizationId: string;
  role: OrgRole;
};

export function assertCan(ctx: TenantContext, permission: Permission): void {
  if (!can(ctx.role, permission)) throw forbidden();
}

/**
 * Resolves the caller's role in an organization. Non-members get NOT_FOUND (not FORBIDDEN),
 * so organization IDs cannot be probed for existence.
 */
export async function requireMembership(db: Db, userId: string, organizationId: string): Promise<TenantContext> {
  const membership = await db.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { role: true },
  });
  if (!membership) throw notFound('Organization not found.');
  return { userId, organizationId, role: membership.role };
}
