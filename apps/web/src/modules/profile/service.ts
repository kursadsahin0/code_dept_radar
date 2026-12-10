import { systemService } from '@/server/tenant-scope';
import 'server-only';

import { conflict } from '@/server/errors';
import { db } from '@/server/db';

/** Profile changes are always applied to the signed-in user's own row (userId from the session). */
export async function updateProfile(userId: string, input: { name: string; image: string | null }) {
  return db.user.update({
    where: { id: userId },
    data: { name: input.name, image: input.image },
    select: { id: true, name: true, image: true },
  });
}

/**
 * Permanently deletes the user. Cascades remove sessions, sign-in links, memberships, notifications
 * and the personal workspace with its projects, analyses and reports. A team workspace the user
 * owns is removed only when they are its sole member; otherwise ownership must be handed over first,
 * so the team is never left without an owner.
 */
export const deleteUserAccount = systemService(
async function deleteUserAccount(userId: string) {
  const ownedTeams = await db.organization.findMany({
    where: { kind: 'TEAM', members: { some: { userId, role: 'OWNER' } } },
    select: { id: true, name: true, _count: { select: { members: true } } },
  });
  const shared = ownedTeams.filter((team) => team._count.members > 1);
  if (shared.length > 0) {
    throw conflict('Before deleting your account, hand over ownership of these teams: {teams}', {
      teams: shared.map((team) => team.name).join(', '),
    });
  }
  await db.$transaction(async (tx) => {
    const soloTeamIds = ownedTeams.map((team) => team.id);
    if (soloTeamIds.length > 0) await tx.organization.deleteMany({ where: { id: { in: soloTeamIds } } });
    await tx.user.delete({ where: { id: userId } });
  });
}
);
