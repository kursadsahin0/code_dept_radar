import 'server-only';

import { Prisma } from '@cdr/db';

import { ReportError } from '@/modules/reports/data';
import { REPORT_ERROR_MESSAGE, type ReportErrorCode, type ReportParameters, type ReportStage, type ReportType, type ReportFormat } from '@/modules/reports/schemas';
import { db } from '../db';
import { reportConfig, type ReportConfig } from './config';
import { buildReportFile } from './exports';
import { reportStorage, storageKeyFor, type ReportStorage } from './storage';
import { systemService, asSystem, asTenant } from '../tenant-scope';

/*
 * The report job system (docs/P11_REPORTS_EXPORT.md, "Jobs"). A report row is its own job, queued
 * in PostgreSQL like analyses are: a runner claims it with `FOR UPDATE SKIP LOCKED`, keeps a
 * heartbeat in `locked_at`, and every write it makes is conditional on still holding the lock.
 *
 * Runners: the worker process (`npm run worker`) polls for reports beside analyses, and — unless
 * REPORT_INLINE_RUNNER=false — the web process starts the report it just accepted after sending
 * its response. Both use the same claim, so a report is generated once whoever gets it first.
 */

type Claimed = { id: string; organizationId: string; projectId: string; createdById: string | null; title: string; type: ReportType; format: ReportFormat; parameters: ReportParameters; createdAt: Date; attempts: number; maxAttempts: number };

const RELEASE = { lockedAt: null, lockedBy: null } as const;

/** Claims the oldest runnable report (or the given one), or returns null. */
export const claimReport = systemService(
async function claimReport(runnerId: string, reportId?: string): Promise<Claimed | null> {
  const only = reportId ? Prisma.sql`AND id = ${reportId}` : Prisma.empty;
  const rows = await db.$queryRaw<Claimed[]>(Prisma.sql`
    UPDATE reports SET status = 'GENERATING', attempts = attempts + 1, locked_at = now(), locked_by = ${runnerId}, started_at = now(),
      progress = 5, stage = 'COLLECTING', error_code = NULL, error_message = NULL, updated_at = now()
    WHERE id = (
      SELECT id FROM reports
      WHERE status IN ('QUEUED', 'PENDING') AND run_after <= now() ${only}
      ORDER BY run_after, created_at
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING id, organization_id AS "organizationId", project_id AS "projectId", created_by_id AS "createdById", title, type, format, parameters,
      created_at AS "createdAt", attempts, max_attempts AS "maxAttempts"`);
  return rows[0] ?? null;
}
);

const held = (report: Claimed, runnerId: string) => ({ id: report.id, status: 'GENERATING' as const, lockedBy: runnerId });

async function heartbeat(report: Claimed, runnerId: string): Promise<boolean> {
  const { count } = await db.report.updateMany({ where: held(report, runnerId), data: { lockedAt: new Date() } });
  return count === 1;
}

async function progress(report: Claimed, runnerId: string, stage: ReportStage, value: number): Promise<void> {
  const { count } = await db.report.updateMany({ where: held(report, runnerId), data: { stage, progress: value, lockedAt: new Date() } });
  if (count !== 1) throw new LockLostError();
}

class LockLostError extends Error {}
class TimeoutError extends Error {}

export type ReportOutcome = 'COMPLETED' | 'FAILED' | 'RETRY' | 'LOST';

/** Generates one claimed report. Never throws: every failure ends in a stored state. */
export function runReport(report: Claimed, runnerId: string, config: ReportConfig = reportConfig(), storage: ReportStorage | null = reportStorage()): Promise<ReportOutcome> {
  return asTenant(report.organizationId, () => runReportIn(report, runnerId, config, storage));
}

async function runReportIn(report: Claimed, runnerId: string, config: ReportConfig, storage: ReportStorage | null): Promise<ReportOutcome> {
  const beat = setInterval(() => void heartbeat(report, runnerId).catch(() => undefined), config.heartbeatMs);
  let timer: NodeJS.Timeout | undefined;
  let key: string | null = null;
  try {
    if (!storage) throw new ReportError('STORAGE_NOT_CONFIGURED');
    const work = (async () => {
      const file = await buildReportFile({
        reportId: report.id,
        title: report.title,
        type: report.type,
        format: report.format,
        job: { organizationId: report.organizationId, projectId: report.projectId, createdById: report.createdById, type: report.type, parameters: report.parameters, requestedAt: report.createdAt },
        generatedAt: new Date(),
        onStage: (stage, value) => progress(report, runnerId, stage, value),
      });
      await progress(report, runnerId, 'STORING', 85);
      // One key per attempt: a runner that lost its lock removes only its own file.
      key = storageKeyFor({ organizationId: report.organizationId, projectId: report.projectId, id: `${report.id}a${report.attempts}` }, file.extension);
      try {
        await storage.put(key, file.buffer, file.contentType);
      } catch {
        throw new ReportError('STORAGE_UNAVAILABLE', true);
      }
      return file;
    })();
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new TimeoutError()), config.timeoutMs);
    });
    const file = await Promise.race([work, timeout]);
    const now = new Date();
    const { count } = await db.report.updateMany({
      where: held(report, runnerId),
      data: {
        ...RELEASE,
        status: 'COMPLETED',
        progress: 100,
        stage: null,
        storageKey: key,
        fileName: fileNameFor(report.title, report.createdAt, file.extension),
        fileSize: file.buffer.length,
        checksum: file.checksum,
        summary: file.summary as unknown as Prisma.InputJsonValue,
        completedAt: now,
        expiresAt: new Date(now.getTime() + config.retentionMs),
      },
    });
    if (count !== 1) throw new LockLostError();
    return 'COMPLETED';
  } catch (error) {
    if (key && storage) await storage.delete(key).catch(() => undefined);
    if (error instanceof LockLostError) return 'LOST';
    const code: ReportErrorCode = error instanceof ReportError ? error.code : error instanceof TimeoutError ? 'TIMED_OUT' : 'INTERNAL';
    // Unexpected errors may be temporary (a database hiccup); known ones say whether they are.
    const retry = error instanceof ReportError ? error.retry : !(error instanceof TimeoutError);
    if (!(error instanceof ReportError) && !(error instanceof TimeoutError)) console.error(`[reports] report ${report.id} failed:`, error instanceof Error ? error.message : 'unknown error');
    if (retry && report.attempts < report.maxAttempts) {
      const delay = config.retryBaseMs * 2 ** (report.attempts - 1);
      const { count } = await db.report.updateMany({ where: held(report, runnerId), data: { ...RELEASE, status: 'PENDING', runAfter: new Date(Date.now() + delay), progress: 0, stage: null, errorCode: code, errorMessage: REPORT_ERROR_MESSAGE[code] } });
      return count === 1 ? 'RETRY' : 'LOST';
    }
    const { count } = await db.report.updateMany({ where: held(report, runnerId), data: { ...RELEASE, status: 'FAILED', stage: null, errorCode: code, errorMessage: REPORT_ERROR_MESSAGE[code], completedAt: new Date() } });
    return count === 1 ? 'FAILED' : 'LOST';
  } finally {
    clearInterval(beat);
    if (timer) clearTimeout(timer);
  }
}

