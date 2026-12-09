import { SEVERITY_META, CATEGORY_LABEL, ISSUE_STATUS_LABEL } from '@/components/analysis/meta';
import { INSIGHT_MESSAGE } from '@/components/analytics/labels';
import { createFormat } from '@/lib/format';
import { localizeIssueText, localizeRemediation } from '@/lib/i18n/issue-text';
import { createT, type T } from '@/lib/i18n/translate';
import type { Insight } from '@/modules/analytics/trends';
import type { AnalysisPart, ComparisonPart, ReportAnalysis, ReportData, ReportIssue, ReportProject } from './data';
import { MAX_PDF_ISSUES, ruleOf } from './data';
import type { Block, ChartColor, Kpi, ReportDocument, Section } from './document';
import { REPORT_SECTION_LABEL, REPORT_SPEC, REPORT_TYPE_LABEL, type ReportParameters, type ReportType } from './schemas';

/*
 * Turns report data into a document (docs/REPORT_TEMPLATES.md). Every statement is a fixed
 * sentence filled with stored numbers; a statement whose numbers are missing is left out or says
 * that the data is missing. Nothing here estimates, predicts or invents a value.
 */

const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'] as const;
const SEVERITY_COLOR: Record<(typeof SEVERITIES)[number], ChartColor> = { CRITICAL: 'critical', HIGH: 'high', MEDIUM: 'medium', LOW: 'low', INFO: 'info' };
const PALETTE: ChartColor[] = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'];

export type ComposeInput = {
  type: ReportType;
  title: string;
  parameters: ReportParameters;
  project: ReportProject;
  data: ReportData;
  generatedAt: Date;
};

type Tools = ReturnType<typeof tools>;

