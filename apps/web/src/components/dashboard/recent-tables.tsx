import Link from 'next/link';

import { FilePath } from '@/components/analysis/file-path';
import { CATEGORY_LABEL } from '@/components/analysis/meta';
import { SeverityBadge } from '@/components/analysis/severity';
import { IssueStatusBadge, RunStatusBadge } from '@/components/analysis/status';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { Format } from '@/lib/format';
import type { RecentAnalysis, RecentIssue } from '@/modules/dashboard/queries';
import { localizeIssueText } from '@/lib/i18n/issue-text';
import { getI18n } from '@/lib/i18n/server';

const none = <span className="text-fg-subtle">—</span>;

function When({ value, f }: { value: Date | null; f: Format }) {
  return value ? <time dateTime={value.toISOString()} title={f.formatDateTime(value)}>{f.formatRelative(value)}</time> : none;
}

export async function RecentAnalysesTable({ analyses }: { analyses: RecentAnalysis[] }) {
  const { t, f } = await getI18n();
  return (
    <Table label={t('Recent analyses')}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Project')}</TableHead>
          <TableHead>{t('Status')}</TableHead>
          <TableHead>{t('Started')}</TableHead>
          <TableHead>{t('Completed')}</TableHead>
          <TableHead align="right">{t('Files analyzed')}</TableHead>
          <TableHead align="right">{t('Duration')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {analyses.map((a) => (
          <TableRow key={a.id}>
            <TableCell>
              <Link href={`/projects/${a.project.id}/analyses/${a.id}`} className="focus-ring rounded-xs text-label text-fg hover:underline">
                {a.project.name}
              </Link>{' '}
              <span className="numeric text-fg-subtle">#{a.number}</span>
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <RunStatusBadge status={a.status} />
            </TableCell>
            <TableCell className="whitespace-nowrap text-fg-muted">
              <When value={a.startedAt} f={f} />
            </TableCell>
            <TableCell className="whitespace-nowrap text-fg-muted">
              <When value={a.status === 'COMPLETED' ? a.finishedAt : null} f={f} />
            </TableCell>
            <TableCell align="right">{a.filesAnalyzed !== null ? f.formatInteger(a.filesAnalyzed) : none}</TableCell>
            <TableCell align="right">{a.durationMs !== null ? f.formatDuration(a.durationMs) : none}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export async function RecentIssuesTable({ issues }: { issues: RecentIssue[] }) {
  const { t, f, locale } = await getI18n();
  return (
    <Table label={t('Recent issues')}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Issue')}</TableHead>
          <TableHead>{t('Category')}</TableHead>
          <TableHead>{t('Severity')}</TableHead>
          <TableHead>{t('File')}</TableHead>
          <TableHead>{t('Detected')}</TableHead>
          <TableHead>{t('Status')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {issues.map((i) => (
          <TableRow key={i.id}>
            <TableCell>
              <div className="flex min-w-0 flex-col">
                <Link href={`/issues/${i.id}`} className="focus-ring w-fit max-w-72 truncate rounded-xs text-label text-fg hover:underline">
                  {localizeIssueText(locale, i.title)}
                </Link>
                <span className="max-w-72 truncate text-caption text-fg-subtle">{i.projectName}</span>
              </div>
            </TableCell>
            <TableCell className="whitespace-nowrap text-fg-muted">{t(CATEGORY_LABEL[i.category])}</TableCell>
            <TableCell className="whitespace-nowrap">
              <SeverityBadge severity={i.severity} />
            </TableCell>
            <TableCell>
              <FilePath path={i.filePath} startLine={i.startLine} className="max-w-64 text-caption" />
            </TableCell>
            <TableCell className="whitespace-nowrap text-fg-muted">
              <When value={i.detectedAt} f={f} />
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <IssueStatusBadge status={i.status} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
