import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { DEBT_RULES } from '@cdr/analysis-engine';
import { tr } from '@/lib/i18n/tr';
import { CSV_BOM, csvField, csvRow, CsvWriter, neutralizeFormula } from '@/modules/reports/csv';
import { createReportSchema, REPORT_SPEC, REPORT_TYPES } from '@/modules/reports/schemas';
import { storageStatus } from '@/server/reports/config';
import { contentDisposition } from '@/server/reports/download';
import { assertStorageKey, LocalReportStorage, S3ReportStorage, signS3Request, storageKeyFor } from '@/server/reports/storage';

/* Export building blocks without a database: CSV encoding, storage adapters, request validation. */

describe('CSV', () => {
  it('quotes separators, quotes and line breaks', () => {
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('a;b', 'SEMICOLON')).toBe('"a;b"');
    expect(csvField('a;b', 'COMMA')).toBe('a;b');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('two\nlines')).toBe('"two\nlines"');
    expect(csvField('cr\rlf')).toBe('"cr\rlf"');
    expect(csvField(null)).toBe('');
    expect(csvField(undefined)).toBe('');
    expect(csvField(Number.NaN)).toBe('');
    expect(csvField(true)).toBe('true');
    expect(csvRow(['a', 1, null])).toBe('a,1,\r\n');
  });

  it('keeps Turkish text as UTF-8 with a byte order mark', () => {
    const writer = new CsvWriter('SEMICOLON', ['başlık']);
    writer.write(['Çok karmaşık fonksiyon: ığüşöç ĞÜŞİÖÇ']);
    const buffer = writer.end();
    expect(buffer.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(buffer.toString('utf8')).toBe(`${CSV_BOM}başlık\r\nÇok karmaşık fonksiyon: ığüşöç ĞÜŞİÖÇ\r\n`);
  });

  it('neutralizes formulas without changing normal values', () => {
    for (const value of ['=1+1', '+1', '-1+2', '@SUM(A1)', '\t=1', '\r=1', '  =1', '\n=cmd', '=HYPERLINK("http://x")']) expect(neutralizeFormula(value), JSON.stringify(value)).toBe(`'${value}`);
    for (const value of ['src/app.ts', 'a=b', 'Long function', 'e-mail', '1-2', '', 'ığüş']) expect(neutralizeFormula(value)).toBe(value);
    // Computed numbers are numbers, not text: a negative delta stays usable.
    expect(csvField(-5)).toBe('-5');
    expect(csvField(-0.25)).toBe('-0.25');
    // A neutralized value is still quoted when it needs to be.
    expect(csvField('=a,b')).toBe(`"'=a,b"`);
    expect(csvField('-"x"')).toBe(`"'-""x"""`);
  });

  it('writes large files in chunks', () => {
    const writer = new CsvWriter('COMMA', ['id', 'path', 'value']);
    const started = performance.now();
    for (let index = 0; index < 100_000; index += 1) writer.write([index, `src/module-${index}/file.ts`, index % 2 ? '=danger' : 'safe']);
    const buffer = writer.end();
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(writer.rows).toBe(100_000);
    const lines = buffer.toString('utf8').split('\r\n');
    expect(lines).toHaveLength(100_002);
    expect(lines[2]).toBe(`1,src/module-1/file.ts,'=danger`);
  });
});