function tools(parameters: ReportParameters) {
  const locale = parameters.locale;
  const t = createT(locale);
  const f = createFormat(locale);
  const zone = { timeZone: parameters.timeZone };
  const dateTime = new Intl.DateTimeFormat(f.tag, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', ...zone });
  const day = new Intl.DateTimeFormat(f.tag, { year: 'numeric', month: 'short', day: 'numeric', ...zone });
  const shortDay = new Intl.DateTimeFormat(f.tag, { month: 'short', day: 'numeric', ...zone });
  const decimal = new Intl.NumberFormat(f.tag, { maximumFractionDigits: 2 });
  return {
    t,
    f,
    locale,
    int: (value: number | null | undefined) => (value === null || value === undefined ? '—' : f.formatInteger(value)),
    dec: (value: number | null | undefined) => (value === null || value === undefined ? '—' : decimal.format(value)),
    effort: (minutes: number | null | undefined) => (minutes === null || minutes === undefined ? '—' : f.formatEffort(minutes)),
    when: (value: Date | string | null | undefined) => (value ? dateTime.format(new Date(value)) : '—'),
    day: (value: Date | string | null | undefined) => (value ? day.format(new Date(value)) : '—'),
    point: (number: number, date: string | null) => `#${number}${date ? ` · ${shortDay.format(new Date(date))}` : ''}`,
    severity: (value: string) => t(SEVERITY_META[value as keyof typeof SEVERITY_META]?.label ?? value),
    category: (value: string) => t(CATEGORY_LABEL[value as keyof typeof CATEGORY_LABEL] ?? value),
    status: (value: string) => t(ISSUE_STATUS_LABEL[value as keyof typeof ISSUE_STATUS_LABEL] ?? value),
    percent: (part: number, whole: number) => (whole > 0 ? f.formatPercent(part / whole, 0) : '—'),
  };
}

const location = (issue: { filePath: string; startLine: number; endLine?: number | null }) => `${issue.filePath}:${issue.startLine}${issue.endLine && issue.endLine !== issue.startLine ? `–${issue.endLine}` : ''}`;

function scoreText(k: Tools, score: number | null, status: string | null | undefined) {
  if (status !== 'OK' || score === null) return k.t('Not enough data');
  return `${k.int(score)} / 100`;
}

function analysisMeta(k: Tools, analysis: ReportAnalysis) {
  return [
    { label: k.t('Analysis'), value: `#${analysis.number}` },
    { label: k.t('Analysis date'), value: k.when(analysis.finishedAt) },
    { label: k.t('Branch'), value: analysis.branch ?? '—' },
    { label: k.t('Commit'), value: analysis.commitSha ? analysis.commitSha.slice(0, 12) : '—' },
    { label: k.t('Analysis engine'), value: k.t('Debt engine v{engine}, score methodology v{methodology}', { engine: analysis.engineVersion, methodology: analysis.methodologyVersion ?? '—' }) },
  ];
}

function issueCounts(k: Tools, part: AnalysisPart): Kpi[] {
  const { score, statuses } = part.overview;
  const current = score.evaluated ? score.current : null;
  return [
    { label: k.t('Technical Debt Score'), value: scoreText(k, current?.score ?? null, current?.status), hint: k.t('0–100, higher is better') },
    { label: k.t('Unresolved issues'), value: k.int(statuses.unresolved), hint: k.t('{detected} detected in total', { detected: k.int(statuses.detected) }) },
    { label: k.t('Critical and high'), value: k.int((current?.counts.critical ?? 0) + (current?.counts.high ?? 0)), tone: (current?.counts.critical ?? 0) > 0 ? 'negative' : 'neutral' },
    { label: k.t('Estimated effort'), value: k.effort(current?.estimatedEffortMinutes), hint: k.t('An estimate, not time spent') },
  ];
}

const severityBars = (k: Tools, part: AnalysisPart): Block => ({
  kind: 'bars',
  title: k.t('Unresolved issues by severity'),
  items: part.distributions.severity.filter((row) => row.issues > 0).map((row) => ({ label: k.severity(row.severity), value: row.issues, display: k.int(row.issues), color: SEVERITY_COLOR[row.severity] })),
  empty: k.t('No unresolved issues.'),
});

const categoryBars = (k: Tools, part: AnalysisPart): Block => ({
  kind: 'bars',
  title: k.t('Unresolved issues by category'),
  items: part.distributions.category.map((row, index) => ({ label: k.category(row.category), value: row.issues, display: k.int(row.issues), color: PALETTE[index % PALETTE.length] as ChartColor })),
  empty: k.t('No unresolved issues.'),
});

function metricsBlocks(k: Tools, analysis: ReportAnalysis): Block[] {
  const m = analysis.metrics;
  const files = analysis.files;
  const blocks: Block[] = [
    {
      kind: 'kpis',
      items: [
        { label: k.t('Files analyzed'), value: k.int(files.analyzed), hint: k.t('{skipped} skipped · {failed} failed', { skipped: k.int(files.skipped), failed: k.int(files.failed) }) },
        { label: k.t('Code lines'), value: k.int(m?.codeLines) },
        { label: k.t('Functions'), value: k.int(m?.functions) },
        { label: k.t('Average complexity'), value: k.dec(m?.averageComplexity) },
      ],
    },
  ];
  if (!m) return [...blocks, { kind: 'note', text: k.t('This analysis stored no code metrics.') }];
  blocks.push({
    kind: 'table',
    columns: [{ label: k.t('Metric'), width: 3 }, { label: k.t('Value'), width: 1, align: 'right' }],
    rows: [
      [k.t('Total lines'), k.int(m.totalLines)],
      [k.t('Comment lines'), k.int(m.commentLines)],
      [k.t('Classes'), k.int(m.classes)],
      [k.t('Highest cyclomatic complexity'), k.int(m.maxComplexity)],
      [k.t('Longest function (lines)'), k.int(m.maxFunctionLength)],
      [k.t('Deepest nesting'), k.int(m.maxNestingDepth)],
      [k.t('Most parameters'), k.int(m.maxParameterCount)],
    ],
    empty: '',
  });
  const languages = m.languages.filter((entry) => entry.files > 0);
  if (languages.length > 0) blocks.push({ kind: 'bars', title: k.t('Files by language'), items: languages.map((entry, index) => ({ label: entry.language, value: entry.files, display: k.int(entry.files), color: PALETTE[index % PALETTE.length] as ChartColor })), empty: '' });
  return blocks;
}

function hotspotBlocks(k: Tools, part: AnalysisPart): Block[] {
  return [
    {
      kind: 'table',
      columns: [{ label: k.t('File'), width: 6, mono: true }, { label: k.t('Issues'), width: 1, align: 'right' }, { label: k.t('Critical'), width: 1, align: 'right' }, { label: k.t('High'), width: 1, align: 'right' }, { label: k.t('Estimated effort'), width: 1.6, align: 'right' }],
      rows: part.hotspots.files.map((file) => [file.filePath, k.int(file.issues), k.int(file.bySeverity.CRITICAL), k.int(file.bySeverity.HIGH), k.effort(file.estimatedEffortMinutes)]),
      empty: k.t('No file has unresolved issues.'),
    },
    {
      kind: 'table',
      columns: [{ label: k.t('Most complex functions'), width: 6, mono: true }, { label: k.t('Complexity'), width: 1.4, align: 'right' }, { label: k.t('Lines'), width: 1, align: 'right' }],
      rows: part.hotspots.functions.map((fn) => [`${fn.name} — ${fn.filePath}${fn.line ? `:${fn.line}` : ''}`, k.int(fn.complexity), k.int(fn.length)]),
      empty: k.t('No function was measured.'),
    },
  ];
}

function findingsTable(k: Tools, issues: readonly ReportIssue[]): Block {
  return {
    kind: 'table',
    columns: [{ label: k.t('Severity'), width: 1.2 }, { label: k.t('Issue'), width: 5 }, { label: k.t('Location'), width: 4, mono: true }, { label: k.t('Effort'), width: 1.1, align: 'right' }],
    rows: issues.map((issue) => [k.severity(issue.severity), localizeIssueText(k.locale, issue.title), location(issue), k.effort(issue.effortMinutes)]),
    empty: k.t('No issue matches the filters of this report.'),
  };
}

/** Recommendations by fixed rules over the analysis' own numbers, most urgent first. */
function recommendations(k: Tools, part: AnalysisPart): Block {
  const items: { text: string; tone?: 'negative' | 'warning' | 'neutral' }[] = [];
  const score = part.overview.score.evaluated ? part.overview.score.current : null;
  const critical = score?.counts.critical ?? 0;
  const high = score?.counts.high ?? 0;
  if (critical > 0) items.push({ text: k.t('Fix the {count} critical issues first: they weigh most in the score and point to the riskiest code.', { count: k.int(critical) }), tone: 'negative' });
  if (high > 0) items.push({ text: k.t('Plan the {count} high-severity issues next.', { count: k.int(high) }), tone: 'warning' });
  const heaviest = Object.entries(score?.categories ?? {}).sort((a, b) => b[1].points - a[1].points)[0];
  if (heaviest && heaviest[1].points > 0) items.push({ text: k.t('{category} issues lower the score the most ({count} issues). Addressing them gives the largest improvement.', { category: k.category(heaviest[0]), count: k.int(heaviest[1].issues) }) });
  const hotspot = part.hotspots.files[0];
  if (hotspot) items.push({ text: k.t('{path} has the most unresolved issues ({count}). Refactoring it removes debt in one place.', { path: hotspot.filePath, count: k.int(hotspot.issues) }) });
  const fn = part.hotspots.functions[0];
  if (fn && fn.complexity > 15) items.push({ text: k.t('Split {name} in {path}: its cyclomatic complexity is {complexity}.', { name: fn.name, path: fn.filePath, complexity: k.int(fn.complexity) }) });
  if (items.length === 0) items.push({ text: k.t('No unresolved issue needs attention in this analysis.') });
  return { kind: 'bullets', items };
}

function sectionsOf(type: ReportType, parameters: ReportParameters, build: Record<string, () => Block[]>, k: Tools): Section[] {
  const wanted = parameters.sections.length > 0 ? parameters.sections : REPORT_SPEC[type].sections;
  return REPORT_SPEC[type].sections.filter((id) => wanted.includes(id) && build[id]).map((id) => ({ id, title: k.t(REPORT_SECTION_LABEL[id] ?? id), blocks: (build[id] as () => Block[])() }));
}

function filterNote(k: Tools, parameters: ReportParameters): Block | null {
  const parts = [
    ...(parameters.severities.length > 0 ? [k.t('severity: {values}', { values: parameters.severities.map(k.severity).join(', ') })] : []),
    ...(parameters.categories.length > 0 ? [k.t('category: {values}', { values: parameters.categories.map(k.category).join(', ') })] : []),
  ];
  return parts.length > 0 ? { kind: 'note', text: k.t('Issue lists are narrowed by {filters}. The score and the totals cover the whole analysis.', { filters: parts.join('; ') }) } : null;
}

function analysisReport(k: Tools, input: ComposeInput, part: AnalysisPart): Section[] {
  const filters = filterNote(k, input.parameters);
  return sectionsOf(input.type, input.parameters, {
    overview: () => [{ kind: 'kpis', items: issueCounts(k, part) }, ...(part.overview.score.evaluated && part.overview.score.recorded?.status !== 'OK' ? [{ kind: 'note' as const, text: k.t('The score could not be calculated: there was not enough data in this analysis.') }] : [])],
    severity: () => [severityBars(k, part)],
    category: () => [categoryBars(k, part)],
    metrics: () => metricsBlocks(k, part.analysis),
    hotspots: () => hotspotBlocks(k, part),
    findings: () => [...(filters ? [filters] : []), findingsTable(k, part.issues), ...(part.matchingIssues > part.issues.length ? [{ kind: 'note' as const, text: k.t('The {shown} most severe of {total} matching issues are listed. The technical debt report lists all of them.', { shown: k.int(part.issues.length), total: k.int(part.matchingIssues) }) }] : [])],
    recommendations: () => [recommendations(k, part)],
  }, k);
}

function technicalDebtReport(k: Tools, input: ComposeInput, part: AnalysisPart): Section[] {
  const filters = filterNote(k, input.parameters);
  return sectionsOf(input.type, input.parameters, {
    overview: () => [{ kind: 'kpis', items: issueCounts(k, part) }, severityBars(k, part), ...(filters ? [filters] : [])],
    issues: () => {
      const blocks: Block[] = part.issues.map((issue) => {
        const rule = ruleOf(issue.ruleId);
        const lines = [
          [k.t('Severity'), k.severity(issue.severity)],
          [k.t('Category'), k.category(issue.category)],
          [k.t('Confidence'), `${k.int(issue.confidenceScore)} / 100`],
          [k.t('Status'), k.status(issue.status)],
          [k.t('Location'), location(issue)],
          [k.t('Rule'), `${k.t(rule.name)} (${issue.ruleId} v${issue.ruleVersion})`],
          [k.t('Estimated effort'), k.effort(issue.effortMinutes)],
        ];
        const fields: [string, string][] = [...(lines as [string, string][]), [k.t('Description'), localizeIssueText(k.locale, issue.description)]];
        if (rule.description) fields.push([k.t('Why it matters'), k.t(rule.description)]);
        if (issue.suggestion) fields.push([k.t('Suggested fix'), localizeRemediation(k.t, issue.suggestion)]);
        return { kind: 'record', title: localizeIssueText(k.locale, issue.title), badge: { text: k.severity(issue.severity), color: SEVERITY_COLOR[issue.severity] }, fields } satisfies Block;
      });
      if (blocks.length === 0) blocks.push({ kind: 'note', text: k.t('No issue matches the filters of this report.') });
      if (part.matchingIssues > part.issues.length) blocks.push({ kind: 'note', text: k.t('The PDF lists the {shown} most severe of {total} matching issues. The CSV and JSON exports hold all of them.', { shown: k.int(part.issues.length), total: k.int(part.matchingIssues) }) });
      return blocks;
    },
  }, k);
}

const insightBullets = (k: Tools, insights: readonly Insight[]) =>
  insights.map((insight) => {
    const values = Object.fromEntries(Object.entries(insight.values).map(([key, value]) => [key, insight.type.includes('EFFORT_') ? k.effort(value) : insight.type.includes('COMPLEXITY_') ? k.dec(value) : k.int(value)]));
    if (insight.values.minutes !== undefined) values.effort = k.effort(insight.values.minutes);
    return { text: k.t(INSIGHT_MESSAGE[insight.type], values), tone: insight.tone };
  });

type Analytics = Extract<ReportData, { analytics: unknown }>['analytics'];

function rangeLabel(k: Tools, analytics: Analytics) {
  return `${analytics.range.from ? k.day(analytics.range.from) : k.t('Start')} – ${k.day(analytics.range.to)}`;
}

function executiveSummary(k: Tools, input: ComposeInput, part: AnalysisPart, analytics: Analytics): Section[] {
  const score = part.overview.score.evaluated ? part.overview.score.current : null;
  const statuses = part.overview.statuses;
  return sectionsOf(input.type, input.parameters, {
    health: () => [
      { kind: 'kpis', items: issueCounts(k, part).slice(0, 2) },
      {
        kind: 'paragraph',
        text:
          score?.score !== null && score?.score !== undefined && score.status === 'OK'
            ? k.t('The Technical Debt Score of the latest analysis is {score} out of 100. 100 means that no maintainability problem was detected; every detected problem lowers the score according to its severity and the size of the code.', { score: k.int(score.score) })
            : k.t('The latest analysis did not have enough data for a score. The issue counts below are still valid.'),
      },
    ],
    debt: () => [
      { kind: 'paragraph', text: k.t('"Technical debt" means parts of the code that work but are harder than necessary to change: very complex functions, duplicated code, very large files and similar. The analysis found {unresolved} such problems that are still open. Fixing them is estimated at {effort} of work.', { unresolved: k.int(statuses.unresolved), effort: k.effort(score?.estimatedEffortMinutes) }) },
      severityBars(k, part),
    ],
    risks: () => {
      const critical = score?.counts.critical ?? 0;
      const files = part.hotspots.files.slice(0, 5);
      return [
        { kind: 'paragraph', text: critical > 0 ? k.t('{count} problems are rated critical: they are the most likely to cause errors or slow down changes.', { count: k.int(critical) }) : k.t('No problem is rated critical.') },
        { kind: 'table', columns: [{ label: k.t('Where the problems concentrate'), width: 6, mono: true }, { label: k.t('Issues'), width: 1, align: 'right' }], rows: files.map((file) => [file.filePath, k.int(file.issues)]), empty: k.t('No file has unresolved issues.') },
      ];
    },
    priorities: () => [recommendations(k, part)],
    change: () => {
      const insights = analytics.insights.range?.insights ?? analytics.insights.insights;
      if (analytics.analyses < 2) return [{ kind: 'note', text: k.t('A change over time needs at least two analyses in the range. There are {count}.', { count: k.int(analytics.analyses) }) }];
      return [
        { kind: 'paragraph', text: k.t('Compared over {count} analyses between {range}.', { count: k.int(analytics.analyses), range: rangeLabel(k, analytics) }) },
        insights.length > 0 ? { kind: 'bullets', items: insightBullets(k, insights) } : { kind: 'note', text: k.t('Nothing changed between the compared analyses.') },
      ];
    },
    actions: () => {
      const items: { text: string; tone?: 'negative' | 'warning' | 'neutral' }[] = [];
      if ((score?.counts.critical ?? 0) > 0) items.push({ text: k.t('Schedule time to fix the critical problems before new features are built on the affected code.'), tone: 'negative' });
      if (part.hotspots.files[0]) items.push({ text: k.t('Give the files where problems concentrate a dedicated clean-up task.') });
      if (statuses.unresolved > 0) items.push({ text: k.t('Run an analysis after each larger change to confirm that the numbers improve.') });
      if (items.length === 0) items.push({ text: k.t('Keep running analyses regularly to keep the code in this state.') });
      return [{ kind: 'bullets', items }];
    },
  }, k);
}

function analyticsCharts(k: Tools, input: ComposeInput, analytics: Analytics): Section[] {
  const labels = (points: readonly { number: number; date: string | null }[]) => points.map((point) => k.point(point.number, point.date));
  const empty = k.t('No completed analysis in this range.');
  return sectionsOf(input.type, input.parameters, {
    score: () => {
      const points = analytics.health.points;
      const versions = analytics.health.methodologyVersions;
      return [
        { kind: 'paragraph', text: k.t('{count} analyses of branch {branch} between {range}.', { count: k.int(analytics.analyses), branch: analytics.branch ?? '—', range: rangeLabel(k, analytics) }) },
        { kind: 'chart', title: k.t('Technical Debt Score per analysis'), style: 'line', labels: labels(points), series: versions.map((version, index) => ({ label: k.t('Methodology v{version}', { version }), color: index === versions.length - 1 ? 'primary' : 'muted', values: points.map((point) => (point.methodologyVersion === version ? point.score : null)) })), format: 'score', domain: [0, 100], empty },
        ...(versions.length > 1 ? [{ kind: 'note' as const, text: k.t('These analyses were scored with different methodology versions. Their scores are drawn as separate lines and are not compared.'), tone: 'warning' as const }] : []),
        ...(analytics.health.trend ? [{ kind: 'paragraph' as const, text: k.t('The score went from {from} in analysis #{first} to {to} in analysis #{last}.', { from: k.int(analytics.health.trend.from), to: k.int(analytics.health.trend.to), first: analytics.health.trend.fromAnalysis, last: analytics.health.trend.toAnalysis }) }] : []),
        ...(analytics.insights.range ? [{ kind: 'bullets' as const, items: insightBullets(k, analytics.insights.range.insights) }] : []),
      ];
    },
    issues: () => [
      { kind: 'chart', title: k.t('Unresolved issues by severity'), style: 'stacked', labels: labels(analytics.issues.points), series: SEVERITIES.map((severity) => ({ label: k.severity(severity), color: SEVERITY_COLOR[severity], values: analytics.issues.points.map((point) => point[severity.toLowerCase() as 'critical']) })), format: 'integer', empty },
      ...(analytics.issues.ruleChanges.length > 0 ? [{ kind: 'note' as const, text: k.t('The rules or their thresholds changed at analysis {numbers}. A change there may come from the rules, not from the code.', { numbers: analytics.issues.ruleChanges.map((change) => `#${change.number}`).join(', ') }), tone: 'warning' as const }] : []),
      { kind: 'table', columns: [{ label: k.t('Analysis'), width: 2 }, { label: k.t('Unresolved'), width: 1, align: 'right' }, { label: k.t('Critical'), width: 1, align: 'right' }, { label: k.t('High'), width: 1, align: 'right' }, { label: k.t('Marked resolved'), width: 1.4, align: 'right' }, { label: k.t('Ignored'), width: 1, align: 'right' }], rows: analytics.issues.points.map((point) => [k.point(point.number, point.date), k.int(point.unresolved), k.int(point.critical), k.int(point.high), k.int(point.resolved), k.int(point.ignored)]), empty },
    ],
    lifecycle: () => {
      const points = analytics.lifecycle.points.filter((point) => !point.baseline);
      return [
        { kind: 'chart', title: k.t('New and resolved issues per analysis'), style: 'line', labels: labels(analytics.lifecycle.points), series: [{ label: k.t('New'), color: 'critical', values: analytics.lifecycle.points.map((point) => point.new) }, { label: k.t('Gone from the code'), color: 'positive', values: analytics.lifecycle.points.map((point) => point.disappeared) }], format: 'integer', empty },
        analytics.lifecycle.totals
          ? { kind: 'kpis', items: [{ label: k.t('New issues'), value: k.int(analytics.lifecycle.totals.new) }, { label: k.t('Gone from the code'), value: k.int(analytics.lifecycle.totals.disappeared), tone: 'positive' }, { label: k.t('Reappeared'), value: k.int(analytics.lifecycle.totals.reappeared) }, { label: k.t('Marked resolved'), value: k.int(analytics.lifecycle.manual.resolved), hint: k.t('By users; the code may be unchanged') }] }
          : { kind: 'note', text: k.t('The lifecycle compares an analysis with the one before it. This range holds only the first analysis of the branch.') },
        ...(points.length > 0 ? [{ kind: 'note' as const, text: k.t('An issue counts as gone only when a later analysis read its file again and did not find it.') }] : []),
      ];
    },
    complexity: () => [
      { kind: 'chart', title: k.t('Average cyclomatic complexity'), style: 'line', labels: labels(analytics.complexity.points), series: [{ label: k.t('Average'), color: 'primary', values: analytics.complexity.points.map((point) => point.averageComplexity) }], format: 'decimal', empty },
      { kind: 'table', columns: [{ label: k.t('Analysis'), width: 2 }, { label: k.t('Average'), width: 1, align: 'right' }, { label: k.t('Maximum'), width: 1, align: 'right' }, { label: k.t('High-complexity functions'), width: 2, align: 'right' }, { label: k.t('Large files'), width: 1.2, align: 'right' }], rows: analytics.complexity.points.map((point) => [k.point(point.number, point.date), k.dec(point.averageComplexity), k.int(point.maximumComplexity), k.int(point.highComplexityFunctions), k.int(point.largeFiles)]), empty },
      ...(analytics.complexity.parserChanges.length > 0 ? [{ kind: 'note' as const, text: k.t('A parser version changed at analysis {numbers}, which can move these numbers without a change in the code.', { numbers: analytics.complexity.parserChanges.map((change) => `#${change.number}`).join(', ') }), tone: 'warning' as const }] : []),
    ],
    hotspots: () => [
      { kind: 'table', columns: [{ label: k.t('File'), width: 6, mono: true }, { label: k.t('Issues'), width: 1, align: 'right' }, { label: k.t('Previous'), width: 1.2, align: 'right' }, { label: k.t('Max complexity'), width: 1.6, align: 'right' }], rows: analytics.hotspots.files.map((file) => [file.movedFrom ? `${file.filePath} (← ${file.movedFrom.path})` : file.filePath, k.int(file.issues), file.previousIssues === null ? '—' : k.int(file.previousIssues), k.int(file.maxComplexity)]), empty: k.t('No file has unresolved issues.') },
    ],
    remediation: () => remediationBlocks(k, analytics),
  }, k);
}

function remediationBlocks(k: Tools, analytics: Analytics): Block[] {
  const r = analytics.remediation;
  return [
    { kind: 'chart', title: k.t('Remaining estimated effort per analysis'), style: 'line', labels: r.points.map((point) => k.point(point.number, point.date)), series: [{ label: k.t('Remaining'), color: 'primary', values: r.points.map((point) => point.remainingEffort) }], format: 'effort', empty: k.t('No completed analysis in this range.') },
    ...(r.window ? [{ kind: 'kpis' as const, items: [{ label: k.t('Estimated effort removed'), value: k.effort(r.window.removedEffort), tone: 'positive' as const }, { label: k.t('New estimated effort'), value: k.effort(r.window.newEffort) }, { label: k.t('Issues gone from the code'), value: k.int(r.window.resolvedInCode) }, { label: k.t('Marked resolved'), value: k.int(r.window.markedResolved), hint: k.t('By users') }] }] : []),
    { kind: 'note', text: k.t('Effort values are planning estimates from the debt methodology, not time that was worked.') },
  ];
}

function remediationReport(k: Tools, input: ComposeInput, part: AnalysisPart, analytics: Analytics): Section[] {
  const s = part.overview.statuses;
  const handled = s.resolved + s.ignored;
  return sectionsOf(input.type, input.parameters, {
    status: () => [
      { kind: 'kpis', items: [{ label: k.t('Detected'), value: k.int(s.detected) }, { label: k.t('Open'), value: k.int(s.open) }, { label: k.t('Acknowledged'), value: k.int(s.acknowledged) }, { label: k.t('Resolved'), value: k.int(s.resolved), tone: 'positive' }, { label: k.t('Ignored'), value: k.int(s.ignored) }, { label: k.t('Resolution rate'), value: k.percent(s.resolved, s.detected), hint: k.t('Marked resolved ÷ detected') }] },
      { kind: 'bars', title: k.t('Issues by status'), items: [{ label: k.t('Open'), value: s.open, display: k.int(s.open), color: 'high' as ChartColor }, { label: k.t('Acknowledged'), value: s.acknowledged, display: k.int(s.acknowledged), color: 'medium' as ChartColor }, { label: k.t('Resolved'), value: s.resolved, display: k.int(s.resolved), color: 'positive' as ChartColor }, { label: k.t('Ignored'), value: s.ignored, display: k.int(s.ignored), color: 'muted' as ChartColor }].filter((item) => item.value > 0), empty: k.t('No issue was detected.') },
      { kind: 'note', text: k.t('"Resolved" is a status set by a user; the issue is still detected in analysis #{number}. An issue that left the code does not appear in a later analysis at all.', { number: part.analysis.number }) },
    ],
    progress: () => remediationBlocks(k, analytics),
    priorities: () => [findingsTable(k, part.issues)],
    assessment: () => {
      const items: { text: string; tone?: 'positive' | 'negative' | 'neutral' }[] = [];
      items.push({ text: k.t('{handled} of {detected} detected issues were resolved or ignored by users; {unresolved} are still open or acknowledged.', { handled: k.int(handled), detected: k.int(s.detected), unresolved: k.int(s.unresolved) }) });
      const window = analytics.remediation.window;
      if (window) items.push({ text: k.t('In the range, {gone} issues left the code and {new} new ones were detected.', { gone: k.int(window.resolvedInCode), new: k.int(analytics.lifecycle.totals?.new ?? 0) }), tone: window.resolvedInCode >= (analytics.lifecycle.totals?.new ?? 0) ? 'positive' : 'negative' });
      else items.push({ text: k.t('Progress over time needs at least two analyses in the range.') });
      return [{ kind: 'bullets', items }];
    },
  }, k);
}

function comparisonReport(k: Tools, input: ComposeInput, part: ComparisonPart): Section[] {
  const { metrics, comparison, items } = part;
  const rows = (list: typeof items.new) => list.map((item) => [k.severity(item.severity), localizeIssueText(k.locale, item.title), location(item)]);
  const columns = [{ label: k.t('Severity'), width: 1.2 }, { label: k.t('Issue'), width: 5 }, { label: k.t('Location'), width: 4, mono: true }];
  const more = (bucket: keyof typeof items) => (comparison.totals[bucket] > items[bucket].length ? [{ kind: 'note' as const, text: k.t('{shown} of {total} are listed. The JSON export holds the same list.', { shown: k.int(items[bucket].length), total: k.int(comparison.totals[bucket]) }) }] : []);
  return sectionsOf(input.type, input.parameters, {
    analyses: () => [
      { kind: 'table', columns: [{ label: '', width: 2 }, { label: k.t('Earlier analysis'), width: 2 }, { label: k.t('Later analysis'), width: 2 }], rows: [[k.t('Analysis'), `#${metrics.base.number}`, `#${metrics.head.number}`], [k.t('Date'), k.when(metrics.base.finishedAt), k.when(metrics.head.finishedAt)], [k.t('Branch'), metrics.base.branch ?? '—', metrics.head.branch ?? '—'], [k.t('Commit'), metrics.base.commitSha?.slice(0, 12) ?? '—', metrics.head.commitSha?.slice(0, 12) ?? '—'], [k.t('Score methodology'), `v${metrics.base.methodologyVersion ?? '—'}`, `v${metrics.head.methodologyVersion ?? '—'}`]], empty: '' },
      ...(comparison.rules.excluded.length > 0 ? [{ kind: 'note' as const, text: k.t('{count} rules ran differently in the two analyses. Their issues are left out of the comparison.', { count: k.int(comparison.rules.excluded.length) }), tone: 'warning' as const }] : []),
    ],
    score: () => [
      comparison.scoreComparable && metrics.base.score !== null && metrics.head.score !== null
        ? { kind: 'kpis', items: [{ label: k.t('Earlier score'), value: k.int(metrics.base.score) }, { label: k.t('Later score'), value: k.int(metrics.head.score) }, { label: k.t('Change'), value: k.f.formatDelta(metrics.head.score - metrics.base.score), tone: metrics.head.score >= metrics.base.score ? 'positive' : 'negative' }] }
        : { kind: 'note', text: comparison.scoreNote === 'METHODOLOGY' ? k.t('The two analyses were scored with different methodology versions (v{from}, v{to}). Their scores are not compared.', { from: metrics.base.methodologyVersion ?? '—', to: metrics.head.methodologyVersion ?? '—' }) : k.t('One of the analyses had not enough data for a score. The scores are not compared.'), tone: 'warning' },
    ],
    changes: () => [
      { kind: 'kpis', items: [{ label: k.t('New issues'), value: k.int(comparison.totals.new), tone: comparison.totals.new > 0 ? 'negative' : 'neutral' }, { label: k.t('Resolved issues'), value: k.int(comparison.totals.gone), tone: comparison.totals.gone > 0 ? 'positive' : 'neutral' }, { label: k.t('Continuing issues'), value: k.int(comparison.totals.persistent + comparison.totals.increased + comparison.totals.decreased) }] },
      { kind: 'paragraph', text: k.t('New issues') },
      { kind: 'table', columns, rows: rows(items.new), empty: k.t('No new issues.') },
      ...more('new'),
      { kind: 'paragraph', text: k.t('Resolved issues: no longer detected in the later analysis') },
      { kind: 'table', columns, rows: rows(items.gone), empty: k.t('No issue was resolved.') },
      ...more('gone'),
    ],
    severity: () => [
      { kind: 'kpis', items: [{ label: k.t('Severity increased'), value: k.int(comparison.totals.increased), tone: comparison.totals.increased > 0 ? 'negative' : 'neutral' }, { label: k.t('Severity decreased'), value: k.int(comparison.totals.decreased), tone: comparison.totals.decreased > 0 ? 'positive' : 'neutral' }] },
      { kind: 'table', columns: [{ label: k.t('Severity'), width: 2 }, { label: k.t('Earlier analysis'), width: 1, align: 'right' }, { label: k.t('Later analysis'), width: 1, align: 'right' }], rows: (['critical', 'high', 'medium', 'low'] as const).map((key) => [k.severity(key.toUpperCase()), k.int(metrics.base[key]), k.int(metrics.head[key])]), empty: '' },
      { kind: 'table', columns, rows: rows([...items.increased, ...items.decreased]), empty: k.t('No issue changed its severity.') },
    ],
    complexity: () => {
      const [a, b] = [part.base.metrics, part.head.metrics];
      return [{ kind: 'table', columns: [{ label: k.t('Metric'), width: 3 }, { label: k.t('Earlier analysis'), width: 1, align: 'right' }, { label: k.t('Later analysis'), width: 1, align: 'right' }], rows: [[k.t('Average complexity'), k.dec(a?.averageComplexity), k.dec(b?.averageComplexity)], [k.t('Highest cyclomatic complexity'), k.int(a?.maxComplexity), k.int(b?.maxComplexity)], [k.t('Longest function (lines)'), k.int(a?.maxFunctionLength), k.int(b?.maxFunctionLength)], [k.t('Code lines'), k.int(a?.codeLines), k.int(b?.codeLines)], [k.t('Functions'), k.int(a?.functions), k.int(b?.functions)]], empty: '' }];
    },
    assessment: () => {
      const bullets: { text: string; tone?: 'positive' | 'negative' | 'neutral' }[] = [];
      const net = comparison.totals.gone - comparison.totals.new;
      bullets.push({ text: net > 0 ? k.t('{count} more issues were resolved than introduced.', { count: k.int(net) }) : net < 0 ? k.t('{count} more issues were introduced than resolved.', { count: k.int(-net) }) : k.t('As many issues were resolved as were introduced.'), tone: net > 0 ? 'positive' : net < 0 ? 'negative' : 'neutral' });
      if (comparison.scoreComparable && metrics.base.score !== null && metrics.head.score !== null && metrics.base.score !== metrics.head.score) bullets.push({ text: metrics.head.score > metrics.base.score ? k.t('The score improved by {points} points.', { points: k.int(metrics.head.score - metrics.base.score) }) : k.t('The score fell by {points} points.', { points: k.int(metrics.base.score - metrics.head.score) }), tone: metrics.head.score > metrics.base.score ? 'positive' : 'negative' });
      return [{ kind: 'bullets', items: bullets }];
    },
  }, k);
}

function projectMeta(k: Tools, input: ComposeInput) {
  return [
    { label: k.t('Project'), value: input.project.name },
    { label: k.t('Repository'), value: input.project.repository ?? '—' },
    { label: k.t('Generated'), value: `${k.when(input.generatedAt)} (${input.parameters.timeZone})` },
  ];
}

/** The document of a report, in the report's language. */
export function composeReport(input: ComposeInput): ReportDocument {
  const k = tools(input.parameters);
  const { data } = input;
  let sections: Section[];
  let meta = projectMeta(k, input);
  switch (data.type) {
    case 'ANALYSIS':
      sections = analysisReport(k, input, data.current);
      meta = [...meta, ...analysisMeta(k, data.current.analysis)];
      break;
    case 'TECHNICAL_DEBT':
      sections = technicalDebtReport(k, input, data.current);
      meta = [...meta, ...analysisMeta(k, data.current.analysis)];
      break;
    case 'EXECUTIVE_SUMMARY':
      sections = executiveSummary(k, input, data.current, data.analytics);
      meta = [...meta, ...analysisMeta(k, data.current.analysis).slice(0, 3), { label: k.t('Compared range'), value: rangeLabel(k, data.analytics) }];
      break;
    case 'REMEDIATION_PROGRESS':
      sections = remediationReport(k, input, data.current, data.analytics);
      meta = [...meta, ...analysisMeta(k, data.current.analysis).slice(0, 3), { label: k.t('Compared range'), value: rangeLabel(k, data.analytics) }];
      break;
    case 'HISTORICAL_ANALYTICS':
      sections = analyticsCharts(k, input, data.analytics);
      meta = [...meta, { label: k.t('Branch'), value: data.analytics.branch ?? '—' }, { label: k.t('Range'), value: rangeLabel(k, data.analytics) }, { label: k.t('Analyses'), value: k.int(data.analytics.analyses) }];
      break;
    case 'COMPARISON':
      sections = comparisonReport(k, input, data.comparison);
      meta = [...meta, { label: k.t('Analyses'), value: `#${data.comparison.metrics.base.number} → #${data.comparison.metrics.head.number}` }, { label: k.t('Branch'), value: data.comparison.metrics.head.branch ?? '—' }];
      break;
  }
  return { title: input.title, kind: k.t(REPORT_TYPE_LABEL[input.type]), meta, sections, footer: `${input.project.name} · ${k.t('Code Debt Radar')} · ${k.when(input.generatedAt)}` };
}

export { MAX_PDF_ISSUES };
export type { T };
