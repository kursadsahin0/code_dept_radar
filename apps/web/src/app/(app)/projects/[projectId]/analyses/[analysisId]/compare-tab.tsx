import { GitCompareArrows } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { FilePath } from '@/components/analysis/file-path';
import { CATEGORY_LABEL, ISSUE_STATUS_LABEL } from '@/components/analysis/meta';
import { SeverityBadge } from '@/components/analysis/severity';
import { FormAlert } from '@/components/auth/form-parts';
import { BaseSelect } from '@/components/results/base-select';
import { LinkPager } from '@/components/results/link-pager';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/state';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { localizeIssueText } from '@/lib/i18n/issue-text';
import { getI18n } from '@/lib/i18n/server';
import { cn } from '@/lib/utils';
import { COMPARE_BUCKETS, compareAnalyses, type CompareBucket, type RuleDifference } from '@/modules/analysis/compare';
import { AppError } from '@/server/errors';
import type { TenantContext } from '@/server/authz/context';
import { hrefWith, oneOf, pageOf, text, type Query } from './query';

const BUCKET_LABEL: Record<CompareBucket, string> = { new: 'New', gone: 'No longer detected', persistent: 'Persistent', increased: 'Severity increased', decreased: 'Severity decreased' };
const BUCKET_HINT: Record<CompareBucket, string> = {
  new: 'Detected in this analysis but not in the earlier one.',
  gone: 'Detected in the earlier analysis but not in this one. The code changed, moved or was deleted.',
  persistent: 'Detected in both analyses with the same severity.',
  increased: 'Detected in both; rated more severe in this analysis.',
  decreased: 'Detected in both; rated less severe in this analysis.',
};
const DIFFERENCE_LABEL: Record<RuleDifference, string> = {
  VERSION: 'The rule changed between the two analyses',
  CONFIGURATION: 'Thresholds or severity were configured differently',
  NOT_RUN: 'Did not run to completion in both analyses',
};

type Metric = { label: string; base: number | null; head: number | null; lowerIsBetter: boolean; format: (value: number) => string; comparable?: boolean };

