import { createPrismaClient } from '@cdr/db';
import { describe, expect, it } from 'vitest';

import { db } from '@/server/db';
import { asSystem, asTenant } from '@/server/tenant-scope';
import { admin } from './admin-db';
import { signUp } from './helpers';

/*
 * Row-level security, checked at the database: these tests run as the application role (see
 * vitest.config.ts), which is neither a superuser nor the table owner. Each assertion here holds
 * even if application code forgets a filter.
 */

async function twoOrganizations() {
  const a = await signUp('Ada', 'ada-rls@example.com');
  const b = await signUp('Bob', 'bob-rls@example.com');
  const projectA = await admin.project.create({ data: { organizationId: a.organization.id, name: 'Secret A', slug: 'secret-a' } });
  const projectB = await admin.project.create({ data: { organizationId: b.organization.id, name: 'Secret B', slug: 'secret-b' } });
  return { a, b, projectA, projectB };
}

describe('row-level security (application role)', () => {
  it('connects as a role that cannot bypass row-level security', async () => {
    const plain = createPrismaClient(process.env.DATABASE_URL!);
    try {
      const [role] = await plain.$queryRaw<{ name: string; superuser: boolean; bypass: boolean }[]>`
        SELECT current_user AS name, rolsuper AS superuser, rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user`;
      expect(role).toEqual({ name: 'cdr_app', superuser: false, bypass: false });
    } finally {
      await plain.$disconnect();
    }
  });

  it('returns no rows at all when a query names no organization (fail closed in the database)', async () => {
    await twoOrganizations();
    const plain = createPrismaClient(process.env.DATABASE_URL!);
    try {
      const count = await plain.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM projects`;
      expect(Number(count[0]?.n)).toBe(0);
    } finally {
      await plain.$disconnect();
    }
  });

  it('hides another organization\'s rows from model queries and raw queries', async () => {
    const { a, b, projectA } = await twoOrganizations();
    const seenByB = await asTenant(b.organization.id, () => db.project.findMany({ select: { id: true } }));
    expect(seenByB.map((p) => p.id)).not.toContain(projectA.id);

    const rawSeenByB = await asTenant(b.organization.id, () =>
      db.$queryRaw<{ id: string }[]>`SELECT id FROM projects WHERE organization_id = ${a.organization.id}`,
    );
    expect(rawSeenByB).toEqual([]);
  });

  it('refuses to write a row into another organization', async () => {
    const { a, b } = await twoOrganizations();
    await expect(
      asTenant(b.organization.id, () => db.project.create({ data: { organizationId: a.organization.id, name: 'Planted', slug: 'planted' } })),
    ).rejects.toThrow();
    expect(await admin.project.count({ where: { organizationId: a.organization.id, name: 'Planted' } })).toBe(0);
  });

  it('refuses to update another organization\'s row', async () => {
    const { b, projectA } = await twoOrganizations();
    const result = await asTenant(b.organization.id, () => db.project.updateMany({ where: { id: projectA.id }, data: { name: 'Hijacked' } }));
    expect(result.count).toBe(0);
    expect((await admin.project.findUniqueOrThrow({ where: { id: projectA.id } })).name).toBe('Secret A');
  });

  it('refuses any database access outside a scope before it reaches the database', async () => {
    await twoOrganizations();
    await expect(db.project.count()).rejects.toThrow('outside a tenant or system scope');
    await expect(db.$queryRaw`SELECT 1`).rejects.toThrow('outside a tenant or system scope');
  });

  it('sees every organization only in the explicit system scope', async () => {
    const { projectA, projectB } = await twoOrganizations();
    const ids = await asSystem(() => db.project.findMany({ where: { id: { in: [projectA.id, projectB.id] } }, select: { id: true } }));
    expect(ids.map((p) => p.id).sort()).toEqual([projectA.id, projectB.id].sort());
  });

  it('lets a transaction use the scope of its organization for every statement inside it', async () => {
    const { a, projectA } = await twoOrganizations();
    const names = await asTenant(a.organization.id, () =>
      db.$transaction(async (tx) => {
        const viaTx = await tx.project.findUnique({ where: { id: projectA.id }, select: { name: true } });
        const viaDb = await db.project.findUnique({ where: { id: projectA.id }, select: { name: true } });
        return [viaTx?.name, viaDb?.name];
      }),
    );
    expect(names).toEqual(['Secret A', 'Secret A']);
  });
});
