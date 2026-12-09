import {
  ChartNoAxesColumn,
  FileCode2,
  FolderGit2,
  History,
  LayoutDashboard,
  ListChecks,
  Search,
  Settings,
  Users,
} from 'lucide-react';
import type { ReactNode } from 'react';

import { CATEGORY_LABEL } from '@/components/analysis/meta';
import { DebtScore, RatingBadge } from '@/components/analysis/debt-score';
import { SeverityBadge } from '@/components/analysis/severity';
import { IssueStatusBadge, RunStatusBadge } from '@/components/analysis/status';
import {
  PREVIEW_CATEGORIES,
  PREVIEW_COMPLEXITY,
  PREVIEW_ISSUES,
  PREVIEW_PROJECT,
  PREVIEW_RUNS,
  PREVIEW_SEVERITY,
  PREVIEW_TREND,
} from '@/content/preview-data';
import { cn } from '@/lib/utils';
import { BarRow, ComplexityHistogram, SeverityDistribution, TrendAreaChart } from './charts';
import { PreviewFrame, PreviewPanel } from './preview-frame';
import { getI18n } from '@/lib/i18n/server';

const P = PREVIEW_PROJECT;

/** Small colored delta pill, e.g. "▲ 6". `good` decides the tone, not the direction. */
function DeltaPill({ children, good }: { children: ReactNode; good: boolean }) {
  return (
    <span
      className={cn(
        'numeric inline-flex h-4.5 items-center rounded-full px-1.5 text-micro font-medium',
        good ? 'bg-success-subtle text-success-text' : 'bg-danger-subtle text-danger-text',
      )}
    >
      {children}
    </span>
  );
}

function Kpi({ label, value, delta, note }: { label: string; value: ReactNode; delta: ReactNode; note: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border bg-surface-elevated/60 p-3.5">
      <p className="text-caption text-fg-muted">{label}</p>
      <div className="flex items-baseline gap-2">
        <span className="numeric text-heading text-fg">{value}</span>
        {delta}
      </div>
      <p className="text-micro text-fg-subtle">{note}</p>
    </div>
  );
}

async function Kpis({ compact = false }: { compact?: boolean }) {
  const { t, f } = await getI18n();
  return (
    <div className={cn('grid gap-3', compact ? 'grid-cols-2' : 'grid-cols-2 xl:grid-cols-4')}>
      <Kpi label={t('Health score')} value={P.score} delta={<DeltaPill good>{f.formatDelta(P.scoreDelta)}</DeltaPill>} note={t('vs. previous analysis')} />
      <Kpi label={t('Open issues')} value={f.formatInteger(P.openIssues)} delta={<DeltaPill good>{f.formatDelta(P.issuesDelta)}</DeltaPill>} note={t('38 resolved this week')} />
      <Kpi label={t('Avg. complexity')} value={P.avgComplexity.toFixed(1)} delta={<DeltaPill good>{f.formatDelta(P.complexityDelta, 1)}</DeltaPill>} note={t('cyclomatic, per function')} />
      <Kpi
        label={t('Maintainability')}
        value={<RatingBadge rating={P.maintainability} size="sm" />}
        delta={<span className="text-micro text-fg-subtle">{t('{effort} debt', { effort: f.formatEffort(P.effortMinutes) })}</span>}
        note={t('{percent}% duplicated lines', { percent: P.duplicatedPercent.toLocaleString(f.tag) })}
      />
    </div>
  );
}

const SIDEBAR = [
  {
    group: 'Project',
    items: [
      { icon: LayoutDashboard, label: 'Overview', active: true },
      { icon: ListChecks, label: 'Issues' },
      { icon: FileCode2, label: 'Files' },
      { icon: History, label: 'History' },
      { icon: ChartNoAxesColumn, label: 'Reports' },
    ],
  },
  {
    group: 'Organization',
    items: [
      { icon: FolderGit2, label: 'Repositories' },
      { icon: Users, label: 'Members' },
      { icon: Settings, label: 'Settings' },
    ],
  },
];

