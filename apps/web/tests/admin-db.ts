import { createPrismaClient } from '@cdr/db';

/**
 * The table owner's connection, for test fixtures and assertions only. It bypasses row-level
 * security, so application behaviour is always exercised through services (application role).
 */
let client: ReturnType<typeof createPrismaClient> | undefined;

export const admin = new Proxy({} as ReturnType<typeof createPrismaClient>, {
  get(_target, property) {
    client ??= createPrismaClient(process.env.ADMIN_DATABASE_URL!);
    const value: unknown = Reflect.get(client, property, client);
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(client) : value;
  },
});

export async function disconnectAdmin(): Promise<void> {
  await client?.$disconnect();
}
