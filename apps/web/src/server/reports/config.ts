import 'server-only';

import path from 'node:path';

import { serverEnv, type ServerEnv } from '../env';

export type ReportConfig = {
  /** Wall-clock limit of one generation attempt. */
  timeoutMs: number;
  /** Attempts per report, counting the first. */
  maxAttempts: number;
  /** How often a runner refreshes its lock. */
  heartbeatMs: number;
  /** A generating report whose lock is older than this belongs to a dead runner. */
  staleLockMs: number;
  /** First retry delay after a temporary failure; doubles per attempt. */
  retryBaseMs: number;
  /** How long a completed report can be downloaded. */
  retentionMs: number;
  /** Whether the web process generates reports after answering the request. */
  inlineRunner: boolean;
};

export function reportConfig(): ReportConfig {
  const env = serverEnv();
  return {
    timeoutMs: (env.REPORT_TIMEOUT_SECONDS ?? 300) * 1000,
    maxAttempts: env.REPORT_MAX_ATTEMPTS ?? 3,
    heartbeatMs: 10_000,
    staleLockMs: 60_000,
    retryBaseMs: 15_000,
    retentionMs: (env.REPORT_RETENTION_DAYS ?? 30) * 86_400_000,
    inlineRunner: env.REPORT_INLINE_RUNNER !== 'false',
  };
}

export type StorageSettings =
  | { driver: 'local'; directory: string }
  | { driver: 's3'; endpoint: string | null; region: string; bucket: string; accessKeyId: string; secretAccessKey: string; forcePathStyle: boolean };

export type StorageStatus = { ready: true; settings: StorageSettings } | { ready: false; reason: 'NOT_CONFIGURED_FOR_PRODUCTION' };

/**
 * Where report files go. Development falls back to a local directory outside every served folder.
 * Production never falls back: a deployment must choose its storage, because a local directory is
 * lost on redeploy and is not shared between instances.
 */
export function storageStatus(env: Pick<ServerEnv, 'NODE_ENV' | 'REPORT_STORAGE_DRIVER' | 'REPORT_STORAGE_DIR' | 'REPORT_S3_ENDPOINT' | 'REPORT_S3_REGION' | 'REPORT_S3_BUCKET' | 'REPORT_S3_ACCESS_KEY_ID' | 'REPORT_S3_SECRET_ACCESS_KEY' | 'REPORT_S3_FORCE_PATH_STYLE'> = serverEnv()): StorageStatus {
  if (env.REPORT_STORAGE_DRIVER === 's3') {
    return {
      ready: true,
      settings: {
        driver: 's3',
        endpoint: env.REPORT_S3_ENDPOINT ?? null,
        region: env.REPORT_S3_REGION as string,
        bucket: env.REPORT_S3_BUCKET as string,
        accessKeyId: env.REPORT_S3_ACCESS_KEY_ID as string,
        secretAccessKey: env.REPORT_S3_SECRET_ACCESS_KEY as string,
        forcePathStyle: env.REPORT_S3_FORCE_PATH_STYLE === 'true',
      },
    };
  }
  if (env.REPORT_STORAGE_DIR) return { ready: true, settings: { driver: 'local', directory: path.resolve(env.REPORT_STORAGE_DIR) } };
  if (env.NODE_ENV === 'production') return { ready: false, reason: 'NOT_CONFIGURED_FOR_PRODUCTION' };
  return { ready: true, settings: { driver: 'local', directory: path.resolve(process.cwd(), '.data', 'reports') } };
}
