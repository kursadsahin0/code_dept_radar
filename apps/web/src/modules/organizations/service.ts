import 'server-only';

import { createHash, randomBytes } from 'node:crypto';

import type { OrgRole } from '@cdr/db/enums';
import { assertCan, requireMembership, type TenantContext } from '@/server/authz/context';
import { grantableRoles } from '@/server/authz/permissions';
import { db } from '@/server/db';
import type { Db } from '@/server/db-types';
import { sendEmail, type EmailResult } from '@/server/email';
import { serverEnv } from '@/server/env';
import { conflict, forbidden, invalid, isUniqueViolation, notFound } from '@/server/errors';
import { enforceRateLimit, LIMITS } from '@/server/rate-limit';
import { randomSuffix, slugify } from '@/lib/slug';
import { getI18n } from '@/lib/i18n/server';
import type { T } from '@/lib/i18n/translate';
import { tenantService } from '@/server/tenant-scope';
import { systemService } from '../../server/tenant-scope';

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

async function uniqueSlug(tx: Db, name: string): Promise<string> {
  const base = slugify(name);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${randomSuffix()}`;
    const taken = await tx.organization.findUnique({ where: { slug: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }
  return `${base}-${randomSuffix(10)}`;
}

/** Named in the language of the sign-up request; the owner can rename it afterwards. */
function workspaceName(user: { name: string; email: string }, t: T): string {
  const first = user.name.trim().split(/\s+/)[0] || user.email.split('@')[0];
  return first ? t("{name}'s workspace", { name: first }) : t('My workspace');
}

/**
 * Registration workflow, steps 2–4: personal organization + OWNER membership + welcome notification,
 * in one transaction. Idempotent: `personalOwnerId` is unique, so retries (or a concurrent call)
 * return the existing workspace instead of creating a duplicate.
 */
export const ensurePersonalWorkspace = systemService(
async function ensurePersonalWorkspace(user: { id: string; name: string; email: string }) {
  const existing = await db.organization.findUnique({ where: { personalOwnerId: user.id } });
  if (existing) return existing;
  const { t } = await getI18n();
  try {
    return await db.$transaction(async (tx) => {
      const name = workspaceName(user, t);
      const organization = await tx.organization.create({
        data: {
          name,
          slug: await uniqueSlug(tx, name),
          kind: 'PERSONAL',
          personalOwnerId: user.id,
          members: { create: { userId: user.id, role: 'OWNER' } },
        },
      });
      await tx.notification.create({
        data: {
          userId: user.id,
          organizationId: organization.id,
          type: 'workspace.created',
          title: 'Your workspace is ready',
          body: 'Create a project to organize the repositories you want to track.',
          href: '/projects',
        },
      });
      return organization;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const raced = await db.organization.findUnique({ where: { personalOwnerId: user.id } });
      if (raced) return raced;
    }
    throw error;
  }
}
);

export const listMemberships = systemService(
async function listMemberships(userId: string) {
  return db.organizationMember.findMany({
    where: { userId },
    select: { role: true, organization: { select: { id: true, name: true, slug: true, kind: true } } },
    orderBy: [{ organization: { kind: 'asc' } }, { createdAt: 'asc' }],
  });
}
);

export const createOrganization = systemService(
async function createOrganization(userId: string, name: string) {
  return db.$transaction(async (tx) =>
    tx.organization.create({
      data: { name, slug: await uniqueSlug(tx, name), kind: 'TEAM', members: { create: { userId, role: 'OWNER' } } },
      select: { id: true, name: true, slug: true },
    }),
  );
}
);

export const getOrganization = tenantService(
async function getOrganization(ctx: TenantContext) {
  assertCan(ctx, 'organization:read');
  const org = await db.organization.findUnique({
    where: { id: ctx.organizationId },
    select: { id: true, name: true, slug: true, kind: true, createdAt: true, _count: { select: { members: true, projects: true } } },
  });
  if (!org) throw notFound();
  return org;
}
);

export const updateOrganization = tenantService(
async function updateOrganization(ctx: TenantContext, input: { name: string }) {
  assertCan(ctx, 'organization:update');
  return db.organization.update({ where: { id: ctx.organizationId }, data: { name: input.name }, select: { id: true, name: true } });
}
);

export const listMembers = tenantService(
async function listMembers(ctx: TenantContext) {
  assertCan(ctx, 'organization:read');
  return db.organizationMember.findMany({
    where: { organizationId: ctx.organizationId },
    select: { id: true, role: true, createdAt: true, user: { select: { id: true, name: true, email: true, image: true } } },
    orderBy: [{ createdAt: 'asc' }],
  });
}
);

/** Member counts per role for the active organization (dashboard). */
export const countMembersByRole = tenantService(
async function countMembersByRole(ctx: TenantContext) {
  assertCan(ctx, 'organization:read');
  const rows = await db.organizationMember.groupBy({ by: ['role'], where: { organizationId: ctx.organizationId }, _count: { _all: true } });
  const count = (role: OrgRole) => rows.find((r) => r.role === role)?._count._all ?? 0;
  return { OWNER: count('OWNER'), ADMIN: count('ADMIN'), MEMBER: count('MEMBER') };
}
);

async function countOwners(tx: Db, organizationId: string) {
  return tx.organizationMember.count({ where: { organizationId, role: 'OWNER' } });
}

async function findMemberInOrg(tx: Db, ctx: TenantContext, memberId: string) {
  // Scoped by organization: a member ID from another organization is simply "not found".
  const member = await tx.organizationMember.findFirst({ where: { id: memberId, organizationId: ctx.organizationId } });
  if (!member) throw notFound('Member not found.');
  return member;
}

export const changeMemberRole = tenantService(
async function changeMemberRole(ctx: TenantContext, memberId: string, role: OrgRole) {
  assertCan(ctx, 'member:change-role');
  return db.$transaction(async (tx) => {
    const member = await findMemberInOrg(tx, ctx, memberId);
    if (member.role === role) return member;
    if (member.role === 'OWNER' && (await countOwners(tx, ctx.organizationId)) <= 1) {
      throw conflict('An organization needs at least one owner. Make someone else an owner first.');
    }
    return tx.organizationMember.update({ where: { id: member.id }, data: { role } });
  });
}
);

export const removeMember = tenantService(
async function removeMember(ctx: TenantContext, memberId: string) {
  return db.$transaction(async (tx) => {
    const member = await findMemberInOrg(tx, ctx, memberId);
    const isSelf = member.userId === ctx.userId;
    if (!isSelf) {
      assertCan(ctx, 'member:remove');
      // Admins can remove members, not other admins or owners.
      if (ctx.role === 'ADMIN' && member.role !== 'MEMBER') throw forbidden('Admins can only remove members.');
    }
    if (member.role === 'OWNER' && (await countOwners(tx, ctx.organizationId)) <= 1) {
      throw conflict('The last owner cannot leave or be removed.');
    }
    const org = await tx.organization.findUnique({ where: { id: ctx.organizationId }, select: { personalOwnerId: true } });
    if (org?.personalOwnerId === member.userId) throw conflict('The owner of a personal workspace cannot be removed.');
    await tx.organizationMember.delete({ where: { id: member.id } });
    // Sessions that had this organization active fall back to another workspace on next request.
    await tx.session.updateMany({
      where: { userId: member.userId, activeOrganizationId: ctx.organizationId },
      data: { activeOrganizationId: null },
    });
  });
}
);

// ───────────────────────────── Invitations ─────────────────────────────

export function invitationUrl(token: string) {
  return new URL(`/invite/${token}`, serverEnv().APP_URL).toString();
}

export const createInvitation = tenantService(
async function createInvitation(
  ctx: TenantContext,
  input: { email: string; role: OrgRole },
): Promise<{ invitationId: string; acceptUrl: string; email: EmailResult }> {
  assertCan(ctx, 'member:invite');
  await enforceRateLimit('invitation', ctx.userId, LIMITS.invitation.max, LIMITS.invitation.windowMs);
  if (!grantableRoles(ctx.role).includes(input.role)) throw forbidden('You cannot invite someone with that role.');
  const email = input.email.toLowerCase();

  const alreadyMember = await db.organizationMember.findFirst({
    where: { organizationId: ctx.organizationId, user: { email } },
    select: { id: true },
  });
  if (alreadyMember) throw conflict('That person is already a member.');

  const token = randomBytes(32).toString('base64url');
  const invitation = await db.$transaction(async (tx) => {
    // Re-inviting replaces any pending invitation for the same address.
    await tx.invitation.updateMany({
      where: { organizationId: ctx.organizationId, email, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return tx.invitation.create({
      data: {
        organizationId: ctx.organizationId,
        email,
        role: input.role,
        tokenHash: hashToken(token),
        invitedById: ctx.userId,
        expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
      },
      select: { id: true, organization: { select: { name: true } } },
    });
  });

  const acceptUrl = invitationUrl(token);
  const { t } = await getI18n();
  const organization = invitation.organization.name;
  const emailResult = await sendEmail({
    to: email,
    subject: t("You're invited to {organization} on Code Debt Radar", { organization }),
    text: t('You have been invited to join {organization} on Code Debt Radar.\n\nAccept the invitation: {url}\n\nThe link expires in 7 days.', { organization, url: acceptUrl }),
    actionUrl: acceptUrl,
  });
  return { invitationId: invitation.id, acceptUrl, email: emailResult };
}
);

export const listInvitations = tenantService(
async function listInvitations(ctx: TenantContext) {
  assertCan(ctx, 'member:invite');
  return db.invitation.findMany({
    where: { organizationId: ctx.organizationId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, email: true, role: true, expiresAt: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  });
}
);

export const revokeInvitation = tenantService(
async function revokeInvitation(ctx: TenantContext, invitationId: string) {
  assertCan(ctx, 'member:invite');
  const { count } = await db.invitation.updateMany({
    where: { id: invitationId, organizationId: ctx.organizationId, acceptedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (count === 0) throw notFound('Invitation not found.');
}
);

/** Public lookup for the invitation landing page. Returns only what the invitee needs to see. */
export const findInvitation = systemService(
async function findInvitation(token: string) {
  const invitation = await db.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    select: { id: true, email: true, role: true, expiresAt: true, acceptedAt: true, revokedAt: true, organization: { select: { name: true } } },
  });
  if (!invitation) return null;
  const state = invitation.revokedAt
    ? 'revoked'
    : invitation.acceptedAt
      ? 'accepted'
      : invitation.expiresAt <= new Date()
        ? 'expired'
        : 'pending';
  return { email: invitation.email, role: invitation.role, organizationName: invitation.organization.name, state } as const;
}
);

export const acceptInvitation = systemService(
async function acceptInvitation(user: { id: string; email: string }, token: string) {
  return db.$transaction(async (tx) => {
    const invitation = await tx.invitation.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!invitation || invitation.revokedAt || invitation.acceptedAt || invitation.expiresAt <= new Date()) {
      throw invalid('This invitation is no longer valid.');
    }
    if (invitation.email !== user.email.toLowerCase()) {
      throw forbidden('This invitation was sent to a different email address.');
    }
    const existing = await tx.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId: invitation.organizationId, userId: user.id } },
    });
    if (!existing) {
      await tx.organizationMember.create({ data: { organizationId: invitation.organizationId, userId: user.id, role: invitation.role } });
    }
    await tx.invitation.update({ where: { id: invitation.id }, data: { acceptedAt: new Date() } });
    if (invitation.invitedById) {
      await tx.notification.create({
        data: {
          userId: invitation.invitedById,
          organizationId: invitation.organizationId,
          type: 'member.joined',
          title: `${user.email} joined the organization`,
          href: '/settings/organization',
        },
      });
    }
    return { organizationId: invitation.organizationId };
  });
}
);

// ───────────────────────────── Active organization ─────────────────────────────

/** Switches the organization for one session after verifying membership server-side. */
export const setActiveOrganization = systemService(
async function setActiveOrganization(sessionId: string, userId: string, organizationId: string) {
  await requireMembership(db, userId, organizationId);
  await db.session.update({ where: { id: sessionId, userId }, data: { activeOrganizationId: organizationId } });
}
);
