import { ArrowUpRight, Clock, FileCode2, GitBranch, GitCommitHorizontal, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { LanguageDistribution } from '@/components/analysis/language-distribution';
import { CATEGORY_LABEL, LANGUAGE_META, SEVERITY_META, type LanguageKey } from '@/components/analysis/meta';
import { SeverityIcon } from '@/components/analysis/severity';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getI18n } from '@/lib/i18n/server';
import { cn } from '@/lib/utils';
import type { LatestAnalyzedProject } from '@/modules/dashboard/queries';

const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'] as const;
const none = <span className="text-fg-subtle">—</span>;

function Figure({ label, value, hint, className }: { label: string; value: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1 rounded-md border border-border bg-surface-sunken px-3 py-2.5', className)}>
      <span className="text-caption text-fg-muted">{label}</span>
      <span className="numeric text-heading text-fg">{value}</span>
      {hint ? <span className="truncate text-caption text-fg-subtle">{hint}</span> : null}
    </div>
  );
}

/** The project analyzed last: where it stands after that analysis, in one card. */
export async function LatestProjectCard({ latest }: { latest: LatestAnalyzedProject }) {
  const { t, f } = await getI18n();
  const { project, analysis } = latest;
  const analysisHref = `/projects/${project.id}/analyses/${analysis.id}`;
  const languages = latest.languages.map((entry) => ({ language: (entry.language in LANGUAGE_META ? entry.language : 'other') as LanguageKey, linesOfCode: entry.linesOfCode }));

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{t('Last analyzed project')}</CardTitle>
        <CardDescription>
          {t('Analysis #{number}, completed {when}', { number: analysis.number, when: f.formatRelative(analysis.finishedAt) })}
        </CardDescription>
        <CardAction className="flex gap-2">
          <Button asChild size="xs">
            <Link href={`/projects/${project.id}`}>{t('View project')}</Link>
          </Button>
          <Button asChild size="xs" variant="primary">
            <Link href={analysisHref}>
              {t('Open analysis')} <ArrowUpRight />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Link href={`/projects/${project.id}`} className="focus-ring w-fit max-w-full truncate rounded-xs text-subheading text-fg hover:underline">
            {project.name}
          </Link>
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-fg-muted [&_svg]:size-3.5 [&_svg]:shrink-0">
            {latest.repository ? (
              <li className="flex min-w-0 items-center gap-1.5">
                <FileCode2 aria-hidden /> <span className="truncate">{latest.repository}</span>
              </li>
            ) : null}
            {analysis.branch ? (
              <li className="flex min-w-0 items-center gap-1.5">
                <GitBranch aria-hidden /> <span className="truncate font-mono">{analysis.branch}</span>
              </li>
            ) : null}
            {analysis.commitSha ? (
              <li className="flex items-center gap-1.5">
                <GitCommitHorizontal aria-hidden /> <span className="font-mono">{analysis.commitSha.slice(0, 7)}</span>
              </li>
            ) : null}
            <li className="flex items-center gap-1.5">
              <Clock aria-hidden />
              <time dateTime={analysis.finishedAt.toISOString()} title={f.formatDateTime(analysis.finishedAt)}>
                {f.formatDateTime(analysis.finishedAt)}
              </time>
              {analysis.durationMs !== null ? <span className="text-fg-subtle">· {f.formatDuration(analysis.durationMs)}</span> : null}
            </li>
          </ul>
        </div>

        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
          <Figure
            label={t('Debt score')}
            value={latest.score !== null ? <>{latest.score}<span className="text-label text-fg-subtle"> / 100</span></> : none}
            hint={latest.score === null ? (latest.debtEvaluated ? t('Not enough analyzed code') : t('Debt not evaluated')) : undefined}
          />
          <Figure label={t('Open issues')} value={latest.debtEvaluated ? f.formatInteger(latest.totalIssues) : none} />
          <Figure
            label={t('Security issues')}
            value={
              latest.debtEvaluated ? (
                <span className={cn('inline-flex items-center gap-1.5', latest.securityIssues > 0 && 'text-danger-text')}>
                  {latest.securityIssues > 0 ? <ShieldAlert className="size-4" aria-hidden /> : null}
                  {f.formatInteger(latest.securityIssues)}
                </span>
              ) : (
                none
              )
            }
          />
          <Figure label={t('Estimated effort')} value={latest.debtEvaluated ? f.formatEffort(latest.effortMinutes) : none} />
          <Figure label={t('Lines of code')} value={analysis.linesOfCode !== null ? f.formatInteger(analysis.linesOfCode) : none} />
          <Figure
            label={t('Files analyzed')}
            value={analysis.filesAnalyzed !== null ? f.formatInteger(analysis.filesAnalyzed) : none}
            hint={analysis.totalFiles !== null ? t('of {total} files', { total: f.formatInteger(analysis.totalFiles) }) : undefined}
          />
        </div>

        {latest.debtEvaluated ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <section aria-label={t('Open issues by severity')} className="flex flex-col gap-2">
              <h3 className="text-label text-fg">{t('By severity')}</h3>
              <ul className="flex flex-col gap-1.5">
                {SEVERITIES.map((severity) => (
                  <li key={severity} className="flex items-center justify-between gap-3 text-body">
                    <span className="flex items-center gap-1.5 text-fg-muted">
                      <SeverityIcon severity={severity} /> {t(SEVERITY_META[severity].label)}
                    </span>
                    <span className="numeric text-fg">{f.formatInteger(latest.counts[severity.toLowerCase() as keyof typeof latest.counts])}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section aria-label={t('Open issues by category')} className="flex flex-col gap-2">
              <h3 className="text-label text-fg">{t('By category')}</h3>
              {latest.categories.length > 0 ? (
                <ul className="flex flex-col gap-1.5">
                  {latest.categories.slice(0, 5).map((row) => (
                    <li key={row.category}>
                      <Link
                        href={`${analysisHref}?tab=issues&category=${row.category}`}
                        className="focus-ring flex items-center justify-between gap-3 rounded-xs text-body text-fg-muted hover:text-fg"
                      >
                        <span className="truncate">{t(CATEGORY_LABEL[row.category])}</span>
                        <span className="numeric text-fg">{f.formatInteger(row.count)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-body text-fg-muted">{t('No unresolved issues')}</p>
              )}
            </section>
            <section aria-label={t('Languages')} className="flex flex-col gap-2">
              <h3 className="text-label text-fg">{t('Languages')}</h3>
              {languages.length > 0 ? <LanguageDistribution data={languages} /> : <p className="text-body text-fg-muted">{t('No analyzable source files.')}</p>}
            </section>
          </div>
        ) : (
          <p className="text-body text-fg-muted">{t('This analysis collected code metrics only; debt and security findings were not evaluated.')}</p>
        )}
      </CardContent>
    </Card>
  );
}
