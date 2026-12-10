import 'server-only';

import type { TenantContext } from '@/server/authz/context';
import { db } from '@/server/db';
import { tenantService } from '@/server/tenant-scope';

/** Notifications are per user AND per organization; both come from the server-side context. */

export const listNotifications = tenantService(
async function listNotifications(ctx: TenantContext, take = 20) {
  const where = { userId: ctx.userId, organizationId: ctx.organizationId };
  const [items, unread] = await Promise.all([
    db.notification.findMany({
      where,
      select: { id: true, type: true, title: true, body: true, href: true, readAt: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take,
    }),
    db.notification.count({ where: { ...where, readAt: null } }),
  ]);
  return { items, unread };
}
);

export const markAllNotificationsRead = tenantService(
async function markAllNotificationsRead(ctx: TenantContext) {
  await db.notification.updateMany({
    where: { userId: ctx.userId, organizationId: ctx.organizationId, readAt: null },
    data: { readAt: new Date() },
  });
}
);
