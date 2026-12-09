'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { runAction } from '@/server/action';
import { getAppContext } from '@/server/auth/session';
import { markAllNotificationsRead } from './service';

export async function markAllNotificationsReadAction(): Promise<ActionResult> {
  return runAction(async () => {
    const { tenant } = await getAppContext();
    await markAllNotificationsRead(tenant);
    revalidatePath('/', 'layout');
    return { ok: true };
  });
}
