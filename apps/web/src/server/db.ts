import 'server-only';

import { createPrismaClient, Prisma, PrismaClient } from '@cdr/db';

import { serverEnv } from './env';
import { currentScope, inTransactionScope, requireScope, scopedCall, type DbScope } from './tenant-scope';

type ClientClass = typeof PrismaClient;

const globalForPrisma = globalThis as unknown as { __cdrDbClients?: Map<ClientClass, PrismaClient> };

/**
 * Models whose rows belong to one organization: directly through `organizationId`, or through
 * their analysis. Every call on them needs a scope (see tenant-scope.ts); the database enforces the
 * same rule with row-level security (migration 20261210120000_rls_tenant_isolation).
 */
const TENANT_MODELS = new Set<string>([
  'Organization',
  'OrganizationMember',
  'Invitation',
  'GitHubConnection',
  'Repository',
  'Project',
  'Analysis',
  'AnalysisJob',
  'AnalysisFile',
  'AnalysisSummary',
  'AnalysisIssue',
  'IssueEvent',
  'DebtScore',
  'AnalysisTrendSnapshot',
  'DebtRuleConfiguration',
  'AnalysisRuleRun',
  'Notification',
  'Report',
]);

type Base = PrismaClient;
type Tx = Prisma.TransactionClient;

/** Sets the organization or the system flag for this transaction only (`is_local`), so it cannot leak to the next pooled use. */
async function setScope(tx: Tx, scope: DbScope): Promise<void> {
  const organization = 'organizationId' in scope ? scope.organizationId : '';
  const system = 'system' in scope ? 'on' : 'off';
  await tx.$queryRaw(Prisma.sql`SELECT set_config('app.organization_id', ${organization}, true), set_config('app.system', ${system}, true)`);
}

function scopedTransaction<T>(base: Base, scope: DbScope, fn: (tx: Tx) => Promise<T>, options?: { maxWait?: number; timeout?: number }): Promise<T> {
  return base.$transaction(
    async (tx) => {
      await setScope(tx, scope);
      return inTransactionScope(scope, tx, () => fn(tx));
    },
    options,
  );
}

/**
 * Runs one database call under the current scope. Inside a scoped transaction it uses that
 * transaction's connection; outside one, it opens a short scoped transaction for this call only.
 */
async function executeScoped<T>(base: Base, call: (client: Tx) => Promise<T>): Promise<T> {
  const store = requireScope();
  if (store.tx) return call(store.tx as Tx);
  return scopedTransaction(base, store.scope, call);
}

const RAW_OPERATIONS = new Set(['$queryRaw', '$executeRaw', '$queryRawUnsafe', '$executeRawUnsafe']);
const TENANT_DELEGATES = new Set<string>([...TENANT_MODELS].map((model) => model.charAt(0).toLowerCase() + model.slice(1)));

const argList = (args: unknown): unknown[] => (Array.isArray(args) ? args : [args]);

const delegate = (model: string) => model.charAt(0).toLowerCase() + model.slice(1);

/**
 * Builds the application's client: every tenant-model call and every raw query runs in a
 * transaction that first names the scope (so row-level security sees it), and any call outside a
 * scope fails before reaching the database.
 */
function createScopedClient(base: Base): PrismaClient {
  const extended = base.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!TENANT_MODELS.has(model)) return query(args);
          return executeScoped(base, (client) => {
            const target = (client as unknown as Record<string, Record<string, (a: unknown) => Promise<unknown>> | undefined>)[delegate(model)];
            const method = target?.[operation];
            if (!target || !method) throw new Error(`Unknown operation ${model}.${operation}.`);
            return method.call(target, args) as Promise<never>;
          });
        },
      },
      async $queryRaw({ args }) {
        return executeScoped(base, (client) => client.$queryRaw(args as Prisma.Sql) as Promise<never>);
      },
      async $executeRaw({ args }) {
        return executeScoped(base, (client) => client.$executeRaw(args as Prisma.Sql) as Promise<never>);
      },
      async $queryRawUnsafe({ args }) {
        return executeScoped(base, (client) => (client.$queryRawUnsafe as (...a: unknown[]) => Promise<unknown>)(...argList(args)) as Promise<never>);
      },
      async $executeRawUnsafe({ args }) {
        return executeScoped(base, (client) => (client.$executeRawUnsafe as (...a: unknown[]) => Promise<unknown>)(...argList(args)) as Promise<never>);
      },
    },
  });

  const transaction = (arg: unknown, options?: { maxWait?: number; timeout?: number }) => {
    if (typeof arg !== 'function') throw new Error('Tenant data needs an interactive transaction (a callback), not a batch.');
    const store = currentScope();
    if (!store) return base.$transaction(arg as (tx: Tx) => Promise<unknown>, options);
    if (store.tx) throw new Error('Nested transactions are not supported.');
    return scopedTransaction(base, store.scope, arg as (tx: Tx) => Promise<unknown>, options);
  };

  // Model delegates and raw queries are wrapped so the scope is taken when the call is made.
  const wrapOperation = (owner: object, method: (...args: unknown[]) => unknown) => (...args: unknown[]) => scopedCall(() => method.apply(owner, args) as PromiseLike<unknown>);
  const delegates = new Map<string, object>();

  return new Proxy(extended, {
    get(target, property) {
      if (property === '$transaction') return transaction;
      const name = typeof property === 'string' ? property : '';
      const value: unknown = Reflect.get(target, property, target);
      if (RAW_OPERATIONS.has(name) && typeof value === 'function') {
        return wrapOperation(target, (value as (...args: unknown[]) => unknown).bind(target));
      }
      if (TENANT_DELEGATES.has(name) && value && typeof value === 'object') {
        const cached = delegates.get(name);
        if (cached) return cached;
        const proxy = new Proxy(value, {
          get(delegate, operation) {
            const method: unknown = Reflect.get(delegate, operation, delegate);
            return typeof method === 'function' ? wrapOperation(delegate, method as (...args: unknown[]) => unknown) : method;
          },
        });
        delegates.set(name, proxy);
        return proxy;
      }
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  }) as unknown as PrismaClient;
}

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
  return clientFor(PrismaClient, () => createScopedClient(createPrismaClient(serverEnv().DATABASE_URL)), cache);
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