/** Comparison of this analysis with an earlier one of the same project. */
export async function CompareTab({ tenant, analysisId, base, query }: { tenant: TenantContext; analysisId: string; base: string; query: Query }) {
  const { t, f, locale } = await getI18n();
  const requested = text(query, 'base', 64);
  const bucket = oneOf(COMPARE_BUCKETS, text(query, 'bucket')) || 'new';
  const attempt = await compareAnalyses(tenant, analysisId, { ...(requested ? { base: requested } : {}), bucket, page: pageOf(query) }).then(
    (value) => ({ value, failure: null }),
    (error: unknown) => {
      if (!(error instanceof AppError) || (error.code !== 'NOT_FOUND' && error.code !== 'CONFLICT')) throw error;
      return { value: null, failure: error.code === 'NOT_FOUND' ? 'The analysis to compare with was not found in this project.' : error.message };
    },
  );
  const failure = attempt.failure;
  // A base that cannot be used falls back to the default comparison, with the reason shown.
  const result = attempt.value ?? (await compareAnalyses(tenant, analysisId, { bucket }));

  const alert = failure ? <FormAlert tone="warning" title={t('That comparison is not available')}>{t(failure)}</FormAlert> : null;
  if (!result.ready) {
    return <>{alert}<EmptyState icon={<GitCompareArrows />} title={t('Nothing to compare yet')} description={t('Only completed analyses with debt results can be compared.')} /></>;
  }
  if (!result.base || !result.comparison) {
    return (
      <>
        {alert}
        <EmptyState icon={<GitCompareArrows />} title={t('No earlier analysis to compare with')} description={t('Run another analysis of this project. Two completed analyses with debt results are needed for a comparison.')} />
      </>
    );
  }

  const { head, base: previous, comparison, candidates } = result;
  const describe = (side: { number: number; finishedAt: Date | null; commitSha: string | null }) => `#${side.number}${side.finishedAt ? ` · ${f.formatDate(side.finishedAt)}` : ''}${side.commitSha ? ` · ${side.commitSha.slice(0, 7)}` : ''}`;
  const metrics: Metric[] = [
    { label: 'Technical Debt Score', base: previous.score, head: head.score, lowerIsBetter: false, format: String, comparable: comparison.scoreComparable },
    { label: 'Total issues', base: previous.totalIssues, head: head.totalIssues, lowerIsBetter: true, format: f.formatInteger },
    { label: 'Critical', base: previous.critical, head: head.critical, lowerIsBetter: true, format: f.formatInteger },
    { label: 'High', base: previous.high, head: head.high, lowerIsBetter: true, format: f.formatInteger },
    { label: 'Medium', base: previous.medium, head: head.medium, lowerIsBetter: true, format: f.formatInteger },
    { label: 'Low', base: previous.low, head: head.low, lowerIsBetter: true, format: f.formatInteger },
    { label: 'Files analyzed', base: previous.analyzedFiles, head: head.analyzedFiles, lowerIsBetter: false, format: f.formatInteger, comparable: true },
    { label: 'Estimated remediation effort', base: previous.estimatedEffortMinutes, head: head.estimatedEffortMinutes, lowerIsBetter: true, format: f.formatEffort },
  ];
  const delta = (metric: Metric): ReactNode => {
    if (metric.base === null || metric.head === null || metric.comparable === false) return <span className="text-fg-subtle">—</span>;
    const change = metric.head - metric.base;
    if (change === 0) return <span className="text-fg-muted">{t('No change')}</span>;
    const neutral = metric.label === 'Files analyzed';
    const better = metric.lowerIsBetter ? change < 0 : change > 0;
    const shown = metric.label === 'Estimated remediation effort' ? `${change > 0 ? '+' : '−'}${f.formatEffort(Math.abs(change))}` : f.formatDelta(change);
    return <span className={cn('numeric', neutral ? 'text-fg-muted' : better ? 'text-success-text' : 'text-danger-text')}>{shown}</span>;
  };
  const params = { tab: 'compare', base: previous.id };

  return (
    <div className="flex flex-col gap-3">
      {alert}
      <Card>
        <CardHeader>
          <CardTitle>{t('Compare analyses')}</CardTitle>
          <CardDescription>{t('Analysis {head} compared with an earlier analysis of this project. Issues are matched by rule, file and symbol, so an issue that moved a few lines is still the same issue.', { head: `#${head.number}` })}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 pb-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <span className="text-label text-fg-muted">{t('Compare with')}</span>
            <BaseSelect value={previous.id} label={t('Analysis to compare with')} options={candidates.map((candidate) => ({ id: candidate.id, label: describe(candidate) }))} />
          </div>
          {comparison.scoreNote ? (
            <FormAlert tone="warning" title={t('The scores are not compared')}>
              {comparison.scoreNote === 'METHODOLOGY' ? t('The two analyses were scored with different versions of the score methodology.') : t('At least one of the two analyses did not have enough data for a score.')}
            </FormAlert>
          ) : null}
          <Table label={t('Metrics of the two analyses')} density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>{t('Metric')}</TableHead>
                <TableHead align="right">{describe(previous)}</TableHead>
                <TableHead align="right">{describe(head)}</TableHead>
                <TableHead align="right">{t('Change')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {metrics.map((metric) => (
                <TableRow key={metric.label}>
                  <TableCell className="text-fg-muted">{t(metric.label)}</TableCell>
                  <TableCell align="right">{metric.base === null ? '—' : metric.format(metric.base)}</TableCell>
                  <TableCell align="right">{metric.head === null ? '—' : metric.format(metric.head)}</TableCell>
                  <TableCell align="right">{delta(metric)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="text-caption text-fg-subtle">{t('Issue counts and effort are the unresolved issues recorded when each analysis completed.')}</p>
        </CardContent>
      </Card>

      {comparison.rules.excluded.length > 0 ? (
        <FormAlert tone="warning" title={t('{count} rules are left out of the issue comparison', { count: comparison.rules.excluded.length })}>
          <span className="flex flex-col gap-1">
            <span>{t('They did not run the same way in both analyses, so a difference would say more about the rule than about the code. The metrics above still include them.')}</span>
            <ul className="flex flex-col gap-0.5">
              {comparison.rules.excluded.map((rule) => (
                <li key={rule.ruleId}>
                  <span className="font-mono text-caption">{rule.ruleId}</span> — {t(DIFFERENCE_LABEL[rule.reason])}
                  {rule.reason === 'VERSION' ? ` (v${rule.baseVersion} → v${rule.headVersion})` : ''}
                </li>
              ))}
            </ul>
          </span>
        </FormAlert>
      ) : null}
      {comparison.rules.unverified.length > 0 ? (
        <FormAlert tone="warning" title={t('Thresholds of the earlier analysis are unknown')}>
          {t('{count} rules are compared although one of the analyses did not record the thresholds it used. If thresholds were changed in between, some differences come from the configuration, not from the code.', { count: comparison.rules.unverified.length })}
        </FormAlert>
      ) : null}

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>{t('Issue changes')}</CardTitle>
          <CardDescription>{t(BUCKET_HINT[comparison.bucket])}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 pb-4">
          <nav aria-label={t('Kinds of change')} className="flex flex-wrap gap-1">
            {COMPARE_BUCKETS.map((key) => (
              <Button key={key} asChild size="sm" variant={key === comparison.bucket ? 'secondary' : 'ghost'}>
                <Link href={hrefWith(base, { ...params, bucket: key === 'new' ? '' : key })} scroll={false} aria-current={key === comparison.bucket ? 'page' : undefined}>
                  {t(BUCKET_LABEL[key])} <span className="numeric text-fg-subtle">{f.formatInteger(comparison.totals[key])}</span>
                </Link>
              </Button>
            ))}
          </nav>
          {comparison.items.length === 0 ? (
            <EmptyState icon={<GitCompareArrows />} title={t('No issues of this kind')} description={t('Nothing changed this way between the two analyses.')} />
          ) : (
            <>
              <Table label={t('Issue changes')} density="compact">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('Severity')}</TableHead>
                    <TableHead>{t('Issue')}</TableHead>
                    <TableHead>{t('Category')}</TableHead>
                    <TableHead>{t('File')}</TableHead>
                    <TableHead>{t('Status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {comparison.items.map((issue) => (
                    <TableRow key={issue.id}>
                      <TableCell className="whitespace-nowrap">
                        <span className="flex items-center gap-1.5">
                          {issue.baseSeverity && issue.baseSeverity !== issue.severity && issue.inHead ? (
                            <>
                              <SeverityBadge severity={issue.baseSeverity} display="icon" /> <span className="text-fg-subtle" aria-hidden>→</span>
                            </>
                          ) : null}
                          <SeverityBadge severity={issue.severity} />
                        </span>
                      </TableCell>
                      <TableCell className="max-w-96 min-w-56">
                        <Link href={hrefWith(`${base.slice(0, base.lastIndexOf('/'))}/${issue.inHead ? head.id : previous.id}`, { tab: 'issues', issue: issue.id })} className="focus-ring block rounded-xs">
                          <span className="block truncate text-fg hover:underline">{localizeIssueText(locale, issue.title)}</span>
                          <span className="block truncate font-mono text-caption text-fg-subtle">{issue.ruleId}</span>
                        </Link>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-fg-muted">{t(CATEGORY_LABEL[issue.category])}</TableCell>
                      <TableCell><FilePath path={issue.filePath} startLine={issue.startLine} className="max-w-64 text-caption" /></TableCell>
                      <TableCell className="whitespace-nowrap">
                        {comparison.bucket === 'gone' ? (
                          issue.status === 'RESOLVED' ? (
                            <Badge tone="success" size="sm">{t('Marked resolved, and no longer detected')}</Badge>
                          ) : (
                            <span className="text-fg-muted">{t('Was {status}', { status: t(ISSUE_STATUS_LABEL[issue.status]) })}</span>
                          )
                        ) : issue.baseStatus === 'RESOLVED' && issue.inHead ? (
                          <Badge tone="warning" size="sm">{t('Was marked resolved, still detected')}</Badge>
                        ) : (
                          <span className="text-fg-muted">{t(ISSUE_STATUS_LABEL[issue.status])}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <LinkPager page={comparison.page} pageCount={comparison.pageCount} pageSize={comparison.pageSize} total={comparison.total} shown={comparison.items.length} label={t('Issue change pages')} hrefOf={(page) => hrefWith(base, { ...params, bucket: comparison.bucket === 'new' ? '' : comparison.bucket, page: page > 1 ? page : '' })} />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
