import type { OrgRole } from '@cdr/db/enums';

/**
 * Organization permission matrix — the single source of truth for role checks.
 * UI may use `can()` to hide controls, but every mutation re-checks on the server via `assertCan()`.
 */
export const PERMISSIONS = {
  'organization:read': ['OWNER', 'ADMIN', 'MEMBER'],
  'organization:update': ['OWNER', 'ADMIN'],
  'member:invite': ['OWNER', 'ADMIN'],
  'member:remove': ['OWNER', 'ADMIN'],
  'member:change-role': ['OWNER'],
  'project:read': ['OWNER', 'ADMIN', 'MEMBER'],
  'project:create': ['OWNER', 'ADMIN', 'MEMBER'],
  'project:update': ['OWNER', 'ADMIN', 'MEMBER'],
  'project:archive': ['OWNER', 'ADMIN'],
  'project:delete': ['OWNER', 'ADMIN'],
  'analysis:run': ['OWNER', 'ADMIN', 'MEMBER'],
  /** Acknowledge, resolve, ignore or reopen a detected issue. */
  'issue:triage': ['OWNER', 'ADMIN', 'MEMBER'],
  /** Enable, disable and tune the debt rules of a project. */
  'debt-rules:manage': ['OWNER', 'ADMIN'],
  /** Generate a report file from a project's analyses, and retry a failed one. */
  'report:create': ['OWNER', 'ADMIN', 'MEMBER'],
  /** Delete any report of the organization. Members may delete the reports they created. */
  'report:delete': ['OWNER', 'ADMIN'],
  'integration:read': ['OWNER', 'ADMIN', 'MEMBER'],
  'integration:manage': ['OWNER', 'ADMIN'],
} as const satisfies Record<string, readonly OrgRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export const ROLE_RANK: Record<OrgRole, number> = { MEMBER: 1, ADMIN: 2, OWNER: 3 };

export const ROLE_LABEL: Record<OrgRole, string> = { OWNER: 'Owner', ADMIN: 'Admin', MEMBER: 'Member' };

export const ROLE_DESCRIPTION: Record<OrgRole, string> = {
  OWNER: 'Full control, including roles and ownership.',
  ADMIN: 'Manages settings, members and projects.',
  MEMBER: 'Creates and works on projects.',
};

export function can(role: OrgRole, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly OrgRole[]).includes(role);
}

/** Roles an actor may grant when inviting: never above their own role, and OWNER only by owners. */
export function grantableRoles(actor: OrgRole): OrgRole[] {
  if (actor === 'OWNER') return ['OWNER', 'ADMIN', 'MEMBER'];
  if (actor === 'ADMIN') return ['ADMIN', 'MEMBER'];
  return [];
}
