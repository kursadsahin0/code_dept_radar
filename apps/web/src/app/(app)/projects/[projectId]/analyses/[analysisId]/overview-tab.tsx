import { isLanguageId, LANGUAGES } from '@cdr/analysis-engine/vocabulary';
import { SEVERITIES, type Severity } from '@cdr/shared/domain';
import { ChartNoAxesColumn, Clock, FileCheck2, FileMinus2, Gauge, ListChecks } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { CATEGORY_LABEL, LANGUAGE_META, SEVERITY_META, type LanguageKey } from '@/components/analysis/meta';
import { SeverityIcon } from '@/components/analysis/severity';
import { StatTile } from '@/components/app/stat-tile';
import { ScoreMethod } from '@/components/dashboard/score-method';
import { StackedBars, type BarSeries } from '@/components/results/charts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getI18n } from '@/lib/i18n/server';
import { getHotspots, getIssueDistributions, type AnalysisOverview } from '@/modules/analysis/results';
import type { TenantContext } from '@/server/authz/context';
import { hrefWith } from './query';

const SEVERITY_ORDER = [...SEVERITIES].reverse() as Severity[];
const severityColor = (severity: Severity) => `var(--color-severity-${severity.toLowerCase()})`;
const languageColor = (id: string) => `var(--color-${(LANGUAGE_META[id as LanguageKey] ?? LANGUAGE_META.other).chart.replace(/^bg-/, '')})`;
const languageLabel = (id: string | null, fallback: string) => (id && isLanguageId(id) ? LANGUAGES[id].label : (id ?? fallback));

function ChartCard({ title, description, className, children }: { title: string; description: string; className?: string; children: ReactNode }) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="pb-4">{children}</CardContent>
    </Card>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-label text-fg-muted">{children}</p>;

