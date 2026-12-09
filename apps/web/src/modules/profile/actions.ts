'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import type { ActionResult } from '@/lib/action-result';
import { parseInput, runAction } from '@/server/action';
import { clearSessionCookie, readSessionToken, requireSession } from '@/server/auth/session';
import { deleteSessionByToken } from '@/server/auth/sessions';
import { db } from '@/server/db';
import { idSchema } from '@/modules/organizations/schemas';
import { deleteAccountSchema, profileSchema } from './schemas';
import { deleteUserAccount, updateProfile } from './service';

export async function updateProfileAction(input: { name: string; image: string }): Promise<ActionResult> {
  return runAction(async () => {
    const parsed = parseInput(profileSchema, input);
    if (!parsed.ok) return parsed.result;
    const { user } = await requireSession();
    await updateProfile(user.id, parsed.data);
    revalidatePath('/', 'layout');
    return { ok: true, message: 'Profile saved.' };
  });
}

export async function revokeSessionAction(sessionId: string): Promise<ActionResult> {
  return runAction(async () => {
    const id = idSchema.parse(sessionId);
    const { session, user } = await requireSession();
    if (id === session.id) return { ok: false, error: 'Use “Sign out” to end the current session.' };
    // Only the user's own sessions are eligible.
    const { count } = await db.session.deleteMany({ where: { id, userId: user.id } });
    if (count === 0) return { ok: false, error: 'Session not found.' };
    revalidatePath('/settings/security');
    return { ok: true, message: 'Session signed out.' };
  });
}

export async function revokeOtherSessionsAction(): Promise<ActionResult> {
  return runAction(async () => {
    const { session, user } = await requireSession();
    await db.session.deleteMany({ where: { userId: user.id, NOT: { id: session.id } } });
    revalidatePath('/settings/security');
    return { ok: true, message: 'All other sessions were signed out.' };
  });
}

export async function signOutAction(): Promise<void> {
  try {
    await deleteSessionByToken(await readSessionToken());
    await clearSessionCookie();
  } finally {
    redirect('/sign-in');
  }
}

export async function deleteAccountAction(input: { confirmEmail: string }): Promise<ActionResult> {
  const result = await runAction(async () => {
    const parsed = parseInput(deleteAccountSchema, input);
    if (!parsed.ok) return parsed.result;
    const { user } = await requireSession();
    if (parsed.data.confirmEmail.toLowerCase() !== user.email.toLowerCase()) {
      return { ok: false, error: 'The email address does not match.', fieldErrors: { confirmEmail: 'Enter your account email address to confirm.' } };
    }
    await deleteUserAccount(user.id);
    return { ok: true };
  });
  if (!result.ok) return result;
  await clearSessionCookie();
  redirect('/sign-in');
}
