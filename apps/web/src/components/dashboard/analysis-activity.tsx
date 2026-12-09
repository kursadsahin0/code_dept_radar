import { Activity, FileCode2, History, ScrollText } from 'lucide-react';
import Link from 'next/link';

import { RUN_STATUS_LABEL } from '@/components/analysis/meta';
import { StatTile } from '@/components/app/stat-tile';
import { getI18n } from '@/lib/i18n/server';
import type { AnalysisActivity } from '@/modules/analysis/service';

const linkClass = 'focus-ring rounded-xs text-caption text-accent-text hover:underline';

/**
 * Analysis figures from recorded analyses: how many ran, the latest one and what the latest
 * completed analysis of each project measured. Values are "—" until an analysis exists.
 */
export async function AnalysisActivityCards({ activity }: { activity: AnalysisActivity }) {
  const { t, f } = await getI18n();
  const { formatInteger } = f;
  const { latest } = activity;
  const none = t('No analysis has run yet');

  return (
    <section aria-label={t('Code analysis')} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <StatTile
        tone="violet"
        icon={<History />}
        label={t('Total analyses')}
        value={formatInteger(activity.total)}
        hint={
          activity.total === 0
            ? none
            : t('{completed} completed · {failed} failed · {running} in progress', {
                completed: formatInteger(activity.completed),
                failed: formatInteger(activity.failed),
                running: formatInteger(activity.inProgress),
              })
        }
        footer={
          <Link href="/analyses" className={linkClass}>
            {t('View analyses')}
          </Link>
        }
      />
      <StatTile
        tone="orange"
        icon={<Activity />}
        label={t('Latest analysis')}
        value={latest ? t(RUN_STATUS_LABEL[latest.status]) : '—'}
        hint={latest ? `${latest.projectName} #${latest.number} · ${f.formatRelative(latest.at)}` : none}
        footer={
          latest ? (
            <Link href={`/projects/${latest.projectId}/analyses/${latest.id}`} className={linkClass}>
              {t('View analysis')}
            </Link>
          ) : undefined
        }
      />
      <StatTile
        tone="green"
        icon={<FileCode2 />}
        label={t('Files analyzed')}
        value={activity.analyzedProjects > 0 ? formatInteger(activity.analyzedFiles) : '—'}
        hint={activity.analyzedProjects > 0 ? t('Latest completed analysis of {count} projects', { count: formatInteger(activity.analyzedProjects) }) : t('Awaiting first completed analysis')}
      />
      <StatTile
        tone="yellow"
        icon={<ScrollText />}
        label={t('Lines of code')}
        value={activity.analyzedProjects > 0 ? formatInteger(activity.codeLines) : '—'}
        hint={activity.analyzedProjects > 0 ? t('Code lines of the analyzed files') : t('Awaiting first completed analysis')}
      />
    </section>
  );
}
