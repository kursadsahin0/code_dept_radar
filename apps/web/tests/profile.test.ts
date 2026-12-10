import { describe, expect, it } from 'vitest';

import { profileSchema } from '@/modules/profile/schemas';
import { updateProfile } from '@/modules/profile/service';
import { createProjectSchema, parseRepositoryUrl } from '@/modules/projects/schemas';
import { inviteMemberSchema } from '@/modules/organizations/schemas';
import { admin as db } from './admin-db';
import { findSessionByToken } from '@/server/auth/sessions';
import { signUp } from './helpers';

describe('profile updates', () => {
  it('updates only the signed-in user', async () => {
    const a = await signUp('Ada', 'ada@example.com');
    const b = await signUp('Bob', 'bob@example.com');
    await updateProfile(a.user.id, profileSchema.parse({ name: '  Ada Lovelace ', image: 'https://example.com/a.png' }));
    expect(await db.user.findUniqueOrThrow({ where: { id: a.user.id } })).toMatchObject({ name: 'Ada Lovelace', image: 'https://example.com/a.png' });
    expect(await db.user.findUniqueOrThrow({ where: { id: b.user.id } })).toMatchObject({ name: 'Bob', image: null });
    // The session reflects the change on the next request.
    expect((await findSessionByToken(a.token))?.user.name).toBe('Ada Lovelace');
  });

  it('clears the avatar with an empty value', async () => {
    const a = await signUp('Ada', 'ada@example.com');
    await updateProfile(a.user.id, profileSchema.parse({ name: 'Ada', image: 'https://example.com/a.png' }));
    await updateProfile(a.user.id, profileSchema.parse({ name: 'Ada', image: '' }));
    expect((await db.user.findUniqueOrThrow({ where: { id: a.user.id } })).image).toBeNull();
  });
});

describe('input validation', () => {
  it('validates profile fields', () => {
    expect(profileSchema.safeParse({ name: '   ', image: '' }).success).toBe(false);
    expect(profileSchema.safeParse({ name: 'x'.repeat(81), image: '' }).success).toBe(false);
    expect(profileSchema.safeParse({ name: 'Ada', image: 'http://example.com/a.png' }).success).toBe(false);
    expect(profileSchema.safeParse({ name: 'Ada', image: 'javascript:alert(1)' }).success).toBe(false);
  });

  it('validates projects and invitations', () => {
    expect(createProjectSchema.safeParse({ name: 'A' }).success).toBe(false);
    expect(createProjectSchema.safeParse({ name: 'API', repositoryUrl: 'git@github.com:acme/api.git' }).success).toBe(false);
    expect(createProjectSchema.parse({ name: ' API ', repositoryUrl: 'https://github.com/acme/api.git/' })).toEqual({ name: 'API', description: undefined, repositoryUrl: 'https://github.com/acme/api', analysisBranch: undefined, ignoredPaths: [] });
    expect(parseRepositoryUrl('https://github.com/acme/api')).toEqual({ provider: 'GITHUB', fullName: 'acme/api', owner: 'acme', name: 'api' });
    expect(parseRepositoryUrl('https://git.example.com/acme/api')).toEqual({ provider: 'OTHER', fullName: 'git.example.com/acme/api', owner: 'acme', name: 'api' });
    expect(inviteMemberSchema.safeParse({ email: 'nope', role: 'MEMBER' }).success).toBe(false);
    expect(inviteMemberSchema.safeParse({ email: 'a@example.com', role: 'SUPERUSER' }).success).toBe(false);
    expect(inviteMemberSchema.parse({ email: ' A@Example.com ', role: 'ADMIN' })).toEqual({ email: 'a@example.com', role: 'ADMIN' });
  });
});