async function Sidebar() {
  const { t } = await getI18n();
  return (
    <aside className="hidden w-48 shrink-0 flex-col gap-5 border-r border-border-subtle bg-surface-sunken/60 p-3 lg:flex">
      <div className="flex items-center gap-2 px-1.5 pt-1">
        <span className="flex size-6 items-center justify-center rounded-sm bg-accent-subtle text-micro font-semibold text-accent-text">EO</span>
        <div className="min-w-0">
          <p className="truncate text-caption font-medium text-fg">{P.org}</p>
          <p className="truncate text-micro text-fg-subtle">{t('Team plan')}</p>
        </div>
      </div>
      {SIDEBAR.map((section) => (
        <div key={section.group} className="flex flex-col gap-0.5">
          <p className="px-2 pb-1 text-micro text-fg-subtle uppercase">{t(section.group)}</p>
          {section.items.map(({ icon: Icon, label, active }) => (
            <span
              key={label}
              className={cn(
                'flex h-7 items-center gap-2 rounded-md px-2 text-caption',
                active ? 'bg-accent-subtle text-accent-text' : 'text-fg-muted',
              )}
            >
              <Icon className="size-3.5" />
              {t(label)}
            </span>
          ))}
        </div>
      ))}
    </aside>
  );
}

async function TopBar() {
  const { t } = await getI18n();
  return (
    <div className="flex items-center gap-3 border-b border-border-subtle px-4 py-2.5">
      <p className="truncate text-caption text-fg-subtle">
        {P.org} <span className="px-1">/</span> <span className="text-fg">{P.name}</span>
      </p>
      <span className="hidden rounded-xs border border-border px-1.5 font-mono text-micro text-fg-muted sm:inline">
        {P.branch} · {P.commit}
      </span>
      <span className="ml-auto hidden h-6 w-44 items-center gap-1.5 rounded-md border border-border bg-surface px-2 text-micro text-fg-subtle md:flex">
        <Search className="size-3" /> {t('Search issues…')}
      </span>
    </div>
  );
}

async function Tabs() {
  const { t } = await getI18n();
  return (
    <div className="flex gap-4 border-b border-border-subtle px-4 text-caption">
      {['Overview', 'Issues', 'Complexity', 'Dependencies'].map((tab, i) => (
        <span key={tab} className={cn('-mb-px border-b py-2', i === 0 ? 'border-accent text-fg' : 'border-transparent text-fg-muted')}>
          {t(tab)}
        </span>
      ))}
    </div>
  );
}

async function TrendPanel({ className }: { className?: string }) {
  const { t } = await getI18n();
  return (
    <PreviewPanel
      title={t('Health score trend')}
      className={className}
      action={
        <span className="flex rounded-md border border-border p-0.5 text-micro">
          {['30d', '90d', '1y'].map((r) => (
            <span key={r} className={cn('rounded-sm px-1.5 py-0.5', r === '1y' ? 'bg-surface-active text-fg' : 'text-fg-subtle')}>
              {r}
            </span>
          ))}
        </span>
      }
    >
      <p className="mb-2 text-micro text-fg-subtle">{t('Last 12 analyses · higher is better')}</p>
      <TrendAreaChart data={PREVIEW_TREND.map((d) => ({ ...d, label: t(d.label) }))} />
    </PreviewPanel>
  );
}

async function IssueTable({ rows = PREVIEW_ISSUES.length, showStatus = true }: { rows?: number; showStatus?: boolean }) {
  const { t, f } = await getI18n();
  return (
    <PreviewPanel title={t('Top issues')} action={<span className="text-micro text-fg-subtle">{t('by severity')}</span>}>
      <ul className="-my-1 divide-y divide-border-subtle">
        {PREVIEW_ISSUES.slice(0, rows).map((issue) => (
          <li key={issue.title} className="flex items-center gap-3 py-2">
            <SeverityBadge severity={issue.severity} display="icon" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-caption text-fg">{t(issue.title)}</p>
              <p className="truncate font-mono text-micro text-fg-subtle">
                {issue.path}:{issue.line}
              </p>
            </div>
            {showStatus ? (
              <span className="hidden sm:block">
                <IssueStatusBadge status={issue.status} />
              </span>
            ) : null}
            <span className="numeric w-12 shrink-0 text-right text-micro text-fg-muted">{f.formatEffort(issue.effortMinutes)}</span>
          </li>
        ))}
      </ul>
    </PreviewPanel>
  );
}

