import { isLanguageId, LANGUAGES, SKIP_REASON_LABEL, SKIP_REASONS, type SkipReason } from '@cdr/analysis-engine/vocabulary';
import type { ReactNode } from 'react';

import { LANGUAGE_META, type LanguageKey } from '@/components/analysis/meta';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getI18n } from '@/lib/i18n/server';
import { cn } from '@/lib/utils';
import type { AnalysisDetail } from '@/modules/analysis/service';

type LanguageRow = { language: string; files: number; totalLines: number; codeLines: number | null; percentage: number; parsed: boolean };

const none = <span className="text-fg-subtle">—</span>;
const languageLabel = (id: string | null) => (id && isLanguageId(id) ? LANGUAGES[id].label : id);
const languageColor = (id: string) => LANGUAGE_META[id as LanguageKey]?.chart ?? LANGUAGE_META.other.chart;

function Metric({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-caption text-fg-muted">{label}</dt>
      <dd className="numeric text-subheading text-fg">{value}</dd>
    </div>
  );
}

/** Repository-level code metrics of a completed analysis: sizes, languages and skip reasons. */
export async function CodeMetrics({ summary }: { summary: AnalysisDetail['summary'] }) {
  const { t, f } = await getI18n();
  const { formatInteger } = f;
  const languages = (summary?.languages ?? []) as unknown as LanguageRow[];
  const skipReasons = (summary?.skipReasons ?? {}) as Partial<Record<SkipReason, number>>;
  return (
    <>
      {summary ? (
        <div className="grid gap-3 lg:grid-cols-12">
          <Card className="lg:col-span-7">
            <CardHeader>
              <CardTitle>{t('Code metrics')}</CardTitle>
              <CardDescription>{t('Measured from the syntax tree of the analyzed files. Complexity is cyclomatic complexity per function.')}</CardDescription>
            </CardHeader>
            <CardContent className="pb-4">
              <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
                <Metric label={t('Total lines')} value={formatInteger(summary.totalLines)} />
                <Metric label={t('Code lines')} value={formatInteger(summary.codeLines)} />
                <Metric label={t('Comment lines')} value={formatInteger(summary.commentLines)} />
                <Metric label={t('Blank lines')} value={formatInteger(summary.blankLines)} />
                <Metric label={t('Functions')} value={formatInteger(summary.functionCount)} />
                <Metric label={t('Classes')} value={formatInteger(summary.classCount)} />
                <Metric label={t('Imports')} value={formatInteger(summary.importCount)} />
                <Metric label={t('Exports')} value={formatInteger(summary.exportCount)} />
                <Metric label={t('Average complexity')} value={summary.averageComplexity ?? none} />
                <Metric label={t('Highest complexity')} value={summary.maxComplexity ?? none} />
                <Metric label={t('Longest function')} value={summary.maxFunctionLength !== null ? t('{count} lines', { count: formatInteger(summary.maxFunctionLength) }) : none} />
                <Metric label={t('Deepest nesting')} value={summary.maxNestingDepth ?? none} />
                <Metric label={t('Most parameters')} value={summary.maxParameterCount ?? none} />
              </dl>
            </CardContent>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle>{t('Languages')}</CardTitle>
              <CardDescription>{t('Share of lines in the files this analysis read. Measured by the engine, not taken from GitHub.')}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 pb-4">
              {languages.length === 0 ? (
                <p className="text-label text-fg-muted">{t('No source files in a recognized language were read.')}</p>
              ) : (
                <>
                  <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full" aria-hidden>
                    {languages.map((l) => (
                      <div key={l.language} className={cn('h-full first:rounded-l-full last:rounded-r-full', languageColor(l.language))} style={{ flexGrow: Math.max(l.totalLines, 1), flexBasis: 0, minWidth: 2 }} />
                    ))}
                  </div>
                  <ul className="flex flex-col gap-1.5">
                    {languages.map((l) => (
                      <li key={l.language} className="flex min-w-0 items-center gap-2 text-label">
                        <span className={cn('size-2 shrink-0 rounded-xs', languageColor(l.language))} aria-hidden />
                        <span className="truncate text-fg">{languageLabel(l.language)}</span>
                        {l.parsed ? null : (
                          <Badge tone="outline" size="sm" title={t('Files are counted, but there is no parser for this language yet.')}>
                            {t('Not parsed')}
                          </Badge>
                        )}
                        <span className="numeric ml-auto text-caption whitespace-nowrap text-fg-muted">
                          {t('{files} files · {lines} lines', { files: formatInteger(l.files), lines: formatInteger(l.totalLines) })}
                        </span>
                        <span className="numeric w-14 text-right text-caption text-fg-subtle">{l.percentage.toLocaleString(f.tag, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </CardContent>
          </Card>

          {Object.keys(skipReasons).length > 0 ? (
            <Card className="lg:col-span-12">
              <CardHeader>
                <CardTitle>{t('Why files were skipped')}</CardTitle>
                {summary.unrecordedSkips > 0 ? (
                  <CardDescription>
                    {t('{count} skipped files are counted here but not listed below, because the list keeps a limited number of skipped files.', { count: formatInteger(summary.unrecordedSkips) })}
                  </CardDescription>
                ) : null}
              </CardHeader>
              <CardContent className="pb-4">
                <dl className="grid grid-cols-1 gap-x-8 gap-y-2 text-label sm:grid-cols-2 lg:grid-cols-3">
                  {SKIP_REASONS.filter((reason) => skipReasons[reason]).map((reason) => (
                    <div key={reason} className="flex items-baseline justify-between gap-3 border-b border-border-subtle pb-1.5">
                      <dt className="text-fg-muted">{t(SKIP_REASON_LABEL[reason])}</dt>
                      <dd className="numeric text-fg">{formatInteger(skipReasons[reason] ?? 0)}</dd>
                    </div>
                  ))}
                </dl>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
