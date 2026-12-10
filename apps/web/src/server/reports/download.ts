import 'server-only';

import { NextResponse } from 'next/server';

import { openReportFile, ReportGone } from '@/modules/reports/service';
import { getAppContext, getSession } from '../auth/session';
import { AppError } from '../errors';

const STATUS: Record<AppError['code'], number> = { UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, INVALID: 400, UNAVAILABLE: 503, RATE_LIMITED: 429 };
const TYPE = { PDF: 'application/pdf', CSV: 'text/csv; charset=utf-8', JSON: 'application/json; charset=utf-8' } as const;

const error = (code: string, status: number, message?: string) => NextResponse.json({ error: code, ...(message ? { message } : {}) }, { status, headers: { 'cache-control': 'no-store' } });

/** `attachment` with an ASCII name and the RFC 5987 form; the stored name is already ASCII-safe. */
export function contentDisposition(fileName: string): string {
  const ascii = fileName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'report';
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(ascii)}`;
}

export async function downloadResponse(reportId: string): Promise<Response> {
  if (!(await getSession())) return error('UNAUTHENTICATED', 401);
  try {
    const { tenant } = await getAppContext();
    const file = await openReportFile(tenant, reportId);
    const headers: Record<string, string> = {
      'content-type': TYPE[file.format],
      'content-disposition': contentDisposition(file.fileName),
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      'referrer-policy': 'no-referrer',
    };
    if (file.size) headers['content-length'] = String(file.size);
    if (file.checksum) headers['x-checksum-sha256'] = file.checksum;
    return new Response(file.stream, { status: 200, headers });
  } catch (caught) {
    if (caught instanceof ReportGone) return error('EXPIRED', 410, caught.message);
    if (caught instanceof AppError) return error(caught.code, STATUS[caught.code], caught.message);
    throw caught;
  }
}
