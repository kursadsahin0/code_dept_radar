import { describe, expect, it, vi } from 'vitest';

import type { PrismaClient } from '@cdr/db';

import { clientFor } from '@/server/db';

/*
 * The development server can load two generated Prisma client classes at once (after
 * `prisma generate`, modules compiled earlier keep the old one). Each must get a client of its own,
 * and neither may close the other's connection pool.
 */

type ClientClass = typeof import('@cdr/db').PrismaClient;

function fakeClient() {
  return { $disconnect: vi.fn(async () => undefined) } as unknown as PrismaClient & { $disconnect: ReturnType<typeof vi.fn> };
}

describe('database client cache', () => {
  it('reuses the client of a class and never disconnects another class’s client', () => {
    const cache = new Map<ClientClass, PrismaClient>();
    const oldClass = class {} as unknown as ClientClass;
    const newClass = class {} as unknown as ClientClass;
    const first = fakeClient();
    const second = fakeClient();

    expect(clientFor(oldClass, () => first, cache)).toBe(first);
    expect(clientFor(newClass, () => second, cache)).toBe(second);
    // Requests alternating between module instances keep their own, still-open clients.
    for (let i = 0; i < 5; i += 1) {
      expect(clientFor(oldClass, () => fakeClient(), cache)).toBe(first);
      expect(clientFor(newClass, () => fakeClient(), cache)).toBe(second);
    }
    expect(first.$disconnect).not.toHaveBeenCalled();
    expect(second.$disconnect).not.toHaveBeenCalled();
  });
});
