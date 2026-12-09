import Link from 'next/link';

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getI18n } from '@/lib/i18n/server';
import type { listAnalyses } from '@/modules/analysis/queries';
import { RunStatusBadge } from './status';

type AnalysisRow = Awaited<ReturnType<typeof listAnalyses>>[number];

const none = <span className="text-fg-subtle">—</span>;

/** Analysis history rows, each linking to its detail page. Figures are what the worker recorded. */
export async function AnalysesTable({ analyses, showProject = false, label }: { analyses: AnalysisRow[]; showProject?: boolean; label: string }) {
  const { t, f } = await getI18n();
  return (
    <Table label={label}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Run')}</TableHead>
          <TableHead>{t('Status')}</TableHead>
          <TableHead>{t('Branch')}</TableHead>
          <TableHead align="right">{t('Files analyzed')}</TableHead>
          <TableHead align="right">{t('Code lines')}</TableHead>
          <TableHead>{t('Queued')}</TableHead>
          <TableHead align="right">{t('Duration')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {analyses.map((a) => (
          <TableRow key={a.id}>
            <TableCell className="whitespace-nowrap">
              <Link href={`/projects/${a.project.id}/analyses/${a.id}`} className="focus-ring rounded-xs text-label text-fg hover:underline">
                {showProject ? `${a.project.name} ` : null}
                <span className="numeric">#{a.number}</span>
              </Link>
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <RunStatusBadge status={a.status} />
            </TableCell>
            <TableCell className="font-mono text-caption text-fg-muted">
              {a.branch ?? '—'}
              {a.commitSha ? <span className="text-fg-subtle"> @ {a.commitSha.slice(0, 7)}</span> : null}
            </TableCell>
            <TableCell align="right" className="numeric">
              {a.filesAnalyzed !== null ? (
                <>
                  {f.formatInteger(a.filesAnalyzed)}
                  {a.totalFiles !== null ? <span className="text-fg-subtle"> / {f.formatInteger(a.totalFiles)}</span> : null}
                </>
              ) : (
                none
              )}
            </TableCell>
            <TableCell align="right" className="numeric">
              {a.status === 'COMPLETED' && a.linesOfCode !== null ? f.formatInteger(a.linesOfCode) : none}
            </TableCell>
            <TableCell className="whitespace-nowrap text-fg-muted">
              <time dateTime={a.queuedAt.toISOString()} title={f.formatDateTime(a.queuedAt)}>
                {f.formatRelative(a.queuedAt)}
              </time>
            </TableCell>
            <TableCell align="right" className="numeric whitespace-nowrap text-fg-muted">
              {a.durationMs !== null ? f.formatDuration(a.durationMs) : none}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
