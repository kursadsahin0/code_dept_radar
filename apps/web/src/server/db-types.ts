import type { Prisma, PrismaClient } from '@cdr/db';

/** A Prisma client or an interactive-transaction client. Services accept either. */
export type Db = PrismaClient | Prisma.TransactionClient;
