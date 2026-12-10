import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Which rows a database call may see. Every tenant-owned table is protected by Postgres row-level
 * security: the connection must name the organization (or, for explicit system work, the system
 * scope) inside each transaction. A call made outside any scope is refused before it reaches the
 * database, and the database itself would return no rows for it.
 */
export type DbScope = { organizationId: string } | { system: true };

/** `tx` is set inside a scoped transaction: every database call in its async flow uses that connection. */
export type Store = { scope: DbScope; tx?: TransactionClient };
export type TransactionClient = { [key: string]: unknown };

const storage = new AsyncLocalStorage<Store>();

/** Runs `fn` with access to one organization's rows. */
export function asTenant<T>(organizationId: string, fn: () => T): T {
  return storage.run({ scope: { organizationId } }, fn);
}

/**
 * Runs `fn` with access to every organization. Use only for work that has no tenant of its own:
 * finding the organization an analysis job belongs to, sign-in, creating a workspace, or the
 * worker's queue claims. Keep the body as small as possible.
 */
export function asSystem<T>(fn: () => T): T {
  return storage.run({ scope: { system: true } }, fn);
}

export function currentScope(): Store | undefined {
  return storage.getStore();
}

/** Runs `fn` inside a scoped transaction; `tx` is the connection every call in `fn` must use. */
export function inTransactionScope<T>(scope: DbScope, tx: TransactionClient, fn: () => T): T {
  return storage.run({ scope, tx }, fn);
}

/** Scope for `fn`, or a thrown error when none is set. Never falls back to a default. */
export function requireScope(): Store {
  const store = storage.getStore();
  if (!store) throw new Error('Database access outside a tenant or system scope.');
  return store;
}

/**
 * Wraps a service function whose first argument is the caller's tenant context, so the whole call
 * runs in that organization's scope. Services never choose the organization themselves.
 */
export function tenantService<F extends (...args: never[]) => unknown>(fn: F): F {
  const wrapped = (...args: unknown[]) => {
    const [ctx] = args as [{ organizationId: string }];
    return asTenant(ctx.organizationId, () => (fn as unknown as (...a: unknown[]) => unknown)(...args));
  };
  return wrapped as unknown as F;
}

/**
 * Wraps a function that has no tenant of its own (sign-in, invitations, webhooks, queue claims)
 * so its database access runs in the system scope. Keep these bodies small.
 */
export function systemService<F extends (...args: never[]) => unknown>(fn: F): F {
  const wrapped = (...args: unknown[]) => asSystem(() => (fn as unknown as (...a: unknown[]) => unknown)(...args));
  return wrapped as unknown as F;
}

/**
 * Prisma runs a query when it is awaited, which can happen after the caller has left its scope.
 * This starts the call now, in the scope of the caller, and runs the awaited part in that scope.
 */
export function scopedCall(call: () => PromiseLike<unknown>): Promise<unknown> {
  const store = storage.getStore();
  return new Promise((resolve, reject) => {
    const go = () => call().then(resolve, reject);
    if (store) storage.run(store, go);
    else go();
  });
}
