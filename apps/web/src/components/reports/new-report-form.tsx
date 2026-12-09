'use client';

import { useRouter } from 'next/navigation';
import { useId, useMemo, useState, type ReactNode } from 'react';

import { CATEGORY_LABEL, SEVERITY_META } from '@/components/analysis/meta';
import { ANALYTICS_RANGE_LABEL } from '@/components/analytics/labels';
import { FormAlert } from '@/components/auth/form-parts';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useI18n } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';
import { ANALYTICS_RANGES } from '@/modules/analytics/schemas';
import { CATEGORY_VALUES, createReportSchema, REPORT_SPEC, REPORT_TYPES, SEVERITY_VALUES, TITLE_MAX, usesAnalysis, usesRange, type CsvDataset, type ReportFormat, type ReportType } from '@/modules/reports/schemas';
import type { ReportFormOptions } from '@/modules/reports/service';
import { CSV_DATASET_LABEL, FORMAT_DESCRIPTION, FORMAT_LABEL, REPORT_SECTION_LABEL, REPORT_TYPE_DESCRIPTION, REPORT_TYPE_LABEL } from './labels';

/*
 * The new-report form. Every choice is limited by REPORT_SPEC, the table the server validates
 * against, so it offers only combinations the server accepts; the server validates again anyway.
 */

type Preview =
  | { ready: true; storage: boolean; analyses: { id: string; number: number; branch: string | null; finishedAt: string | null }[]; sections: string[]; csvDataset: CsvDataset | null; delimiter: 'COMMA' | 'SEMICOLON'; branch: string | null; methodologyVersion: number | null }
  | { ready: false; reason: string; message: string };

const field = 'focus-ring h-(--control-md) w-full rounded-md border border-border bg-surface px-2.5 text-label text-fg';

function Step({ number, title, description, children }: { number: number; title: string; description?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <Card>
      <section aria-labelledby={id} className="contents">
        <CardHeader>
          <CardTitle>
            <span id={id} className="flex items-center gap-2">
              <span className="flex size-6 items-center justify-center rounded-full bg-accent-subtle text-caption text-accent-text" aria-hidden>{number}</span>
              {title}
            </span>
          </CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-3 pb-4">{children}</CardContent>
      </section>
    </Card>
  );
}

function Labeled({ label, error, children }: { label: string; error?: string | undefined; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-caption text-fg-muted">
      {label}
      {children}
      {error ? <span role="alert" className="text-danger-text">{error}</span> : null}
    </label>
  );
}

function Toggle({ checked, onChange, children }: { checked: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <label className={cn('flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-label', checked ? 'border-accent bg-accent-subtle text-fg' : 'border-border text-fg-muted hover:bg-surface-hover')}>
      <input type="checkbox" className="accent-(--color-accent)" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {children}
    </label>
  );
}

