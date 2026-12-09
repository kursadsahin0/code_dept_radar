'use client';

import { useState } from 'react';

import { useI18n } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';
import { TrendChart, type ChartPoint, type ChartSeries } from './trend-chart';

type View = 'files' | 'lines';

/** Language shares over time, by file count or by code lines. Both data sets come from the server; the toggle only picks one. */
export function LanguagePanel({ series, files, lines, timeZone }: { series: ChartSeries[]; files: ChartPoint[]; lines: ChartPoint[]; timeZone: string }) {
  const { t } = useI18n();
  const [view, setView] = useState<View>('lines');
  const options: { id: View; label: string }[] = [
    { id: 'lines', label: t('By code lines') },
    { id: 'files', label: t('By files') },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label={t('Measure')} className="flex h-(--control-sm) w-fit items-center gap-0.5 rounded-md border border-border bg-surface-sunken p-0.5">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={view === option.id}
            onClick={() => setView(option.id)}
            className={cn('focus-ring flex h-full items-center rounded-sm px-2.5 text-caption font-medium transition-colors', view === option.id ? 'bg-surface-active text-fg shadow-xs' : 'text-fg-muted hover:text-fg')}
          >
            {option.label}
          </button>
        ))}
      </div>
      <TrendChart
        points={view === 'files' ? files : lines}
        series={series}
        unit="percent"
        domain={[0, 100]}
        timeZone={timeZone}
        summary={view === 'files' ? t('Share of each language among the parsed files, per analysis.') : t('Share of each language among the code lines of parsed files, per analysis.')}
      />
      <p className="text-caption text-fg-subtle">
        {view === 'files' ? t('Each parsed file counts once, whatever its size.') : t('Code lines of parsed files; blank and comment-only lines are not counted.')}
      </p>
    </div>
  );
}
