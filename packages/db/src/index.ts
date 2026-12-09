import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from './generated/prisma/client';

export * from './generated/prisma/client';

/**
 * Creates a Prisma client over node-postgres. Callers own the lifecycle:
 * the web app keeps one instance per process (see apps/web/src/server/db.ts).
 */
export function createPrismaClient(connectionString: string): PrismaClient {
  // The pg adapter reads and writes timestamps as UTC text without an offset, so the session time zone
  // must be UTC. Otherwise values written by Prisma and values produced in SQL (now(), column
  // defaults) disagree by the server's UTC offset.
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, options: '-c timezone=UTC' }) });
}
