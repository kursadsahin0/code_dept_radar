import 'server-only';

import { createPrismaClient, PrismaClient } from '@cdr/db';

import { serverEnv } from './env';

type ClientClass = typeof PrismaClient;

const globalForPrisma = globalThis as unknown as { __cdrDbClients?: Map<ClientClass, PrismaClient> };

/**
 * One client per generated PrismaClient class, reused across hot reloads in development.
 *
 * After `prisma generate`, the dev server can hold the old and the new generated client side by side:
 * modules compiled before the change still import the old class. Each class gets a client of its
 * own, and no client is ever disconnected here — a module instance that ended the other's pool made
 * every request still on it fail with "Cannot use a pool after calling end on the pool". In
 * production there is exactly one class, so exactly one client.
 */
export function clientFor(clientClass: ClientClass, create: () => PrismaClient, cache: Map<ClientClass, PrismaClient>): PrismaClient {
  const existing = cache.get(clientClass);
  if (existing) return existing;
  const client = create();
  cache.set(clientClass, client);
  return client;
}

function getClient(): PrismaClient {
  const cache = (globalForPrisma.__cdrDbClients ??= new Map());
  return clientFor(PrismaClient, () => createPrismaClient(serverEnv().DATABASE_URL), cache);
}

/**
 * Lazily-initialized Prisma client. Created on first property access so that importing this
 * module (e.g. during `next build`) does not require database credentials.
 */
export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, property, receiver) {
    const client = getClient();
    const value: unknown = Reflect.get(client, property, receiver);
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(client) : value;
  },
});

export type { PrismaClient };