describe('report storage', () => {
  const key = storageKeyFor({ organizationId: 'Org1', projectId: 'proj2', id: 'rep3' }, 'pdf');

  it('accepts only keys the application builds', () => {
    expect(key).toBe('org1/proj2/rep3.pdf');
    for (const bad of ['../etc/passwd', '/abs/a/b.pdf', 'a/b/../c.pdf', 'a/b/c.exe', 'a/b/c', 'a\\b\\c.pdf', 'a/b/c.pdf/..', 'a/b/c d.pdf', 'a/b/c/d.pdf', '']) expect(() => assertStorageKey(bad), bad).toThrow();
    expect(() => storageKeyFor({ organizationId: '..', projectId: 'p', id: 'r' }, 'pdf')).toThrow();
  });

  it('never falls back to a local directory in production', () => {
    const none = { REPORT_STORAGE_DRIVER: undefined, REPORT_STORAGE_DIR: undefined, REPORT_S3_ENDPOINT: undefined, REPORT_S3_REGION: undefined, REPORT_S3_BUCKET: undefined, REPORT_S3_ACCESS_KEY_ID: undefined, REPORT_S3_SECRET_ACCESS_KEY: undefined, REPORT_S3_FORCE_PATH_STYLE: undefined };
    expect(storageStatus({ ...none, NODE_ENV: 'production' })).toEqual({ ready: false, reason: 'NOT_CONFIGURED_FOR_PRODUCTION' });
    expect(storageStatus({ ...none, NODE_ENV: 'development' })).toMatchObject({ ready: true, settings: { driver: 'local' } });
    expect(storageStatus({ ...none, NODE_ENV: 'production', REPORT_STORAGE_DIR: '/var/lib/cdr/reports' })).toEqual({ ready: true, settings: { driver: 'local', directory: '/var/lib/cdr/reports' } });
    expect(storageStatus({ ...none, NODE_ENV: 'production', REPORT_STORAGE_DRIVER: 's3', REPORT_S3_REGION: 'eu-central-1', REPORT_S3_BUCKET: 'b', REPORT_S3_ACCESS_KEY_ID: 'i', REPORT_S3_SECRET_ACCESS_KEY: 's' })).toMatchObject({ ready: true, settings: { driver: 's3', bucket: 'b', forcePathStyle: false } });
  });

  it('stores local files privately, atomically and inside its directory', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'cdr-reports-'));
    try {
      const storage = new LocalReportStorage(directory);
      await storage.put(key, Buffer.from('%PDF-1.7 test'));
      expect((await stat(path.join(directory, key))).mode & 0o777).toBe(0o600);
      expect((await stat(path.join(directory, 'org1'))).mode & 0o777).toBe(0o700);
      expect(await readdir(path.join(directory, 'org1/proj2'))).toEqual(['rep3.pdf']);
      expect(await new Response(await storage.get(key)).text()).toBe('%PDF-1.7 test');
      await expect(storage.get('../../etc/passwd')).rejects.toThrow();
      await storage.delete(key);
      expect(await storage.get(key)).toBeNull();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('signs S3 requests with Signature Version 4', () => {
    // The GET example of the AWS Signature Version 4 documentation for S3.
    const headers = signS3Request(
      { driver: 's3', endpoint: null, region: 'us-east-1', bucket: 'examplebucket', accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', forcePathStyle: false },
      { method: 'GET', url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'), payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', headers: { Range: 'bytes=0-9' }, now: new Date('2013-05-24T00:00:00Z') },
    );
    expect(headers.authorization).toBe('AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  });

  it('talks to an S3-compatible store with private, signed requests', async () => {
    const calls: { url: string; method: string; headers: Record<string, string> }[] = [];
    const objects = new Map<string, string>();
    const fake = (async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method, headers: init?.headers as Record<string, string> });
      if (method === 'PUT') objects.set(url, Buffer.from(init?.body as Uint8Array).toString());
      if (method === 'DELETE') objects.delete(url);
      if (method === 'GET') return objects.has(url) ? new Response(objects.get(url)) : new Response('', { status: 404 });
      return new Response('', { status: 200 });
    }) as typeof fetch;
    const storage = new S3ReportStorage({ driver: 's3', endpoint: 'https://minio.internal:9000', region: 'eu-central-1', bucket: 'reports', accessKeyId: 'id', secretAccessKey: 'secret', forcePathStyle: true }, fake);
    await storage.put(key, Buffer.from('a,b'), 'text/csv');
    expect(await new Response(await storage.get(key)).text()).toBe('a,b');
    await storage.delete(key);
    expect(await storage.get(key)).toBeNull();
    expect(calls[0]?.url).toBe('https://minio.internal:9000/reports/org1/proj2/rep3.pdf');
    for (const call of calls) {
      expect(call.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=id\//);
      expect(Object.keys(call.headers).some((name) => name.toLowerCase() === 'x-amz-acl')).toBe(false);
      expect(call.url).not.toContain('X-Amz-Signature');
    }
    const failing = new S3ReportStorage({ driver: 's3', endpoint: 'https://s3.example', region: 'r', bucket: 'b', accessKeyId: 'i', secretAccessKey: 's', forcePathStyle: false }, (async () => new Response('', { status: 403 })) as typeof fetch);
    await expect(failing.put(key, Buffer.from('x'), 'text/csv')).rejects.toThrow('HTTP 403');
  });
});

describe('report requests', () => {
  it('offer only the formats, sections and tables of each type', () => {
    for (const type of REPORT_TYPES) {
      for (const format of ['PDF', 'CSV', 'JSON'] as const) {
        const result = createReportSchema.safeParse({ type, format, title: 'x' });
        expect(result.success, `${type} ${format}`).toBe(REPORT_SPEC[type].formats.includes(format));
      }
    }
    expect(createReportSchema.safeParse({ type: 'ANALYSIS', format: 'CSV', title: 'x', csvDataset: 'TRENDS' }).success).toBe(false);
    expect(createReportSchema.safeParse({ type: 'COMPARISON', format: 'PDF', title: 'x', severities: ['HIGH'] }).success).toBe(false);
    expect(createReportSchema.safeParse({ type: 'ANALYSIS', format: 'PDF', title: 'x', idempotencyKey: '../../x' }).success).toBe(false);
    expect(createReportSchema.safeParse({ type: 'ANALYSIS', format: 'PDF', title: 'x', tz: 'Mars/Olympus' }).success).toBe(false);
  });

  it('send downloads as attachments with a safe file name', () => {
    expect(contentDisposition('calisma-raporu-2026-12-09.pdf')).toBe(`attachment; filename="calisma-raporu-2026-12-09.pdf"; filename*=UTF-8''calisma-raporu-2026-12-09.pdf`);
    expect(contentDisposition('a"; filename="evil.html')).not.toContain('"evil');
    expect(contentDisposition('../x\r\ny.pdf')).toBe(`attachment; filename=".._x__y.pdf"; filename*=UTF-8''.._x__y.pdf`);
  });

  it('explain every rule in Turkish', () => {
    for (const rule of DEBT_RULES) {
      expect(tr[rule.description], rule.id).toBeDefined();
      expect(tr[rule.name], rule.id).toBeDefined();
    }
  });
});