/** Claims and generates one report. Null when nothing is runnable. */
export async function processNextReport(runnerId: string, options: { reportId?: string; config?: ReportConfig; storage?: ReportStorage | null } = {}): Promise<{ reportId: string; outcome: ReportOutcome } | null> {
  const report = await claimReport(runnerId, options.reportId);
  if (!report) return null;
  const outcome = await runReport(report, runnerId, options.config, options.storage === undefined ? reportStorage() : options.storage);
  return { reportId: report.id, outcome };
}

/**
 * Reports whose runner died (no heartbeat for `staleMs`) go back to the queue, or fail when they
 * have no attempts left. Safe to call from every runner at any time.
 */
export const recoverStaleReports = systemService(
async function recoverStaleReports(staleMs: number): Promise<{ requeued: number; failed: number }> {
  const requeued = await db.$executeRaw(Prisma.sql`
    UPDATE reports SET status = 'PENDING', locked_at = NULL, locked_by = NULL, run_after = now(), progress = 0, stage = NULL,
      error_code = 'RUNNER_LOST', error_message = ${REPORT_ERROR_MESSAGE.RUNNER_LOST}, updated_at = now()
    WHERE status = 'GENERATING' AND locked_at < now() - make_interval(secs => ${staleMs / 1000}) AND attempts < max_attempts`);
  const failed = await db.$executeRaw(Prisma.sql`
    UPDATE reports SET status = 'FAILED', locked_at = NULL, locked_by = NULL, stage = NULL, completed_at = now(),
      error_code = 'RUNNER_LOST', error_message = ${REPORT_ERROR_MESSAGE.RUNNER_LOST}, updated_at = now()
    WHERE status = 'GENERATING' AND locked_at < now() - make_interval(secs => ${staleMs / 1000}) AND attempts >= max_attempts`);
  return { requeued, failed };
}
);

/**
 * Removes the files of reports past their retention and marks them EXPIRED. Scoped to one
 * organization when `where` names it; otherwise (the worker's sweep) it covers every organization.
 */
export function expireReports(storage: ReportStorage | null = reportStorage(), where: Prisma.ReportWhereInput = {}): Promise<number> {
  return where.organizationId && typeof where.organizationId === 'string'
    ? asTenant(where.organizationId, () => expireReportsIn(storage, where))
    : asSystem(() => expireReportsIn(storage, where));
}

async function expireReportsIn(storage: ReportStorage | null, where: Prisma.ReportWhereInput): Promise<number> {
  const due = await db.report.findMany({ where: { ...where, status: 'COMPLETED', expiresAt: { lte: new Date() } }, select: { id: true, storageKey: true }, take: 200 });
  let expired = 0;
  for (const report of due) {
    if (report.storageKey && storage) {
      try {
        await storage.delete(report.storageKey);
      } catch {
        continue;
      }
    }
    const { count } = await db.report.updateMany({ where: { id: report.id, status: 'COMPLETED' }, data: { status: 'EXPIRED', storageKey: null } });
    expired += count;
  }
  return expired;
}

/** Transliterated, lower-case and bounded: safe in every file system and in a Content-Disposition header. */
export function fileNameFor(title: string, createdAt: Date, extension: string): string {
  const map: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'c', Ğ: 'g', İ: 'i', Ö: 'o', Ş: 's', Ü: 'u' };
  const base = title
    .replace(/[çğıöşüÇĞİÖŞÜ]/g, (char) => map[char] ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return `${base || 'report'}-${createdAt.toISOString().slice(0, 10)}.${extension}`;
}

/** Generates the given report in this process, if no other runner has taken it. Errors are logged, never thrown. */
export async function runReportInline(reportId: string): Promise<void> {
  try {
    await processNextReport(`web:${process.pid}`, { reportId });
  } catch (error) {
    console.error('[reports] inline generation failed:', error instanceof Error ? error.message : 'unknown error');
  }
}
