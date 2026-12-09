import { History } from 'lucide-react';

import { EngineStatusNotice } from '@/components/app/engine-status';
import { PageHeader } from '@/components/app/page-header';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/state';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { listCompletedAnalyses } from '@/modules/analysis/queries';
import { getAppContext } from '@/server/auth/session';
import { getI18n } from '@/lib/i18n/server';

export async function generateMetadata() {
  return { title: (await getI18n()).t('History') };
}

export default async function HistoryPage() {
  const { tenant } = await getAppContext();
  const { t, f } = await getI18n();
  const { formatDateTime, formatEffort } = f;
  const analyses = await listCompletedAnalyses(tenant);

  return (
    <>
      <PageHeader title={t('History')} description={t('Completed analyses over time, newest first.')} />
      <EngineStatusNotice />
      <Card className="overflow-hidden">
        {analyses.length === 0 ? (
          <EmptyState size="page" icon={<History />} title={t('No history yet')} description={t('History is built from completed analyses. None have run in this organization.')} />
        ) : (
          <Table label={t('Completed analyses')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Run')}</TableHead>
                <TableHead align="right">{t('Health')}</TableHead>
                <TableHead>{t('Rating')}</TableHead>
                <TableHead align="right">{t('Debt')}</TableHead>
                <TableHead>{t('Finished')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {analyses.map((a) => (
                <TableRow key={a.id}>
                  <TableCell>
                    <span className="text-label text-fg">{a.project.name}</span> <span className="numeric text-fg-subtle">#{a.number}</span>
                  </TableCell>
                  <TableCell align="right">{a.healthScore ?? '—'}</TableCell>
                  <TableCell>{a.rating ? <Badge size="sm">{a.rating}</Badge> : '—'}</TableCell>
                  <TableCell align="right">{a.debtMinutes == null ? '—' : formatEffort(a.debtMinutes)}</TableCell>
                  <TableCell className="text-fg-muted">{a.finishedAt ? formatDateTime(a.finishedAt) : '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </>
  );
}
