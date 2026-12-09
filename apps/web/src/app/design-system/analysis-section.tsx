import { SEVERITIES, ISSUE_STATUSES, type RunStatus } from '@cdr/shared/domain';

import { AnalysisProgress } from '@/components/analysis/analysis-progress';
import { CodeSnippet } from '@/components/analysis/code-snippet';
import { ComplexityBadge } from '@/components/analysis/complexity-badge';
import { DebtBreakdown } from '@/components/analysis/debt-breakdown';
import { DebtScore, RatingBadge } from '@/components/analysis/debt-score';
import { FilePath } from '@/components/analysis/file-path';
import { LanguageDistribution } from '@/components/analysis/language-distribution';
import { LineReference } from '@/components/analysis/line-reference';
import { MetricCard } from '@/components/analysis/metric-card';
import { SeverityBadge } from '@/components/analysis/severity';
import { IssueStatusBadge, RepositoryStatus, RunStatusBadge } from '@/components/analysis/status';
import { Sparkline, TrendIndicator } from '@/components/analysis/trend';
import { formatEffort } from '@/lib/format';
import { Row, Section, Specimen } from './section';

const SNIPPET = `export async function ingestRun(tenant: TenantContext, result: ScanResult) {
  for (const issue of result.issues) {
    if (issue.confidence === 'LOW' && !tenant.settings.includeLowConfidence) {
      if (issue.severity !== 'CRITICAL') {
        continue;
      }
    }
    await upsertIssue(tenant, issue);
  }
}`;

const RUN_EXAMPLES: { status: RunStatus; stoppedAt?: 'FETCHING' | 'PARSING'; files?: { done: number; total: number }; detail?: string }[] = [
  { status: 'QUEUED', detail: 'Waiting for a worker' },
  { status: 'PARSING', files: { done: 1204, total: 3880 } },
  { status: 'COMPLETED', detail: 'Finished in 1m 42s' },
  { status: 'FAILED', stoppedAt: 'FETCHING', detail: 'Repository access was revoked' },
];

