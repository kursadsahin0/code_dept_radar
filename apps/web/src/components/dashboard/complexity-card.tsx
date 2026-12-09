import { Hourglass, Sparkles } from 'lucide-react';
import Link from 'next/link';

import { FilePath } from '@/components/analysis/file-path';
import { SEVERITY_META } from '@/components/analysis/meta';
import type { ComplexityOverview } from '@/modules/dashboard/queries';
import { PanelEmpty } from './panel-empty';
import { getI18n } from '@/lib/i18n/server';

const SEGMENTS = [
  { key: 'critical', severity: 'CRITICAL' },
  { key: 'high', severity: 'HIGH' },
  { key: 'medium', severity: 'MEDIUM' },
  { key: 'low', severity: 'LOW' },
] as const;

/**
 * Complexity from what is actually stored: findings in the Complexity category. Numeric complexity
 * values (average, per file) are not reported by the engine yet, and are labelled as such.
 */
export async function ComplexityCard({ complexity, hasCompletedAnalysis }: { complexity: ComplexityOverview; hasCompletedAnalysis: boolean }) {
  const { t, f } = await getI18n();
  const formatInteger = f.formatInteger;
  if (!hasCompletedAnalysis) {
    return (
      <PanelEmpty
        icon={<Hourglass />}
        title={t('No complexity findings yet')}
        description={t('This card lists complexity findings, which debt detection will produce. Measured complexity per file is on each analysis page.')}
      />
    );
  }
  if (complexity.findings === 0) {
    return <PanelEmpty icon={<Sparkles />} title={t('No complexity findings')} description={t('The latest analyses reported no unresolved complexity issues.')} />;
  }
  const charted = SEGMENTS.filter((s) => complexity.bySeverity[s.key] > 0);

  return (
    <div className="flex flex-1 flex-col gap-4">
      <dl className="grid grid-cols-2 gap-2">
        <div className="rounded-md border border-border-subtle bg-surface-sunken/60 p-3">
          <dt className="text-caption text-fg-muted">{t('Average complexity')}</dt>
          <dd className="mt-1 text-label text-fg-subtle">{t('See the analysis page')}</dd>
        </div>
        <div className="rounded-md border border-border-subtle bg-surface-sunken/60 p-3">
          <dt className="text-caption text-fg-muted">{t('High-complexity files')}</dt>
          <dd className="numeric mt-1 text-heading font-medium text-fg">{formatInteger(complexity.files)}</dd>
        </div>
      </dl>

      <div>
        <p className="mb-2 text-caption text-fg-muted">
          {t('Complexity findings by severity ({count} in total)', { count: formatInteger(complexity.findings) })}
        </p>
        <div className="flex h-2.5 gap-0.5" role="img" aria-label={charted.map((s) => `${t(SEVERITY_META[s.severity].label)}: ${complexity.bySeverity[s.key]}`).join(', ')}>
          {charted.map((s) => (
            <span key={s.key} className={`rounded-full ${SEVERITY_META[s.severity].bg}`} style={{ flexGrow: complexity.bySeverity[s.key], flexBasis: 0 }} />
          ))}
        </div>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {charted.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5 text-caption text-fg-muted">
              <span className={`size-1.5 rounded-full ${SEVERITY_META[s.severity].bg}`} aria-hidden />
              {t(SEVERITY_META[s.severity].label)} <span className="numeric text-fg">{formatInteger(complexity.bySeverity[s.key])}</span>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <p className="mb-1.5 text-caption text-fg-muted">{t('Most complex files (by findings)')}</p>
        <ol className="flex flex-col">
          {complexity.topFiles.map((file) => (
            <li key={`${file.projectName}:${file.filePath}`} className="flex items-center gap-3 border-b border-border-subtle py-1.5 last:border-0">
              <span className="min-w-0 flex-1">
                <FilePath path={file.filePath} className="text-caption" />
                <span className="block truncate text-caption text-fg-subtle">{file.projectName}</span>
              </span>
              <span className="numeric text-label text-fg">{formatInteger(file.findings)}</span>
            </li>
          ))}
        </ol>
      </div>
      <Link href="/issues" className="focus-ring mt-auto w-fit rounded-xs text-caption text-accent-text hover:underline">
        {t('View all issues')}
      </Link>
    </div>
  );
}
