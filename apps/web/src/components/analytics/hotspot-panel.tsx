'use client';

import { useRef, useState } from 'react';

import { FilePath } from '@/components/analysis/file-path';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useI18n } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';
import type { Serialized } from '@/lib/serialized';
import type { FileHistory, HotspotHistory } from '@/modules/analytics/service';
import { TrendChart, type ChartSeries } from './trend-chart';

type Hotspot = HotspotHistory['files'][number];
type History = Serialized<FileHistory>;
type State = { status: 'idle' } | { status: 'loading'; path: string } | { status: 'ready'; path: string; history: History } | { status: 'error'; path: string };

const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'] as const;

/**
 * Files with the most unresolved issues in the latest analysis. Choosing a file loads its history
 * from the server for the same range and filters.
 */
export function HotspotPanel({ projectId, files, query, timeZone, severityLabels, hasPrevious }: { projectId: string; files: Hotspot[]; query: string; timeZone: string; severityLabels: Record<(typeof SEVERITIES)[number], string>; hasPrevious: boolean }) {
  const { t, f } = useI18n();
  const [state, setState] = useState<State>({ status: 'idle' });
  const latest = useRef(0);

  const select = async (path: string) => {
    const request = (latest.current += 1);
    setState({ status: 'loading', path });
    try {
      const params = new URLSearchParams(query);
      params.set('path', path);
      const response = await fetch(`/api/projects/${projectId}/analytics/file?${params.toString()}`, { headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error(String(response.status));
      const history = (await response.json()) as History;
      if (latest.current === request) setState({ status: 'ready', path, history });
    } catch {
      if (latest.current === request) setState({ status: 'error', path });
    }
  };

  const selected = state.status === 'idle' ? null : state.path;
  const series: ChartSeries[] = SEVERITIES.map((severity) => ({ key: severity, label: severityLabels[severity], color: `var(--color-severity-${severity.toLowerCase()})`, kind: 'bar', stack: 'issues' }));
  const complexity: ChartSeries[] = [{ key: 'maxComplexity', label: t('Maximum cyclomatic complexity'), color: 'var(--color-chart-1)', kind: 'line' }];
  const date = (value: string | null) => (value ? f.formatDate(value) : '—');

  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-x-auto">
        <Table label={t('Files with the most unresolved issues')} density="compact">
          <TableHeader>
            <TableRow>
              <TableHead>{t('File')}</TableHead>
              <TableHead align="right">{t('Issues')}</TableHead>
              <TableHead align="right">{t('Previous')}</TableHead>
              <TableHead>{t('Severity')}</TableHead>
              <TableHead align="right">{t('Max complexity')}</TableHead>
              <TableHead>{t('First detected')}</TableHead>
              <TableHead>{t('Last detected')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {files.map((file) => (
              <TableRow key={file.filePath} className={cn(selected === file.filePath && 'bg-surface-hover')}>
                <TableCell className="max-w-80 min-w-48">
                  <button type="button" onClick={() => void select(file.filePath)} aria-pressed={selected === file.filePath} className="focus-ring block w-full rounded-xs text-left hover:underline" title={t('Show the history of this file')}>
                    <FilePath path={file.filePath} />
                  </button>
                  {file.movedFrom ? <p className="mt-0.5 text-caption break-all text-fg-subtle">{t('Moved from {path}', { path: file.movedFrom.path })}</p> : null}
                </TableCell>
                <TableCell align="right" className="numeric">{f.formatInteger(file.issues)}</TableCell>
                <TableCell align="right" className="numeric text-fg-muted">
                  {file.previousIssues === null ? <span title={hasPrevious ? t('No file at this path in the previous analysis') : t('There is no previous analysis')}>—</span> : f.formatInteger(file.previousIssues)}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <span className="flex items-center gap-2 text-caption text-fg-muted">
                    {SEVERITIES.filter((severity) => file.bySeverity[severity] > 0).map((severity) => (
                      <span key={severity} className="flex items-center gap-1" title={severityLabels[severity]}>
                        <span className="size-2 rounded-xs" style={{ backgroundColor: `var(--color-severity-${severity.toLowerCase()})` }} aria-hidden />
                        <span className="numeric">{file.bySeverity[severity]}</span>
                        <span className="sr-only">{severityLabels[severity]}</span>
                      </span>
                    ))}
                  </span>
                </TableCell>
                <TableCell align="right" className="numeric">{file.maxComplexity ?? '—'}</TableCell>
                <TableCell className="whitespace-nowrap text-fg-muted">{date(file.firstDetectedAt)}</TableCell>
                <TableCell className="whitespace-nowrap text-fg-muted">{date(file.lastDetectedAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-caption text-fg-subtle">
        {t('A file is followed by its path. A move or rename is followed only when it can be verified: the content, or every function of the file, is identical at the old and the new path. Otherwise the new path starts its own history.')}
      </p>

      <div aria-live="polite">
        {state.status === 'idle' ? <p className="rounded-md border border-dashed border-border px-4 py-6 text-center text-label text-fg-muted">{t('Choose a file to see how it changed over the analyses in this range.')}</p> : null}
        {state.status === 'loading' ? (
          <p className="flex items-center justify-center gap-2 px-4 py-6 text-label text-fg-muted">
            <Spinner /> {t('Loading the history of {path}…', { path: state.path })}
          </p>
        ) : null}
        {state.status === 'error' ? (
          <p className="rounded-md border border-border px-4 py-6 text-center text-label text-danger-text">
            {t('The history of this file could not be loaded.')}{' '}
            <button type="button" onClick={() => void select(state.path)} className="focus-ring rounded-xs underline">{t('Try again')}</button>
          </p>
        ) : null}
        {state.status === 'ready' ? (
          <div className="flex flex-col gap-3 rounded-md border border-border-subtle p-3">
            <div className="flex flex-col gap-0.5">
              <p className="font-mono text-label break-all text-fg">{state.history.path}</p>
              <p className="text-caption text-fg-muted">{t('Present in {present} of {total} analyses in this range.', { present: state.history.presentIn, total: state.history.points.length })}</p>
            </div>
            {state.history.renames.length > 0 ? (
              <ul className="flex flex-col gap-1 text-caption text-fg-muted">
                {state.history.renames.map((rename) => (
                  <li key={rename.analysisId} className="break-all">
                    {rename.match === 'CONTENT'
                      ? t('Analysis #{number}: moved from {from} with identical content.', { number: rename.number, from: rename.from })
                      : t('Analysis #{number}: moved from {from}; its functions are identical, other lines changed.', { number: rename.number, from: rename.from })}
                  </li>
                ))}
              </ul>
            ) : null}
            {state.history.appearsAfterStart !== null ? (
              <p className="text-caption text-warning-text">{t('The file has no earlier history before analysis #{number}. It was created then, or moved in a way that could not be verified.', { number: state.history.appearsAfterStart })}</p>
            ) : null}
            {state.history.absentAtEnd ? (
              <p className="text-caption break-all text-warning-text">
                {state.history.movedTo ? t('In analysis #{number} this file moved to {path}.', { number: state.history.movedTo.number, path: state.history.movedTo.to }) : t('No file exists at this path in the latest analysis. It was deleted, or moved in a way that could not be verified.')}
              </p>
            ) : null}
            <div className="grid gap-4 lg:grid-cols-2">
              <TrendChart
                points={state.history.points.map((point) => ({ id: point.analysisId, number: point.number, date: point.date, href: `/projects/${projectId}/analyses/${point.analysisId}`, values: Object.fromEntries(SEVERITIES.map((severity) => [severity, point.bySeverity ? point.bySeverity[severity] : null])), ...(point.present ? (point.path !== state.history.path ? { note: point.path } : {}) : { note: t('No file at this path in this analysis') }) }))}
                series={series}
                timeZone={timeZone}
                height={200}
                summary={t('Unresolved issues of {path} per analysis, by severity.', { path: state.history.path })}
              />
              <TrendChart
                points={state.history.points.map((point) => ({ id: point.analysisId, number: point.number, date: point.date, href: `/projects/${projectId}/analyses/${point.analysisId}`, values: { maxComplexity: point.maxComplexity } }))}
                series={complexity}
                timeZone={timeZone}
                height={200}
                summary={t('Maximum cyclomatic complexity of {path} per analysis.', { path: state.history.path })}
              />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
