import { Bug, FolderGit2, Gauge, ShieldAlert } from 'lucide-react';
import Link from 'next/link';

import { TrendIndicator } from '@/components/analysis/trend';
import { StatTile } from '@/components/app/stat-tile';
import type { DashboardData } from '@/modules/dashboard/queries';
import { ScoreMethod } from './score-method';
import { getI18n } from '@/lib/i18n/server';
import type { T } from '@/lib/i18n/translate';

const linkClass = 'focus-ring rounded-xs text-caption text-accent-text hover:underline';

/** "vs. 30 days ago" — what the deltas are compared against. */
function comparison(data: DashboardData, t: T): string | null {
  return data.range.days === null ? null : t('{days} days ago', { days: data.range.days });
}

async function Delta({ data, now, before, polarity, unit }: { data: DashboardData; now: number; before: number | null | undefined; polarity: 'lower-is-better' | 'higher-is-better'; unit?: string }) {
  const { t, f } = await getI18n();
  const versus = comparison(data, t);
  if (!versus) return <span>{t('All time, no comparison')}</span>;
  if (before === null || before === undefined) return <span>{t('No data {when}', { when: versus })}</span>;
  const delta = now - before;
  return (
    <>
      <TrendIndicator delta={delta} polarity={polarity} formatted={`${f.formatDelta(delta)}${unit ? ` ${t(unit)}` : ''}`} comparedTo={versus} />
      <span>{t('vs. {when}', { when: versus })}</span>
    </>
  );
}

/** The four headline figures. Values are "—" (never 0) when no completed analysis exists yet. */
export async function KpiCards({ data }: { data: DashboardData }) {
  const { t, f } = await getI18n();
  const formatInteger = f.formatInteger;
  const { current, previous, projects, hasCompletedAnalysis } = data;
  const awaiting = t('No debt results yet. Run an analysis.');

  return (
    <section aria-label={t('Key figures')} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <StatTile
        tone="violet"
        icon={<Gauge />}
        label={t('Technical Debt Score')}
        value={current.score ?? '—'}
        {...(current.score !== null ? { unit: '/ 100' } : {})}
        trend={current.score !== null ? <Delta data={data} now={current.score} before={previous?.score} polarity="higher-is-better" unit="pts" /> : undefined}
        hint={
          current.score !== null
            ? current.scoredProjects < projects.total
              ? t('Based on {scored} of {total} projects', { scored: formatInteger(current.scoredProjects), total: formatInteger(projects.total) })
              : undefined
            : hasCompletedAnalysis
              ? t('Not calculated: not enough analyzed code')
              : awaiting
        }
        footer={<ScoreMethod />}
      />
      <StatTile
        tone="orange"
        icon={<Bug />}
        label={t('Total issues')}
        value={hasCompletedAnalysis ? formatInteger(current.totalIssues) : '—'}
        trend={hasCompletedAnalysis ? <Delta data={data} now={current.totalIssues} before={previous?.totalIssues} polarity="lower-is-better" /> : undefined}
        hint={hasCompletedAnalysis ? t('Unresolved, from the latest analysis of each project') : awaiting}
        footer={
          <Link href="/issues" className={linkClass}>
            {t('View issues')}
          </Link>
        }
      />
      <StatTile
        tone="yellow"
        icon={<ShieldAlert />}
        label={t('Critical issues')}
        value={hasCompletedAnalysis ? formatInteger(current.counts.critical) : '—'}
        trend={hasCompletedAnalysis ? <Delta data={data} now={current.counts.critical} before={previous?.counts.critical} polarity="lower-is-better" /> : undefined}
        hint={hasCompletedAnalysis ? t('Unresolved critical severity') : awaiting}
        footer={
          <Link href="/issues?severity=CRITICAL" className={linkClass}>
            {t('View critical issues')}
          </Link>
        }
      />
      <StatTile
        tone="green"
        icon={<FolderGit2 />}
        label={t('Projects')}
        value={formatInteger(projects.total)}
        hint={projects.total === 0 ? t('No projects in this organization yet') : t('{analyzed} analyzed · {pending} pending', { analyzed: formatInteger(projects.analyzed), pending: formatInteger(projects.pending) })}
        footer={
          <Link href="/projects" className={linkClass}>
            {t('View projects')}
          </Link>
        }
      />
    </section>
  );
}