export function AnalysisSection() {
  return (
    <>
      <Section
        id="score"
        title="Debt score and rating"
        description="Health score (0–100) as a ring gauge colored by the A–E rating. The rating letter is always visible, so color is never the only signal."
      >
        <Specimen title="Debt score">
          <Row className="gap-8">
            <DebtScore score={86} rating="A" size="lg" />
            <DebtScore score={64} rating="C" size="md" />
            <DebtScore score={23} rating="E" size="sm" />
          </Row>
        </Specimen>
        <Specimen title="Rating badges">
          <Row>
            {(['A', 'B', 'C', 'D', 'E'] as const).map((r) => (
              <RatingBadge key={r} rating={r} size="md" />
            ))}
            <span className="mx-2 h-5 w-px bg-border" aria-hidden />
            <RatingBadge rating="B" size="xs" />
            <RatingBadge rating="B" size="sm" />
            <RatingBadge rating="B" size="md" />
            <RatingBadge rating="B" size="lg" />
          </Row>
        </Specimen>
      </Section>

      <Section
        id="indicators"
        title="Severity, complexity and status"
        description="Severity is encoded by bar count and label as well as color. Status indicators always pair an icon with text."
      >
        <div className="grid gap-6 md:grid-cols-2">
          <Specimen title="Severity">
            <div className="flex flex-col gap-2.5">
              {[...SEVERITIES].reverse().map((s) => (
                <SeverityBadge key={s} severity={s} />
              ))}
              <Row className="gap-2 pt-1">
                <span className="text-caption text-fg-subtle">Icon only:</span>
                {[...SEVERITIES].reverse().map((s) => (
                  <SeverityBadge key={s} severity={s} display="icon" />
                ))}
              </Row>
            </div>
          </Specimen>
          <Specimen title="Issue status">
            <div className="flex flex-col gap-2.5">
              {ISSUE_STATUSES.map((s) => (
                <IssueStatusBadge key={s} status={s} />
              ))}
            </div>
          </Specimen>
          <Specimen title="Complexity">
            <Row>
              <ComplexityBadge value={8} threshold={10} />
              <ComplexityBadge value={17} threshold={10} />
              <ComplexityBadge value={34} threshold={10} />
              <ComplexityBadge value={58} threshold={15} kind="cognitive" />
            </Row>
          </Specimen>
          <Specimen title="Run and repository status">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <RunStatusBadge status="QUEUED" />
              <RunStatusBadge status="PARSING" />
              <RunStatusBadge status="COMPLETED" />
              <RunStatusBadge status="FAILED" />
              <RunStatusBadge status="CANCELLED" />
              <RunStatusBadge status="TIMED_OUT" />
            </div>
            <div className="mt-5 grid grid-cols-1 gap-3 border-t border-border-subtle pt-5 sm:grid-cols-2">
              <RepositoryStatus state="connected" showDescription />
              <RepositoryStatus state="syncing" showDescription />
              <RepositoryStatus state="not_analyzed" showDescription />
              <RepositoryStatus state="analysis_failed" showDescription />
              <RepositoryStatus state="access_revoked" showDescription />
            </div>
          </Specimen>
        </div>
      </Section>

      <Section id="code" title="Paths and code" description="Monospace for anything a developer might copy. Directories truncate before file names.">
        <Specimen title="File paths and line references">
          <div className="flex flex-col gap-3">
            <FilePath path="src/server/analysis/ingest.ts" startLine={142} copyable />
            <FilePath path="packages/analyzer-javascript/src/resolver/tsconfig-paths.ts" startLine={18} endLine={64} />
            <div className="w-64 rounded-md border border-dashed border-border p-2">
              <FilePath path="apps/web/src/modules/organizations/components/members-table.tsx" startLine={9} />
            </div>
            <Row>
              <LineReference start={42} />
              <LineReference start={42} end={58} />
            </Row>
          </div>
        </Specimen>
        <Specimen title="Code snippet" surface={false}>
          <CodeSnippet code={SNIPPET} startLine={88} highlight={{ from: 90, to: 94 }} path="src/server/analysis/ingest.ts" />
        </Specimen>
      </Section>

      <Section id="progress" title="Analysis progress" description="Mirrors the run state machine: queued → fetch → analyze → process. Live updates are announced politely.">
        <div className="grid gap-4 md:grid-cols-2">
          {RUN_EXAMPLES.map((run) => (
            <div key={run.status} className="rounded-lg border border-border bg-surface p-4">
              <AnalysisProgress status={run.status} stoppedAt={run.stoppedAt} files={run.files} detail={run.detail} />
            </div>
          ))}
        </div>
      </Section>

      <Section
        id="metrics"
        title="Metrics, trends and breakdowns"
        description="Trend color follows polarity: for debt, down is good. Charts always print exact values in text."
      >
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Remediation effort"
            value={formatEffort(2045)}
            trend={<TrendIndicator delta={-135} polarity="lower-is-better" formatted={`−${formatEffort(135)}`} />}
            chart={<Sparkline values={[2600, 2510, 2480, 2300, 2350, 2180, 2045]} label="Remediation effort over the last 7 runs, falling" />}
            footnote="vs. previous run"
          />
          <MetricCard
            label="Open issues"
            value="1,284"
            trend={<TrendIndicator delta={37} polarity="lower-is-better" />}
            chart={<Sparkline values={[1190, 1205, 1230, 1228, 1247, 1284]} label="Open issues over the last 6 runs, rising" />}
            footnote="12 critical"
          />
          <MetricCard label="Health score" value="72" unit="of 100" trend={<TrendIndicator delta={0} polarity="higher-is-better" />} footnote="Rating B" />
          <MetricCard label="Duplicated lines" value="—" loading />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Specimen title="Language distribution">
            <LanguageDistribution
              data={[
                { language: 'typescript', linesOfCode: 61240 },
                { language: 'javascript', linesOfCode: 8120 },
                { language: 'python', linesOfCode: 5430 },
                { language: 'go', linesOfCode: 2210 },
                { language: 'vue', linesOfCode: 1180 },
                { language: 'other', linesOfCode: 640 },
              ]}
            />
          </Specimen>
          <Specimen title="Technical debt breakdown">
            <DebtBreakdown
              data={[
                { category: 'COMPLEXITY', effortMinutes: 840, issues: 96, href: '#metrics' },
                { category: 'DUPLICATION', effortMinutes: 510, issues: 41, href: '#metrics' },
                { category: 'LONG_FUNCTION', effortMinutes: 260, issues: 58, href: '#metrics' },
                { category: 'DEPENDENCY_RISK', effortMinutes: 240, issues: 7, href: '#metrics' },
                { category: 'DEAD_CODE', effortMinutes: 120, issues: 22, href: '#metrics' },
                { category: 'NAMING', effortMinutes: 44, issues: 22, href: '#metrics' },
              ]}
            />
          </Specimen>
        </div>
      </Section>
    </>
  );
}