export function NewReportForm({ options }: { options: ReportFormOptions }) {
  const { t, f, locale } = useI18n();
  const router = useRouter();
  const [type, setType] = useState<ReportType>('ANALYSIS');
  const spec = REPORT_SPEC[type];
  const [format, setFormat] = useState<ReportFormat>('PDF');
  const [analysisId, setAnalysisId] = useState('');
  const [baseAnalysisId, setBaseAnalysisId] = useState('');
  const [branch, setBranch] = useState(options.defaultBranch ?? '');
  const [range, setRange] = useState<(typeof ANALYTICS_RANGES)[number]>('90d');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [severities, setSeverities] = useState<string[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [issueScope, setIssueScope] = useState<'UNRESOLVED' | 'ALL'>('UNRESOLVED');
  const [sections, setSections] = useState<string[]>([...spec.sections]);
  const [csvDataset, setCsvDataset] = useState<string>('');
  const [delimiter, setDelimiter] = useState<'COMMA' | 'SEMICOLON'>(locale === 'tr' ? 'SEMICOLON' : 'COMMA');
  const [title, setTitle] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<'preview' | 'create' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [idempotencyKey] = useState(() => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`).replace(/[^A-Za-z0-9_-]/g, ''));

  const day = new Intl.DateTimeFormat(f.tag, { year: 'numeric', month: 'short', day: 'numeric' });
  const analyses = options.analyses.filter((analysis) => analysis.scored && (!branch || analysis.branch === branch));
  const branchAnalyses = useMemo(() => options.analyses.filter((analysis) => analysis.scored), [options.analyses]);
  const label = (analysis: (typeof options.analyses)[number]) => `#${analysis.number} · ${analysis.branch ?? '—'}${analysis.commitSha ? ` · ${analysis.commitSha}` : ''}${analysis.finishedAt ? ` · ${day.format(new Date(analysis.finishedAt))}` : ''}`;
  const defaultTitle = `${t(REPORT_TYPE_LABEL[type])} — ${options.project.name}`;

  const chooseType = (next: ReportType) => {
    setType(next);
    const nextSpec = REPORT_SPEC[next];
    if (!nextSpec.formats.includes(format)) setFormat(nextSpec.formats[0] as ReportFormat);
    setSections([...nextSpec.sections]);
    if (nextSpec.filters === 'NONE') {
      setSeverities([]);
      setCategories([]);
    }
    if (nextSpec.filters === 'ONE') {
      setSeverities((current) => current.slice(0, 1));
      setCategories((current) => current.slice(0, 1));
    }
    setCsvDataset('');
    setPreview(null);
  };

  const body = () => ({
    type,
    format,
    title: title.trim() || defaultTitle,
    ...(usesAnalysis(type) && analysisId ? { analysisId } : {}),
    ...(type === 'COMPARISON' && baseAnalysisId ? { baseAnalysisId } : {}),
    ...(branch ? { branch } : {}),
    ...(usesRange(type) ? { range, ...(range === 'custom' ? { from, to } : {}) } : {}),
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    severities,
    categories,
    sections: sections.length === spec.sections.length ? [] : sections,
    issueScope,
    ...(format === 'CSV' && csvDataset ? { csvDataset } : {}),
    ...(format === 'CSV' ? { delimiter } : {}),
    locale,
    idempotencyKey,
  });

  const validate = () => {
    const parsed = createReportSchema.safeParse(body());
    const next: Record<string, string> = {};
    if (!parsed.success) for (const issue of parsed.error.issues) next[String(issue.path[0] ?? 'form')] ??= t(issue.message);
    if (sections.length === 0) next.sections = t('Choose at least one section.');
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const send = async (path: string) => {
    const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body()) });
    const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: response.ok, json };
  };

  const runPreview = async () => {
    if (!validate()) return;
    setBusy('preview');
    setFailure(null);
    try {
      const { ok, json } = await send(`/api/projects/${options.project.id}/reports/preview`);
      if (!ok) setFailure(t(String(json.message ?? 'The preview could not be loaded.')));
      else setPreview(json as Preview);
    } catch {
      setFailure(t('The preview could not be loaded.'));
    } finally {
      setBusy(null);
    }
  };

  const create = async () => {
    if (!validate()) return;
    setBusy('create');
    setFailure(null);
    try {
      const { ok, json } = await send(`/api/projects/${options.project.id}/reports`);
      if (!ok) {
        setFailure(t(String(json.message ?? 'The report could not be created.')));
        setBusy(null);
        return;
      }
      router.push(`/projects/${options.project.id}/reports/${String(json.id)}`);
    } catch {
      setFailure(t('The report could not be created.'));
      setBusy(null);
    }
  };

  const toggle = (list: string[], value: string, on: boolean, single: boolean) => (on ? (single ? [value] : [...list, value]) : list.filter((item) => item !== value));

  if (branchAnalyses.length === 0) {
    return <FormAlert tone="info" title={t('No completed analysis yet')}>{t('Reports are made from completed analyses. Run an analysis of this project first.')}</FormAlert>;
  }

  let step = 0;
  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void create();
      }}
      onChange={() => setPreview(null)}
    >
      {!options.storage ? <FormAlert tone="warning">{t('Report storage is not configured on this server. Reports cannot be generated until an administrator sets it up.')}</FormAlert> : null}

      <Step number={++step} title={t('Report type')}>
        <div role="radiogroup" aria-label={t('Report type')} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {REPORT_TYPES.map((value) => (
            <label key={value} className={cn('flex cursor-pointer flex-col gap-1 rounded-md border p-3', type === value ? 'border-accent bg-accent-subtle' : 'border-border hover:bg-surface-hover')}>
              <span className="flex items-center gap-2 text-label font-medium text-fg">
                <input type="radio" name="type" value={value} checked={type === value} onChange={() => chooseType(value)} className="accent-(--color-accent)" />
                {t(REPORT_TYPE_LABEL[value])}
              </span>
              <span className="text-caption text-fg-muted">{t(REPORT_TYPE_DESCRIPTION[value])}</span>
            </label>
          ))}
        </div>
      </Step>

      <Step number={++step} title={t('Source')} description={usesRange(type) && usesAnalysis(type) ? t('The latest analysis is described in detail; the date range gives the change over time.') : usesRange(type) ? t('The analyses of one branch within a date range.') : type === 'COMPARISON' ? t('Two analyses of the project. Analyses scored with different methodology versions are compared without their scores.') : t('One completed analysis.')}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Labeled label={t('Branch')} error={errors.branch}>
            <select className={field} value={branch} onChange={(event) => { setBranch(event.target.value); setAnalysisId(''); setBaseAnalysisId(''); }}>
              {options.branches.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </Labeled>
          {usesAnalysis(type) ? (
            <Labeled label={type === 'COMPARISON' ? t('Later analysis') : t('Analysis')} error={errors.analysisId}>
              <select className={field} value={analysisId} onChange={(event) => setAnalysisId(event.target.value)}>
                <option value="">{t('Latest completed analysis')}</option>
                {analyses.map((analysis) => <option key={analysis.id} value={analysis.id}>{label(analysis)}</option>)}
              </select>
            </Labeled>
          ) : null}
          {type === 'COMPARISON' ? (
            <Labeled label={t('Earlier analysis')} error={errors.baseAnalysisId}>
              <select className={field} value={baseAnalysisId} onChange={(event) => setBaseAnalysisId(event.target.value)}>
                <option value="">{t('The analysis before it')}</option>
                {branchAnalyses.filter((analysis) => analysis.id !== analysisId).map((analysis) => <option key={analysis.id} value={analysis.id}>{label(analysis)}</option>)}
              </select>
            </Labeled>
          ) : null}
          {usesRange(type) ? (
            <Labeled label={t('Date range')} error={errors.range}>
              <select className={field} value={range} onChange={(event) => setRange(event.target.value as typeof range)}>
                {ANALYTICS_RANGES.map((value) => <option key={value} value={value}>{t(ANALYTICS_RANGE_LABEL[value])}</option>)}
              </select>
            </Labeled>
          ) : null}
          {usesRange(type) && range === 'custom' ? (
            <>
              <Labeled label={t('From')} error={errors.from}>
                <input type="date" className={field} value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
              </Labeled>
              <Labeled label={t('To')} error={errors.to}>
                <input type="date" className={field} value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
              </Labeled>
            </>
          ) : null}
        </div>
      </Step>

      {spec.filters !== 'NONE' ? (
        <Step number={++step} title={t('Filters')} description={spec.filters === 'ONE' ? t('Narrow the trends to one severity and one category at most.') : t('Narrow the issue lists. The score and the totals always cover the whole analysis.')}>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-caption text-fg-muted">{t('Severity')}</legend>
            <div className="flex flex-wrap gap-2">
              {SEVERITY_VALUES.map((value) => <Toggle key={value} checked={severities.includes(value)} onChange={(on) => setSeverities((current) => toggle(current, value, on, spec.filters === 'ONE'))}>{t(SEVERITY_META[value].label)}</Toggle>)}
            </div>
          </fieldset>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-caption text-fg-muted">{t('Category')}</legend>
            <div className="flex flex-wrap gap-2">
              {CATEGORY_VALUES.map((value) => <Toggle key={value} checked={categories.includes(value)} onChange={(on) => setCategories((current) => toggle(current, value, on, spec.filters === 'ONE'))}>{t(CATEGORY_LABEL[value])}</Toggle>)}
            </div>
          </fieldset>
          {errors.severities ? <p role="alert" className="text-caption text-danger-text">{errors.severities}</p> : null}
          {spec.filters === 'MANY' ? (
            <Labeled label={t('Issues')}>
              <select className={cn(field, 'sm:max-w-80')} value={issueScope} onChange={(event) => setIssueScope(event.target.value as 'UNRESOLVED' | 'ALL')}>
                <option value="UNRESOLVED">{t('Unresolved issues only')}</option>
                <option value="ALL">{t('Every detected issue, with its status')}</option>
              </select>
            </Labeled>
          ) : null}
        </Step>
      ) : null}

      {format !== 'CSV' ? (
        <Step number={++step} title={t('Sections')} description={format === 'JSON' ? t('The JSON export always holds every field; sections apply to the PDF.') : undefined}>
          <div className="flex flex-wrap gap-2">
            {spec.sections.map((value) => <Toggle key={value} checked={sections.includes(value)} onChange={(on) => setSections((current) => spec.sections.filter((item) => (item === value ? on : current.includes(item))))}>{t(REPORT_SECTION_LABEL[value] ?? value)}</Toggle>)}
          </div>
          {errors.sections ? <p role="alert" className="text-caption text-danger-text">{errors.sections}</p> : null}
        </Step>
      ) : null}

      <Step number={++step} title={t('Format and title')}>
        <div role="radiogroup" aria-label={t('Format')} className="grid gap-2 sm:grid-cols-3">
          {spec.formats.map((value) => (
            <label key={value} className={cn('flex cursor-pointer flex-col gap-1 rounded-md border p-3', format === value ? 'border-accent bg-accent-subtle' : 'border-border hover:bg-surface-hover')}>
              <span className="flex items-center gap-2 text-label font-medium text-fg">
                <input type="radio" name="format" value={value} checked={format === value} onChange={() => setFormat(value)} className="accent-(--color-accent)" />
                {FORMAT_LABEL[value]}
              </span>
              <span className="text-caption text-fg-muted">{t(FORMAT_DESCRIPTION[value])}</span>
            </label>
          ))}
        </div>
        {format === 'CSV' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Labeled label={t('Table')}>
              <select className={field} value={csvDataset || spec.csv[0]} onChange={(event) => setCsvDataset(event.target.value)}>
                {spec.csv.map((value) => <option key={value} value={value}>{t(CSV_DATASET_LABEL[value])}</option>)}
              </select>
            </Labeled>
            <Labeled label={t('Column separator')}>
              <select className={field} value={delimiter} onChange={(event) => setDelimiter(event.target.value as 'COMMA' | 'SEMICOLON')}>
                <option value="SEMICOLON">{t('Semicolon (Excel in Turkish and most European languages)')}</option>
                <option value="COMMA">{t('Comma')}</option>
              </select>
            </Labeled>
          </div>
        ) : null}
        <Labeled label={t('Title')} error={errors.title}>
          <input className={field} value={title} maxLength={TITLE_MAX} placeholder={defaultTitle} onChange={(event) => setTitle(event.target.value)} />
        </Labeled>
      </Step>

      {preview ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('Preview')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 pb-4 text-label">
            {preview.ready ? (
              <>
                <p className="text-fg-muted">{t('{count} analyses will be read:', { count: preview.analyses.length })} {preview.analyses.map((analysis) => `#${analysis.number}`).join(', ')}</p>
                {format === 'CSV' ? <p className="text-fg-muted">{t('Table: {table}', { table: preview.csvDataset ? t(CSV_DATASET_LABEL[preview.csvDataset]) : '—' })}</p> : <p className="text-fg-muted">{t('Sections: {sections}', { sections: preview.sections.map((section) => t(REPORT_SECTION_LABEL[section] ?? section)).join(', ') })}</p>}
                {preview.methodologyVersion !== null ? <p className="text-fg-muted">{t('Score methodology v{version}', { version: preview.methodologyVersion })}</p> : null}
                {!preview.storage ? <p className="text-warning-text">{t('Report storage is not configured on this server. Reports cannot be generated until an administrator sets it up.')}</p> : null}
              </>
            ) : (
              <p className="text-warning-text">{t(preview.message)}</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {failure ? <FormAlert tone="danger">{failure}</FormAlert> : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" onClick={runPreview} loading={busy === 'preview'} disabled={busy !== null}>
          {t('Preview')}
        </Button>
        <Button type="submit" variant="primary" loading={busy === 'create'} disabled={busy !== null || !options.storage}>
          {t('Generate report')}
        </Button>
      </div>
    </form>
  );
}
