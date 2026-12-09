'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import type { ActionResult } from '@/lib/action-result';
import { parseInput, runAction } from '@/server/action';
import { getAppContext, requireSession } from '@/server/auth/session';
import { invalid } from '@/server/errors';
import { ORG_ROLES, idSchema, inviteMemberSchema, organizationNameSchema } from './schemas';
import {
  acceptInvitation,
  changeMemberRole,
  createInvitation,
  createOrganization,
  removeMember,
  revokeInvitation,
  setActiveOrganization,
  updateOrganization,
} from './service';
import { getI18n } from '@/lib/i18n/server';

export async function switchOrganizationAction(organizationId: string): Promise<ActionResult> {
  return runAction(async () => {
    const id = idSchema.parse(organizationId);
    const ctx = await getAppContext();
    await setActiveOrganization(ctx.sessionId, ctx.user.id, id);
    revalidatePath('/', 'layout');
    return { ok: true };
  });
}

export async function createOrganizationAction(input: { name: string }): Promise<ActionResult<{ id: string }>> {
  return runAction<{ id: string }>(async () => {
    const parsed = parseInput(z.object({ name: organizationNameSchema }), input);
    if (!parsed.ok) return parsed.result;
    const ctx = await getAppContext();
    const org = await createOrganization(ctx.user.id, parsed.data.name);
    await setActiveOrganization(ctx.sessionId, ctx.user.id, org.id);
    revalidatePath('/', 'layout');
    return { ok: true, message: (await getI18n()).t('Created {name}.', { name: org.name }), data: { id: org.id } };
  });
}

export async function updateOrganizationAction(input: { name: string }): Promise<ActionResult> {
  return runAction(async () => {
    const parsed = parseInput(z.object({ name: organizationNameSchema }), input);
    if (!parsed.ok) return parsed.result;
    const { tenant } = await getAppContext();
    await updateOrganization(tenant, parsed.data);
    revalidatePath('/', 'layout');
    return { ok: true, message: 'Organization updated.' };
  });
}

export async function changeMemberRoleAction(input: { memberId: string; role: string }): Promise<ActionResult> {
  return runAction(async () => {
    const parsed = parseInput(z.object({ memberId: idSchema, role: z.enum(ORG_ROLES) }), input);
    if (!parsed.ok) return parsed.result;
    const { tenant } = await getAppContext();
    await changeMemberRole(tenant, parsed.data.memberId, parsed.data.role);
    revalidatePath('/settings/organization');
    return { ok: true, message: 'Role updated.' };
  });
}

export async function removeMemberAction(memberId: string): Promise<ActionResult> {
  return runAction(async () => {
    const { tenant } = await getAppContext();
    await removeMember(tenant, idSchema.parse(memberId));
    revalidatePath('/', 'layout');
    return { ok: true, message: 'Member removed.' };
  });
}

export async function inviteMemberAction(input: { email: string; role: string }): Promise<ActionResult<{ acceptUrl: string; emailed: boolean }>> {
  return runAction<{ acceptUrl: string; emailed: boolean }>(async () => {
    const parsed = parseInput(inviteMemberSchema, input);
    if (!parsed.ok) return parsed.result;
    const { tenant } = await getAppContext();
    const result = await createInvitation(tenant, parsed.data);
    revalidatePath('/settings/organization');
    return {
      ok: true,
      message: result.email.delivered ? (await getI18n()).t('Invitation emailed to {email}.', { email: parsed.data.email }) : 'Invitation created. It was not emailed — share the link yourself.',
      data: { acceptUrl: result.acceptUrl, emailed: result.email.delivered },
    };
  });
}

export async function revokeInvitationAction(invitationId: string): Promise<ActionResult> {
  return runAction(async () => {
    const { tenant } = await getAppContext();
    await revokeInvitation(tenant, idSchema.parse(invitationId));
    revalidatePath('/settings/organization');
    return { ok: true, message: 'Invitation revoked.' };
  });
}

export async function acceptInvitationAction(token: string): Promise<ActionResult> {
  return runAction(async () => {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) throw invalid('This invitation is no longer valid.');
    const { session, user } = await requireSession();
    const { organizationId } = await acceptInvitation({ id: user.id, email: user.email }, token);
    await setActiveOrganization(session.id, user.id, organizationId);
    revalidatePath('/', 'layout');
    return { ok: true, message: 'Invitation accepted.' };
  });
}