async function CategoryPanel() {
  const { t, f } = await getI18n();
  const max = Math.max(...PREVIEW_CATEGORIES.map((c) => c.effortMinutes));
  return (
    <PreviewPanel title={t('Debt by category')}>
      {PREVIEW_CATEGORIES.map((c) => (
        <BarRow key={c.category} label={t(CATEGORY_LABEL[c.category])} value={c.effortMinutes} max={max} display={f.formatEffort(c.effortMinutes)} />
      ))}
    </PreviewPanel>
  );
}

async function RunsPanel() {
  const { t } = await getI18n();
  return (
    <PreviewPanel title={t('Recent activity')}>
      <ul className="-my-1 divide-y divide-border-subtle">
        {PREVIEW_RUNS.map((run) => (
          <li key={run.number} className="flex items-center gap-2 py-2 text-caption">
            <span className="numeric w-9 text-fg-subtle">#{run.number}</span>
            <RunStatusBadge status={run.status} className="text-caption" />
            <span className="ml-auto truncate text-micro text-fg-subtle">{run.delta ? t(run.delta) : run.branch}</span>
            <span className="w-14 shrink-0 text-right text-micro text-fg-subtle">{t(run.when)}</span>
          </li>
        ))}
      </ul>
    </PreviewPanel>
  );
}

/** Hero preview: score, KPIs, severity breakdown and recent activity. */
export async function HeroPreview({ className }: { className?: string | undefined }) {
  const { t } = await getI18n();
  return (
    <PreviewFrame
      title={`Code Debt Radar — ${P.name}`}
      label={t('Preview of a project overview: health score 74 (rating B), 412 open issues, severity breakdown and recent analyses.')}
      className={className}
    >
      <div className="flex">
        <Sidebar />
        <div className="min-w-0 flex-1">
          <TopBar />
          <Tabs />
          <div className="grid gap-3 p-4 md:grid-cols-[auto_1fr]">
            <PreviewPanel className="items-center md:w-52">
              <div className="flex flex-col items-center gap-2 py-1">
                <DebtScore score={P.score} rating={P.rating} size="md" />
                <p className="text-micro text-fg-subtle">{t('Rating {rating} · debt ratio 7.4%', { rating: P.rating })}</p>
              </div>
            </PreviewPanel>
            <Kpis compact />
            <PreviewPanel title={t('Severity breakdown')}>
              <SeverityDistribution data={PREVIEW_SEVERITY} />
            </PreviewPanel>
            <RunsPanel />
          </div>
        </div>
      </div>
    </PreviewFrame>
  );
}

/** Large product preview: overview, trend, complexity, severity and file-level issues. */
export async function DashboardPreview({ className }: { className?: string | undefined }) {
  const { t } = await getI18n();
  return (
    <PreviewFrame
      title={`Code Debt Radar — ${P.name} · ${t('Overview')}`}
      label={t('Preview of a full project dashboard with KPIs, a health score trend over 12 analyses, complexity distribution, severity breakdown, debt by category and a file-level issue list.')}
      className={className}
    >
      <div className="flex">
        <Sidebar />
        <div className="min-w-0 flex-1">
          <TopBar />
          <Tabs />
          <div className="flex flex-col gap-3 p-4">
            <Kpis />
            <div className="grid gap-3 xl:grid-cols-[2fr_1fr]">
              <TrendPanel />
              <PreviewPanel title={t('Severity distribution')}>
                <SeverityDistribution data={PREVIEW_SEVERITY} />
              </PreviewPanel>
            </div>
            <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
              <PreviewPanel title={t('Complexity distribution')}>
                <ComplexityHistogram data={PREVIEW_COMPLEXITY} />
              </PreviewPanel>
              <CategoryPanel />
              <div className="lg:col-span-2 xl:col-span-1">
                <IssueTable rows={4} showStatus={false} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </PreviewFrame>
  );
}

export { IssueTable as PreviewIssueTable, TrendPanel as PreviewTrendPanel, CategoryPanel as PreviewCategoryPanel };