/** Summary of a completed analysis: score, counts and where the debt concentrates. */
export async function OverviewTab({ tenant, analysisId, base, overview }: { tenant: TenantContext; analysisId: string; base: string; overview: AnalysisOverview }) {
  const { t, f } = await getI18n();
  const [distributions, hotspots] = await Promise.all([getIssueDistributions(tenant, analysisId), getHotspots(tenant, analysisId)]);
  const { score, statuses, files } = overview;
  const recorded = score.recorded;
  const current = score.current;
  const insufficient = recorded?.status === 'INSUFFICIENT_DATA';
  const severitySeries: BarSeries[] = SEVERITY_ORDER.map((severity) => ({ key: severity, label: t(SEVERITY_META[severity].label), color: severityColor(severity) }));
  const issuesHref = (params: Record<string, string>) => hrefWith(base, { tab: 'issues', ...params });

  return (
    <div className="flex flex-col gap-3">
      <section aria-label={t('Analysis overview')} className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="col-span-2 lg:col-span-1">
          <StatTile
            tone="violet"
            icon={<Gauge />}
            label={t('Technical Debt Score')}
            value={insufficient ? t('Insufficient data') : (current?.score ?? '—')}
            {...(current?.score !== null && current?.score !== undefined ? { unit: '/ 100' } : {})}
            hint={
              insufficient
                ? t(recorded?.insufficientMessage ?? 'There is not enough analyzed code to calculate a score.')
                : recorded && current && recorded.score !== current.score
                  ? t('Recorded as {score} when the analysis completed. The current value reflects issue statuses changed since.', { score: recorded.score ?? '—' })
                  : t('Higher is better. Measured from unresolved issues relative to code size.')
            }
            footer={<ScoreMethod />}
          />
        </div>
        <StatTile
          tone="orange"
          icon={<ListChecks />}
          label={t('Open issues')}
          value={f.formatInteger(statuses.unresolved)}
          hint={t('{detected} detected · {resolved} resolved · {ignored} ignored', { detected: f.formatInteger(statuses.detected), resolved: f.formatInteger(statuses.resolved), ignored: f.formatInteger(statuses.ignored) })}
          footer={<Link href={issuesHref({})} className="focus-ring rounded-xs text-caption text-accent-text hover:underline">{t('Open the issue explorer')}</Link>}
        />
        <StatTile tone="yellow" icon={<Clock />} label={t('Estimated remediation effort')} value={current ? f.formatEffort(current.estimatedEffortMinutes) : '—'} hint={t('An estimate for the unresolved issues, not a measurement. 1d = 8 working hours.')} />
        <StatTile tone="green" icon={<FileCheck2 />} label={t('Files analyzed')} value={files.analyzed !== null ? f.formatInteger(files.analyzed) : '—'} hint={files.failed ? t('{count} files could not be parsed', { count: f.formatInteger(files.failed) }) : t('Parsed successfully')} />
        <StatTile tone="violet" icon={<FileMinus2 />} label={t('Files skipped')} value={files.skipped !== null ? f.formatInteger(files.skipped) : '—'} hint={t('Each with a recorded reason')} footer={<Link href={hrefWith(base, { tab: 'files', files: 'skipped' })} className="focus-ring rounded-xs text-caption text-accent-text hover:underline">{t('See skipped files')}</Link>} />
      </section>

      <section aria-label={t('Open issues by severity')} className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Card className="flex flex-col gap-1 p-4">
          <p className="flex items-center gap-1.5 text-caption text-fg-muted"><ChartNoAxesColumn className="size-4" aria-hidden /> {t('Total issues')}</p>
          <p className="numeric text-title font-medium text-fg">{f.formatInteger(statuses.unresolved)}</p>
          <p className="text-caption text-fg-subtle">{t('Open and acknowledged')}</p>
        </Card>
        {distributions.severity.map((row) => (
          <Link key={row.severity} href={issuesHref({ severity: row.severity, status: '' })} className="focus-ring rounded-lg">
            <Card className="flex h-full flex-col gap-1 p-4 transition-colors hover:border-border-strong">
              <p className="flex items-center gap-1.5 text-caption text-fg-muted"><SeverityIcon severity={row.severity} /> {t(SEVERITY_META[row.severity].label)}</p>
              <p className="numeric text-title font-medium text-fg">{f.formatInteger(row.issues)}</p>
            </Card>
          </Link>
        ))}
      </section>

      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard title={t('Severity distribution')} description={t('Unresolved issues by severity.')}>
          {distributions.total === 0 ? (
            <Empty>{t('No unresolved issues in this analysis.')}</Empty>
          ) : (
            <StackedBars legend={false} summary={t('Unresolved issues by severity.')} series={severitySeries} rows={distributions.severity.map((row) => ({ id: row.severity, label: t(SEVERITY_META[row.severity].label), values: { [row.severity]: row.issues } }))} />
          )}
        </ChartCard>
        <ChartCard title={t('Category distribution')} description={t('Unresolved issues by category, split by severity.')}>
          {distributions.category.length === 0 ? (
            <Empty>{t('No unresolved issues in this analysis.')}</Empty>
          ) : (
            <StackedBars summary={t('Unresolved issues by category, split by severity.')} series={severitySeries} rows={distributions.category.map((row) => ({ id: row.category, label: t(CATEGORY_LABEL[row.category]), values: row.bySeverity }))} />
          )}
        </ChartCard>
        <ChartCard title={t('File hotspots')} description={t('The files with the most unresolved issues.')}>
          {hotspots.files.length === 0 ? (
            <Empty>{t('No file has unresolved issues.')}</Empty>
          ) : (
            <StackedBars monoLabels summary={t('The files with the most unresolved issues.')} series={severitySeries} rows={hotspots.files.map((row) => ({ id: row.filePath, label: row.filePath, detail: t('Estimated effort {effort}', { effort: f.formatEffort(row.estimatedEffortMinutes) }), values: row.bySeverity }))} />
          )}
        </ChartCard>
        <ChartCard title={t('Complexity hotspots')} description={t('The functions with the highest cyclomatic complexity the parsers measured.')}>
          {hotspots.functions.length === 0 ? (
            <Empty>{t('No function metrics were recorded for this analysis.')}</Empty>
          ) : (
            <StackedBars
              monoLabels
              legend={false}
              summary={t('The functions with the highest cyclomatic complexity the parsers measured.')}
              series={[{ key: 'complexity', label: t('Cyclomatic complexity'), color: 'var(--color-chart-1)' }]}
              rows={hotspots.functions.map((row, index) => ({
                id: `${row.filePath}:${row.line ?? index}:${row.name}`,
                label: row.name,
                detail: `${row.filePath}${row.line ? `:${row.line}` : ''}${row.length ? ` · ${t('{count} lines', { count: f.formatInteger(row.length) })}` : ''}`,
                values: { complexity: row.complexity },
              }))}
            />
          )}
        </ChartCard>
        <ChartCard title={t('Language distribution')} description={t('Unresolved issues by the language of their file.')} className="lg:col-span-2">
          {distributions.language.length === 0 ? (
            <Empty>{t('No unresolved issues in this analysis.')}</Empty>
          ) : (
            <StackedBars
              legend={false}
              summary={t('Unresolved issues by the language of their file.')}
              series={distributions.language.map((row) => ({ key: row.language ?? 'unknown', label: languageLabel(row.language, t('Not recorded')), color: languageColor(row.language ?? 'other') }))}
              rows={distributions.language.map((row) => ({ id: row.language ?? 'unknown', label: languageLabel(row.language, t('Not recorded')), values: { [row.language ?? 'unknown']: row.issues } }))}
            />
          )}
        </ChartCard>
      </div>
    </div>
  );
}
