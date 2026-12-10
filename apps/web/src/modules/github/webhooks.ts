import 'server-only';

import { db } from '@/server/db';
import { isUniqueViolation } from '@/server/errors';
import { toRepository } from '@/server/github/client';
import { markRepositoriesRevoked, repositoryFields } from './service';
import { systemService } from '../../server/tenant-scope';

type Json = Record<string, unknown>;
const obj = (value: unknown): Json => (value && typeof value === 'object' ? (value as Json) : {});
const id = (value: unknown): string | null => (typeof value === 'number' || typeof value === 'string' ? String(value) : null);

export type WebhookOutcome = 'processed' | 'duplicate' | 'ignored';

/**
 * Applies a verified GitHub webhook exactly once. The delivery id is recorded first; a delivery
 * that was already processed is acknowledged without running again, and one that failed midway
 * (no `processedAt`) is retried on redelivery — every handler below is idempotent.
 * The caller must have verified the signature.
 */
export const handleGitHubWebhook = systemService(
async function handleGitHubWebhook(input: { deliveryId: string; event: string; payload: unknown }): Promise<WebhookOutcome> {
  try {
    await db.webhookDelivery.create({ data: { id: input.deliveryId, provider: 'github', eventType: input.event.slice(0, 64) } });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const previous = await db.webhookDelivery.findUnique({ where: { id: input.deliveryId }, select: { processedAt: true } });
    if (previous?.processedAt) return 'duplicate';
  }

  const handled = await apply(input.event, obj(input.payload));
  await db.webhookDelivery.update({ where: { id: input.deliveryId }, data: { processedAt: new Date() } });
  return handled ? 'processed' : 'ignored';
}
);

async function apply(event: string, payload: Json): Promise<boolean> {
  const installationId = id(obj(payload.installation).id);
  if (!installationId) return false;
  const connection = await db.gitHubConnection.findUnique({ where: { installationId }, select: { id: true } });
  // Installations nobody connected to an organization here are not ours to track.
  if (!connection) return false;
  const action = typeof payload.action === 'string' ? payload.action : '';

  if (event === 'installation') {
    if (action === 'deleted') {
      await db.$transaction(async (tx) => {
        await tx.gitHubConnection.update({ where: { id: connection.id }, data: { status: 'REVOKED', tokenCiphertext: null, tokenExpiresAt: null } });
        await markRepositoriesRevoked(tx, { connectionId: connection.id });
      });
      return true;
    }
    if (action === 'suspend' || action === 'unsuspend') {
      await db.gitHubConnection.update({
        where: { id: connection.id },
        data: action === 'suspend' ? { status: 'SUSPENDED', tokenCiphertext: null, tokenExpiresAt: null } : { status: 'ACTIVE' },
      });
      return true;
    }
    return false;
  }

  if (event === 'installation_repositories') {
    const ids = (list: unknown) => (Array.isArray(list) ? list.map((r) => id(obj(r).id)).filter((v): v is string => v !== null) : []);
    const removed = ids(payload.repositories_removed);
    const added = ids(payload.repositories_added);
    const selection = payload.repository_selection === 'all' ? 'all' : payload.repository_selection === 'selected' ? 'selected' : null;
    await db.$transaction(async (tx) => {
      if (selection) await tx.gitHubConnection.update({ where: { id: connection.id }, data: { repositorySelection: selection } });
      if (removed.length) await markRepositoriesRevoked(tx, { connectionId: connection.id, externalIds: removed });
      if (added.length) await tx.repository.updateMany({ where: { connectionId: connection.id, externalId: { in: added } }, data: { accessRevokedAt: null } });
    });
    return true;
  }

  if (event === 'repository') {
    const externalId = id(obj(payload.repository).id);
    if (!externalId) return false;
    const row = await db.repository.findFirst({ where: { connectionId: connection.id, externalId }, select: { id: true, organizationId: true } });
    if (!row) return false;
    if (action === 'deleted') {
      await db.$transaction((tx) => markRepositoriesRevoked(tx, { connectionId: connection.id, externalIds: [externalId] }));
      return true;
    }
    if (['renamed', 'edited', 'publicized', 'privatized', 'transferred', 'archived', 'unarchived'].includes(action)) {
      const fields = repositoryFields(toRepository(obj(payload.repository)));
      try {
        await db.repository.update({ where: { id: row.id }, data: fields });
      } catch (error) {
        // The new name collides with another row of the organization: leave it for the next sync.
        if (!isUniqueViolation(error)) throw error;
      }
      return true;
    }
  }
  return false;
}
