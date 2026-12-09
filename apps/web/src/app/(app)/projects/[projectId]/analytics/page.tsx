import { isLanguageId, LANGUAGES } from '@cdr/analysis-engine/vocabulary';
import { ISSUE_CATEGORIES, SEVERITIES, type Severity } from '@cdr/shared/domain';
import { Activity, ArrowDownRight, ArrowUpRight, ChartLine, Clock, Gauge, GitBranch, Info, ListChecks } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { z } from 'zod';

import { CATEGORY_LABEL, LANGUAGE_META, RUN_STATUS_LABEL, SEVERITY_META, type LanguageKey } from '@/components/analysis/meta';
import { TrendIndicator } from '@/components/analysis/trend';
import { AnalyticsFilters, type FilterOption } from '@/components/analytics/filters';
import { HotspotPanel } from '@/components/analytics/hotspot-panel';
import { ANALYTICS_RANGE_LABEL, INSIGHT_MESSAGE, NO_TREND_MESSAGE } from '@/components/analytics/labels';
import { LanguagePanel } from '@/components/analytics/language-panel';
import { TrendChart, type ChartMarker, type ChartPoint, type ChartSeries } from '@/components/analytics/trend-chart';
import { StatTile } from '@/components/app/stat-tile';
import { FormAlert } from '@/components/auth/form-parts';
import { ScoreMethod } from '@/components/dashboard/score-method';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/state';
import { getI18n } from '@/lib/i18n/server';
import { DEEP_NESTING_ABOVE, HIGH_COMPLEXITY_ABOVE, LARGE_FILE_CODE_LINES_ABOVE } from '@/modules/analytics/aggregates';
import { ANALYTICS_RANGES, ANALYTICS_STATUSES, DEFAULT_RANGE, type AnalyticsFilterInput } from '@/modules/analytics/schemas';
import { getProjectAnalytics, type ProjectAnalytics } from '@/modules/analytics/service';
import { OTHER_LANGUAGES } from '@/modules/analytics/trends';
import { hrefWith, text, type Query } from '../analyses/[analysisId]/query';
import { loadProject } from '../load';

export const metadata = { title: 'Analytics' };

const SEVERITY_ORDER = [...SEVERITIES].reverse() as Severity[];
const severityColor = (severity: Severity) => `var(--color-severity-${severity.toLowerCase()})`;
const languageColor = (id: string) => `var(--color-${(LANGUAGE_META[id as LanguageKey] ?? LANGUAGE_META.other).chart.replace(/^bg-/, '')})`;
const chart = (slot: number | 'other') => `var(--color-chart-${slot})`;

function Section({ id, title, description, children, className }: { id: string; title: string; description: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <section aria-labelledby={id} className="contents">
        <CardHeader>
          <CardTitle>
            <span id={id}>{title}</span>
          </CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 pb-4">{children}</CardContent>
      </section>
    </Card>
  );
}

const Note = ({ children }: { children: ReactNode }) => <p className="text-caption text-fg-subtle">{children}</p>;

function Figure({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-md border border-border-subtle bg-surface-sunken/50 px-3 py-2">
      <dt className="text-caption text-fg-muted">{label}</dt>
      <dd className="numeric text-subheading text-fg">{value}</dd>
      {hint ? <dd className="text-caption text-fg-subtle">{hint}</dd> : null}
    </div>
  );
}

