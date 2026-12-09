import { Scale } from 'lucide-react';

import { EngineStatusNotice } from '@/components/app/engine-status';
import { PageHeader } from '@/components/app/page-header';
import { StatTile } from '@/components/app/stat-tile';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/state';
import { CATEGORY_LABEL } from '@/components/analysis/meta';
import { getDebtBreakdown } from '@/modules/analysis/queries';
import { getAppContext } from '@/server/auth/session';
import { getI18n } from '@/lib/i18n/server';

export async function generateMetadata() {
  return { title: (await getI18n()).t('Technical debt') };
}

export default async function TechnicalDebtPage() {
  const { tenant } = await getAppContext();
  const { t, f } = await getI18n();
  const { formatEffort, formatInteger } = f;
  const breakdown = await getDebtBreakdown(tenant);
  const totalMinutes = breakdown.reduce((sum, row) => sum + row.effortMinutes, 0);
  const totalIssues = breakdown.reduce((sum, row) => sum + row.issues, 0);
  const max = Math.max(1, ...breakdown.map((row) => row.effortMinutes));

  return (
    <>
      <PageHeader title={t('Technical debt')} description={t('Estimated remediation effort of open issues, grouped by category.')} />
      <EngineStatusNotice />
      <section aria-label={t('Totals')} className="grid grid-cols-2 gap-3 sm:max-w-md">
        <StatTile label={t('Estimated effort')} value={formatEffort(totalMinutes)} hint={t('Sum of open issues')} />
        <StatTile label={t('Open issues')} value={formatInteger(totalIssues)} hint={t('With a category')} />
      </section>
      <Card className="mt-4">
        <CardHeader>
          <CardTitle>{t('By category')}</CardTitle>
          <CardDescription>{t('Remediation effort per issue category.')}</CardDescription>
        </CardHeader>
        <CardContent>
          {breakdown.length === 0 ? (
            <EmptyState icon={<Scale />} title={t('No debt recorded')} description={t('Debt is calculated from analysis issues. There are none in this organization yet.')} />
          ) : (
            <ul className="flex flex-col gap-3 pb-2">
              {breakdown.map((row) => (
                <li key={row.category} className="grid grid-cols-[9rem_1fr_auto] items-center gap-3">
                  <span className="truncate text-label text-fg">{t(CATEGORY_LABEL[row.category])}</span>
                  <span className="h-2 overflow-hidden rounded-full bg-surface-active" aria-hidden>
                    <span className="block h-full rounded-full bg-accent-solid" style={{ width: `${(row.effortMinutes / max) * 100}%` }} />
                  </span>
                  <span className="numeric text-label text-fg-muted">
                    {formatEffort(row.effortMinutes)} · {formatInteger(row.issues)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