/** Historical analytics of a project: how its debt, score, complexity and languages changed over its analyses. */
export default async function ProjectAnalyticsPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Query> }) {
  const { projectId } = await params;
  const query = await searchParams;
  const { ctx, project } = await loadProject(projectId);
  const { t, f } = await getI18n();
  const base = `/projects/${project.id}/analytics`;

  const input: AnalyticsFilterInput = Object.fromEntries(['range', 'from', 'to', 'tz', 'branch', 'severity', 'category', 'language', 'status'].map((key) => [key, text(query, key, 255)]));
  let analytics: ProjectAnalytics;
  let invalid = false;
  try {
    analytics = await getProjectAnalytics(ctx.tenant, project.id, input);
  } catch (error) {
    if (!(error instanceof z.ZodError)) throw error;
    // A range or filter that is not valid is not guessed at: the default view is shown, and it is said.
    invalid = true;
    analytics = await getProjectAnalytics(ctx.tenant, project.id, {});
  }

  const { range, overview, health, issues, lifecycle, complexity, languageHistory, remediation, hotspots, insights } = analytics;
  const timeZone = range.timeZone;
  const analysisHref = (analysisId: string) => `/projects/${project.id}/analyses/${analysisId}`;
  const pointOf = (point: { analysisId: string; number: number; date: string }, values: Record<string, number | null>, note?: string): ChartPoint => ({ id: point.analysisId, number: point.number, date: point.date, href: analysisHref(point.analysisId), values, ...(note ? { note } : {}) });
  const languageLabel = (id: string) => (id === OTHER_LANGUAGES ? t('Other') : isLanguageId(id) ? LANGUAGES[id].label : id);
  const day = new Intl.DateTimeFormat(f.tag, { year: 'numeric', month: 'short', day: 'numeric', timeZone });
  const dateTime = new Intl.DateTimeFormat(f.tag, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone });
  const decimal = new Intl.NumberFormat(f.tag, { maximumFractionDigits: 2 });
  const rangeLabel = range.preset === 'custom' && range.from ? `${day.format(new Date(range.from))} – ${day.format(new Date(range.to))}` : t(ANALYTICS_RANGE_LABEL[range.preset]);

  const filterValues = {
    range: invalid ? DEFAULT_RANGE : range.preset,
    from: invalid ? '' : text(query, 'from', 10),
    to: invalid ? '' : text(query, 'to', 10),
    branch: analytics.branch ?? '',
    severity: analytics.filter.severity ?? '',
    category: analytics.filter.category ?? '',
    language: analytics.filter.language ?? '',
    status: analytics.filter.status ?? '',
  };
  const branchOptions: FilterOption[] = analytics.branches.map((branch) => ({ value: branch.name, label: branch.name }));
  if (analytics.branch && !branchOptions.some((option) => option.value === analytics.branch)) branchOptions.unshift({ value: analytics.branch, label: analytics.branch });
  if (branchOptions.length === 0) branchOptions.push({ value: '', label: t('No branch yet') });
  const filters = (
    <AnalyticsFilters
      values={filterValues}
      defaults={{ range: DEFAULT_RANGE, branch: analytics.defaultBranch ?? '' }}
      timeZone={timeZone}
      ranges={ANALYTICS_RANGES.map((value) => ({ value, label: t(ANALYTICS_RANGE_LABEL[value]) }))}
      branches={branchOptions}
      severities={[{ value: '', label: t('All severities') }, ...SEVERITY_ORDER.map((value) => ({ value, label: t(SEVERITY_META[value].label) }))]}
      categories={[{ value: '', label: t('All categories') }, ...ISSUE_CATEGORIES.map((value) => ({ value, label: t(CATEGORY_LABEL[value]) }))]}
      languages={[{ value: '', label: t('All languages') }, ...analytics.languages.map((value) => ({ value, label: languageLabel(value) }))]}
      statuses={[{ value: '', label: t('All statuses') }, ...ANALYTICS_STATUSES.map((value) => ({ value, label: t(RUN_STATUS_LABEL[value]) }))]}
    />
  );

  const header = (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="text-heading text-fg">{t('Analytics')}</h2>
        <p className="max-w-3xl text-body text-fg-muted">{t('How this project changed over its analyses. Every number comes from a stored analysis; a period without analyses is left empty, not drawn as zero.')}</p>
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-label">
        <div className="flex min-w-0 flex-col">
          <dt className="text-caption text-fg-muted">{t('Repository')}</dt>
          <dd className="truncate font-mono text-fg">{analytics.project.repositoryFullName ?? '—'}</dd>
        </div>
        <div className="flex min-w-0 flex-col">
          <dt className="text-caption text-fg-muted">{t('Branch')}</dt>
          <dd className="flex items-center gap-1 truncate font-mono text-fg">
            <GitBranch className="size-3.5 shrink-0 text-fg-subtle" aria-hidden /> {analytics.branch ?? '—'}
          </dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-caption text-fg-muted">{t('Last analysis')}</dt>
          <dd className="text-fg">
            {analytics.lastAnalysis?.finishedAt ? (
              <Link href={analysisHref(analytics.lastAnalysis.id)} className="focus-ring rounded-xs hover:underline">
                {dateTime.format(new Date(analytics.lastAnalysis.finishedAt))} · #{analytics.lastAnalysis.number}
              </Link>
            ) : (
              '—'
            )}
          </dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-caption text-fg-muted">{t('Analyses on this branch')}</dt>
          <dd className="numeric text-fg">{f.formatInteger(analytics.totalAnalyses)}</dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-caption text-fg-muted">{t('Date range')}</dt>
          <dd className="text-fg">{rangeLabel}</dd>
        </div>
      </dl>
      {filters}
      {invalid ? <FormAlert tone="warning">{t('The requested range or filter is not valid, so the default view is shown.')}</FormAlert> : null}
    </div>
  );

  if (!overview) {
    const noneAtAll = analytics.totalAnalyses === 0;
    return (
      <div className="flex flex-col gap-4">
        {header}
        <Card>
          <EmptyState
            icon={<ChartLine />}
            title={noneAtAll ? t('No analyses on this branch yet') : !analytics.hasResults ? t('These analyses have no results') : t('No completed analysis in this range')}
            description={
              noneAtAll
                ? t('Analytics are built from completed analyses. Run the first analysis of this project to start its history.')
                : !analytics.hasResults
                  ? t('Only completed analyses produce results. {count} analyses with the chosen status ended in this range.', { count: f.formatInteger(Object.values(analytics.activity).reduce((sum, count) => sum + count, 0)) })
                  : t('No analysis of this branch completed in the chosen range, so there is nothing to draw. Choose a longer range to see earlier analyses.')
            }
            actions={
              noneAtAll ? (
                <Button asChild size="sm"><Link href={`/projects/${project.id}`}>{t('Go to the project overview')}</Link></Button>
              ) : (
                <Button asChild size="sm" variant="secondary"><Link href={hrefWith(base, { range: 'all', branch: text(query, 'branch', 255), tz: text(query, 'tz', 64) })}>{t('Show all time')}</Link></Button>
              )
            }
          />
        </Card>
      </div>
    );
  }

  const single = analytics.analyses < 2;
  const previousLabel = overview.comparedWith ? t('analysis #{number}', { number: overview.comparedWith.number }) : '';

  // Code health: one series per methodology version, so scores of different versions are never joined by a line.
  const versions = health.methodologyVersions;
  const currentVersion = versions.at(-1) ?? 0;
  const healthSeries: ChartSeries[] = versions.map((version) => ({ key: `v${version}`, label: versions.length > 1 ? t('Score (methodology v{version})', { version }) : t('Score'), color: version === currentVersion ? chart(1) : 'var(--color-fg-subtle)', kind: 'line', dashed: version !== currentVersion }));
  const healthPoints = health.points.map((point) =>
    pointOf(point, Object.fromEntries(versions.map((version) => [`v${version}`, version === point.methodologyVersion ? point.score : null])), `${t('{count} unresolved issues', { count: f.formatInteger(point.issueCount) })}${point.scoreStatus === 'INSUFFICIENT_DATA' ? ` · ${t('Insufficient data for a score')}` : ''}`),
  );
  const methodologyMarkers: ChartMarker[] = health.methodologyChanges.map((change) => ({ id: change.analysisId, label: t('Methodology changed') }));
  const ruleMarkers: ChartMarker[] = issues.ruleChanges.map((change) => ({ id: change.analysisId, label: t('Rules changed') }));
  const parserMarkers: ChartMarker[] = complexity.parserChanges.map((change) => ({ id: change.analysisId, label: t('Parser changed') }));

  const severitySeries: ChartSeries[] = [...SEVERITIES].map((severity) => ({ key: severity.toLowerCase(), label: t(SEVERITY_META[severity].label), color: severityColor(severity), kind: 'area', stack: 'severity' }));
  const statusSeries: ChartSeries[] = [
    { key: 'open', label: t('Open'), color: chart(2), kind: 'line' },
    { key: 'acknowledged', label: t('Acknowledged'), color: chart(4), kind: 'line' },
    { key: 'resolved', label: t('Marked resolved'), color: chart(3), kind: 'line' },
    { key: 'ignored', label: t('Ignored'), color: chart(8), kind: 'line' },
    { key: 'detected', label: t('Detected (all statuses)'), color: 'var(--color-fg-subtle)', kind: 'line', dashed: true },
  ];
  const codeSeries: ChartSeries[] = [
    { key: 'new', label: t('New'), color: chart(2), kind: 'bar', stack: 'in' },
    { key: 'reappeared', label: t('Reappeared'), color: chart(5), kind: 'bar', stack: 'in' },
    { key: 'disappeared', label: t('Gone from the code'), color: chart(3), kind: 'bar', stack: 'out' },
    { key: 'unverifiedGone', label: t('Not detected, file not analyzed'), color: chart(8), kind: 'bar', stack: 'out' },
    { key: 'persistent', label: t('Persistent'), color: 'var(--color-fg-subtle)', kind: 'line', dashed: true },
  ];
  const manualSeries: ChartSeries[] = [
    { key: 'manuallyResolved', label: t('Marked resolved'), color: chart(3), kind: 'bar' },
    { key: 'manuallyIgnored', label: t('Ignored'), color: chart(8), kind: 'bar' },
    { key: 'manuallyReopened', label: t('Reopened by a user'), color: chart(2), kind: 'bar' },
  ];
  const complexityCharts: { key: keyof (typeof complexity.points)[number]; label: string; unit: 'decimal' | 'integer'; hint: string }[] = [
    { key: 'averageComplexity', label: t('Average cyclomatic complexity'), unit: 'decimal', hint: t('Total complexity ÷ functions, over all parsed files.') },
    { key: 'maximumComplexity', label: t('Maximum cyclomatic complexity'), unit: 'integer', hint: t('The most complex function of the analysis.') },
    { key: 'highComplexityFunctions', label: t('High-complexity functions'), unit: 'integer', hint: t('Functions with a complexity above {limit}.', { limit: HIGH_COMPLEXITY_ABOVE }) },
    { key: 'averageFunctionLength', label: t('Average function length'), unit: 'decimal', hint: t('Lines per function, over the functions whose length was stored.') },
    { key: 'largeFiles', label: t('Large files'), unit: 'integer', hint: t('Parsed files with more than {limit} code lines.', { limit: LARGE_FILE_CODE_LINES_ABOVE }) },
    { key: 'deepNestingFiles', label: t('Files with deep nesting'), unit: 'integer', hint: t('Parsed files whose deepest nesting is above {limit} levels.', { limit: DEEP_NESTING_ABOVE }) },
  ];
  const languageSeries: ChartSeries[] = languageHistory.languages.map((id) => ({ key: id, label: languageLabel(id), color: id === OTHER_LANGUAGES ? chart('other') : languageColor(id), kind: 'area', stack: 'share' }));
  const effortSeries: ChartSeries[] = [
    { key: 'remainingEffort', label: t('Remaining estimated effort'), color: chart(1), kind: 'area' },
    { key: 'detectedEffort', label: t('Estimated effort of all detected issues'), color: 'var(--color-fg-subtle)', kind: 'line', dashed: true },
  ];
  const effortChangeSeries: ChartSeries[] = [
    { key: 'newEffort', label: t('New estimated effort'), color: chart(2), kind: 'bar' },
    { key: 'removedEffort', label: t('Estimated effort removed from the code'), color: chart(3), kind: 'bar' },
  ];
  const baselineNote = t('First analysis of the branch: a starting point, not a change');
  const insightIcon = { positive: <ArrowUpRight className="text-success-text" />, negative: <ArrowDownRight className="text-danger-text" />, neutral: <Info className="text-fg-muted" /> };
  const insightVars = (values: Record<string, number>, type: string) => ({
    ...Object.fromEntries(Object.entries(values).map(([key, value]) => [key, type.includes('EFFORT_') ? f.formatEffort(value) : type.includes('COMPLEXITY_') ? decimal.format(value) : f.formatInteger(value)])),
    ...(values.minutes !== undefined ? { effort: f.formatEffort(values.minutes) } : {}),
  });
  const apiQuery = new URLSearchParams(Object.entries({ range: filterValues.range, from: filterValues.from, to: filterValues.to, tz: timeZone, branch: filterValues.branch, severity: filterValues.severity, category: filterValues.category, language: filterValues.language, status: filterValues.status }).filter(([, value]) => value)).toString();

  return (
    <div className="flex flex-col gap-4">
      {header}
      {analytics.truncated ? <FormAlert tone="info">{t('This range holds more analyses than one view shows. The newest {count} are shown; choose a shorter range to see earlier ones.', { count: f.formatInteger(analytics.analyses) })}</FormAlert> : null}
      {analytics.pendingSnapshots > 0 ? <FormAlert tone="info">{t('The history of {count} older analyses is still being prepared. Reload the page to include them.', { count: f.formatInteger(analytics.pendingSnapshots) })}</FormAlert> : null}
      {analytics.issueFiltered ? <FormAlert tone="info">{t('Issue counts, lifecycle and effort are narrowed by the chosen severity, category or language. The Technical Debt Score is calculated for a whole analysis and is not narrowed.')}</FormAlert> : null}

      <section aria-label={t('Analytics overview')} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          tone="violet"
          icon={<Gauge />}
          label={t('Technical Debt Score')}
          value={overview.score ?? t('Insufficient data')}
          {...(overview.score !== null ? { unit: '/ 100' } : {})}
          trend={overview.scoreDelta !== null ? <TrendIndicator delta={overview.scoreDelta} polarity="higher-is-better" comparedTo={previousLabel} /> : undefined}
          hint={overview.scoreDelta !== null ? t('against {analysis}', { analysis: previousLabel }) : t('Latest analysis in the range, #{number}.', { number: overview.number })}
          footer={<ScoreMethod />}
        />
        <StatTile
          tone="orange"
          icon={<ListChecks />}
          label={t('Unresolved issues')}
          value={f.formatInteger(overview.unresolvedIssues)}
          trend={overview.unresolvedDelta !== null ? <TrendIndicator delta={overview.unresolvedDelta} polarity="lower-is-better" comparedTo={previousLabel} /> : undefined}
          hint={t('{detected} detected in total, including resolved and ignored.', { detected: f.formatInteger(overview.detectedIssues) })}
        />
        <StatTile
          tone="yellow"
          icon={<Clock />}
          label={t('Remaining estimated effort')}
          value={f.formatEffort(overview.remainingEffort)}
          trend={overview.remainingEffortDelta !== null ? <TrendIndicator delta={overview.remainingEffortDelta} polarity="lower-is-better" formatted={`${overview.remainingEffortDelta > 0 ? '+' : '−'}${f.formatEffort(Math.abs(overview.remainingEffortDelta))}`} comparedTo={previousLabel} /> : undefined}
          hint={t('An estimate for planning, not time anyone spent.')}
        />
        <StatTile
          tone="green"
          icon={<Activity />}
          label={t('Analyses in this range')}
          value={f.formatInteger(analytics.analyses)}
          hint={t('{completed} completed · {failed} failed · {cancelled} cancelled or timed out', { completed: f.formatInteger(analytics.activity.COMPLETED), failed: f.formatInteger(analytics.activity.FAILED), cancelled: f.formatInteger(analytics.activity.CANCELLED + analytics.activity.TIMED_OUT) })}
        />
      </section>

      <Section id="analytics-insights" title={t('Historical insights')} description={insights.head && insights.base ? t('Analysis #{head} against analysis #{base}. Each statement is a comparison of two stored numbers, written by a fixed rule.', { head: insights.head.number, base: insights.base.number }) : t('Statements about the latest analysis against the one before it.')}>
        {insights.insights.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {insights.insights.map((insight) => (
              <li key={insight.type} className="flex items-start gap-2.5 text-body text-fg">
                <span className="mt-0.5 shrink-0 [&_svg]:size-4" aria-hidden>{insightIcon[insight.tone]}</span>
                <span>{t(INSIGHT_MESSAGE[insight.type], insightVars(insight.values, insight.type))}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-label text-fg-muted">{single ? t('Insights compare two analyses. There is one in this range.') : t('Nothing differs between the two latest analyses in this range.')}</p>
        )}
        {insights.range ? (
          <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
            <h3 className="text-label font-medium text-fg">{t('Over the whole range')}</h3>
            <p className="text-caption text-fg-muted">{t('Analysis #{first} against analysis #{last}, {count} analyses. The first analysis is the starting point.', { first: insights.range.first.number, last: insights.range.last.number, count: f.formatInteger(insights.range.analyses) })}</p>
            {insights.range.insights.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {insights.range.insights.map((insight) => (
                  <li key={insight.type} className="flex items-start gap-2.5 text-body text-fg">
                    <span className="mt-0.5 shrink-0 [&_svg]:size-4" aria-hidden>{insightIcon[insight.tone]}</span>
                    <span>{t(INSIGHT_MESSAGE[insight.type], insightVars(insight.values, insight.type))}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-label text-fg-muted">{t('Nothing differs between the first and the latest analysis of this range.')}</p>
            )}
          </div>
        ) : null}
      </Section>

      <Section id="analytics-health" title={t('Code health trend')} description={t('Technical Debt Score of each analysis, 0–100, higher is better. Click a point to open its analysis.')}>
        <TrendChart points={healthPoints} series={healthSeries} markers={methodologyMarkers} unit="score" domain={[0, 100]} timeZone={timeZone} summary={t('Technical Debt Score per analysis, {count} analyses.', { count: analytics.analyses })} />
        {health.trend ? (
          <p className="text-label text-fg-muted">
            {health.trend.direction === 'flat'
              ? t('The score is {to} in analysis #{last}, the same as in analysis #{first} ({count} analyses).', { to: health.trend.to, first: health.trend.fromAnalysis, last: health.trend.toAnalysis, count: health.trend.points })
              : t('The score went from {from} in analysis #{first} to {to} in analysis #{last}: {delta} points over {count} analyses.', { from: health.trend.from, to: health.trend.to, first: health.trend.fromAnalysis, last: health.trend.toAnalysis, delta: f.formatDelta(health.trend.delta), count: health.trend.points })}
          </p>
        ) : health.noTrendReason ? (
          <p className="text-label text-fg-muted">{t(NO_TREND_MESSAGE[health.noTrendReason])}</p>
        ) : null}
        {versions.length > 1 ? <FormAlert tone="warning">{t('These analyses were scored with different methodology versions ({versions}). Their scores are drawn as separate lines and are not compared with each other.', { versions: versions.map((version) => `v${version}`).join(', ') })}</FormAlert> : null}
      </Section>

      <div className="grid gap-4 xl:grid-cols-2">
        <Section id="analytics-severity" title={t('Technical debt trend')} description={t('Unresolved issues (open and acknowledged) of each analysis, by severity.')}>
          <TrendChart points={issues.points.map((point) => pointOf(point, { critical: point.critical, high: point.high, medium: point.medium, low: point.low, info: point.info }, t('{count} unresolved issues', { count: f.formatInteger(point.unresolved) })))} series={severitySeries} markers={ruleMarkers} timeZone={timeZone} summary={t('Unresolved issues per analysis by severity.')} />
          {ruleMarkers.length > 0 ? <Note>{t('Marked analyses ran with other rules, rule versions or thresholds than the one before. A change at a mark may come from the rules, not from the code.')}</Note> : null}
        </Section>
        <Section id="analytics-status" title={t('Issues by status')} description={t('Open, acknowledged, marked resolved and ignored issues are counted separately. "Detected" is all of them together.')}>
          <TrendChart points={issues.points.map((point) => pointOf(point, { open: point.open, acknowledged: point.acknowledged, resolved: point.resolved, ignored: point.ignored, detected: point.detected }))} series={statusSeries} markers={ruleMarkers} timeZone={timeZone} summary={t('Issues per analysis by status.')} />
          <Note>{t('An issue marked resolved or ignored is still detected in the code. It leaves the open count, not the detected count.')}</Note>
        </Section>
      </div>

      <Section id="analytics-lifecycle" title={t('Issue lifecycle')} description={t('What changed between each analysis and the one before it on this branch. Issues are matched by fingerprint, not by line number.')}>
        {lifecycle.totals ? (
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <Figure label={t('New issues')} value={f.formatInteger(lifecycle.totals.new)} hint={t('Never detected before')} />
            <Figure label={t('Gone from the code')} value={f.formatInteger(lifecycle.totals.disappeared)} hint={t('Verified by a later analysis')} />
            <Figure label={t('Reappeared')} value={f.formatInteger(lifecycle.totals.reappeared)} hint={t('Detected again after disappearing')} />
            <Figure label={t('Persistent')} value={f.formatInteger(lifecycle.totals.persistent)} hint={t('In the latest analysis and the one before')} />
            <Figure label={t('Marked resolved')} value={f.formatInteger(lifecycle.manual.resolved)} hint={t('By a user; the code may be unchanged')} />
            <Figure label={t('Ignored')} value={f.formatInteger(lifecycle.manual.ignored)} hint={t('By a user')} />
          </dl>
        ) : (
          <p className="text-label text-fg-muted">{t('The lifecycle compares an analysis with the one before it. This range holds only the first analysis of the branch.')}</p>
        )}
        <div className="grid gap-4 xl:grid-cols-2">
          <div className="flex flex-col gap-2">
            <h4 className="text-label text-fg">{t('Detected in the code')}</h4>
            <TrendChart points={lifecycle.points.map((point) => pointOf(point, { new: point.new, reappeared: point.reappeared, disappeared: point.disappeared, unverifiedGone: point.unverifiedGone, persistent: point.persistent }, point.baseline ? baselineNote : point.excludedRules > 0 ? t('{count} rules ran differently and were left out', { count: point.excludedRules }) : undefined))} series={codeSeries} timeZone={timeZone} summary={t('New, reappeared, disappeared and persistent issues per analysis.')} />
          </div>
          <div className="flex flex-col gap-2">
            <h4 className="text-label text-fg">{t('Changed by users')}</h4>
            <TrendChart points={lifecycle.points.map((point) => pointOf(point, { manuallyResolved: point.manuallyResolved, manuallyIgnored: point.manuallyIgnored, manuallyReopened: point.manuallyReopened }))} series={manualSeries} timeZone={timeZone} summary={t('Issues marked resolved, ignored or reopened by users, per analysis.')} />
          </div>
        </div>
        <Note>{t('An issue counts as gone from the code only when a later analysis read its file again and did not find it, or the file no longer exists. If the file was skipped or failed to parse, the issue is shown as "not detected, file not analyzed".')}</Note>
        {lifecycle.analysesWithExcludedRules > 0 ? <Note>{t('{count} analyses ran some rules differently than the analysis before. Issues of those rules are left out of that comparison.', { count: lifecycle.analysesWithExcludedRules })}</Note> : null}
        {(lifecycle.totals?.unverifiedGone ?? 0) > 0 ? <Note>{t('{count} issues were not detected again in a file that was not analyzed. They are not counted as resolved.', { count: f.formatInteger(lifecycle.totals?.unverifiedGone ?? 0) })}</Note> : null}
      </Section>

      <Section id="analytics-complexity" title={t('Code complexity')} description={t('Measured by the parsers in the parsed files of each analysis. The limits are fixed, so they do not move with the project\'s rule settings.')}>
        <div className="grid gap-x-6 gap-y-5 md:grid-cols-2 xl:grid-cols-3">
          {complexityCharts.map((entry) => (
            <div key={entry.key} className="flex min-w-0 flex-col gap-1.5">
              <h4 className="text-label text-fg">{entry.label}</h4>
              <TrendChart points={complexity.points.map((point) => pointOf(point, { [entry.key]: point[entry.key] as number | null }))} series={[{ key: entry.key, label: entry.label, color: chart(1), kind: 'line' }]} markers={parserMarkers} unit={entry.unit} timeZone={timeZone} height={160} summary={t('{metric} per analysis.', { metric: entry.label })} />
              <Note>{entry.hint}</Note>
            </div>
          ))}
        </div>
        {complexity.partialAnalyses.length > 0 ? (
          <Note>{t('In {count} analyses of this range the engine had kept only the most complex functions of each large file. Their function length and high-complexity count rest on those functions; analyses made since then measure every function.', { count: f.formatInteger(complexity.partialAnalyses.length) })}</Note>
        ) : null}
        {parserMarkers.length > 0 ? <Note>{t('Marked analyses were measured by another parser version than the one before, which can move these numbers without a change in the code.')}</Note> : null}
      </Section>

      <div className="grid gap-4 xl:grid-cols-2">
        <Section id="analytics-languages" title={t('Language distribution')} description={t('Share of each language among the files that were parsed.')}>
          {languageSeries.length > 0 ? (
            <LanguagePanel series={languageSeries} timeZone={timeZone} files={languageHistory.points.map((point) => pointOf(point, point.files.percent, t('{count} parsed files', { count: f.formatInteger(point.files.total) })))} lines={languageHistory.points.map((point) => pointOf(point, point.lines.percent, t('{count} code lines', { count: f.formatInteger(point.lines.total) })))} />
          ) : (
            <p className="text-label text-fg-muted">{t('No file was parsed in the analyses of this range.')}</p>
          )}
        </Section>
        <Section id="analytics-remediation" title={t('Remediation progress')} description={t('Estimated effort from the debt methodology. These are planning estimates, not time that was worked.')}>
          {remediation.latest ? (
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Figure label={t('Total estimated effort')} value={f.formatEffort(remediation.latest.totalEffort)} hint={t('All issues detected in #{number}', { number: remediation.latest.number })} />
              <Figure label={t('Remaining estimated effort')} value={f.formatEffort(remediation.latest.remainingEffort)} hint={t('{count} unresolved issues', { count: f.formatInteger(remediation.latest.openIssues) })} />
              <Figure label={t('Estimated effort removed')} value={remediation.window ? f.formatEffort(remediation.window.removedEffort) : '—'} hint={remediation.window ? t('{count} issues gone from the code', { count: f.formatInteger(remediation.window.resolvedInCode) }) : t('Needs two analyses')} />
              <Figure label={t('New estimated effort')} value={remediation.window ? f.formatEffort(remediation.window.newEffort) : '—'} hint={remediation.window ? t('From issues new in this range') : t('Needs two analyses')} />
              <Figure label={t('Marked resolved')} value={f.formatInteger(remediation.window?.markedResolved ?? remediation.latest.markedResolved)} hint={t('By users; not counted as removed effort')} />
              <Figure label={t('Open issues')} value={f.formatInteger(remediation.latest.openIssues)} hint={t('{count} ignored', { count: f.formatInteger(remediation.latest.ignored) })} />
            </dl>
          ) : null}
          <TrendChart points={remediation.points.map((point) => pointOf(point, { remainingEffort: point.remainingEffort, detectedEffort: point.detectedEffort }))} series={effortSeries} markers={ruleMarkers} unit="effort" timeZone={timeZone} height={200} summary={t('Remaining estimated remediation effort per analysis.')} />
          <TrendChart points={remediation.points.map((point) => pointOf(point, { newEffort: point.newEffort, removedEffort: point.removedEffort }, point.newEffort === null ? baselineNote : undefined))} series={effortChangeSeries} unit="effort" timeZone={timeZone} height={160} summary={t('New and removed estimated effort per analysis.')} />
        </Section>
      </div>

      <Section id="analytics-hotspots" title={t('File hotspots')} description={hotspots.head ? (hotspots.base ? t('Files with the most unresolved issues in analysis #{head}, against analysis #{base}.', { head: hotspots.head.number, base: hotspots.base.number }) : t('Files with the most unresolved issues in analysis #{head}.', { head: hotspots.head.number })) : ''}>
        {hotspots.files.length > 0 ? (
          <HotspotPanel
            projectId={project.id}
            files={hotspots.files}
            query={apiQuery}
            timeZone={timeZone}
            hasPrevious={hotspots.base !== null}
            severityLabels={Object.fromEntries(SEVERITY_ORDER.map((severity) => [severity, t(SEVERITY_META[severity].label)])) as Record<Severity, string>}
          />
        ) : (
          <p className="text-label text-fg-muted">{t('The latest analysis in this range has no unresolved issue that matches the filters.')}</p>
        )}
      </Section>
    </div>
  );
}
