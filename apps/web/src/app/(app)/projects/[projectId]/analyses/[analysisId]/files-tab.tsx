import { isLanguageId, LANGUAGES, SKIP_REASON_LABEL, type SkipReason } from '@cdr/analysis-engine/vocabulary';
import { FileCode2 } from 'lucide-react';
import Link from 'next/link';

import { FilePath } from '@/components/analysis/file-path';
import { LinkPager } from '@/components/results/link-pager';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/state';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getI18n } from '@/lib/i18n/server';
import { FILE_FILTERS, parseFileFilter, type FileFilter } from '@/modules/analysis/schemas';
import { FILES_PAGE_SIZE, listAnalysisFiles } from '@/modules/analysis/service';
import type { TenantContext } from '@/server/authz/context';
import { hrefWith, pageOf, type Query } from './query';

const FILTER_LABEL: Record<FileFilter, string> = { all: 'All files', parsed: 'Analyzed', skipped: 'Skipped', failed: 'Failed' };
const FILE_STATUS = { PARSED: { label: 'Analyzed', tone: 'success' }, SKIPPED: { label: 'Skipped', tone: 'outline' }, FAILED: { label: 'Failed', tone: 'danger' } } as const;

const none = <span className="text-fg-subtle">—</span>;
const languageLabel = (id: string | null) => (id && isLanguageId(id) ? LANGUAGES[id].label : id);

/** Files the analysis read, with their parser status and metrics. `tab` is null while the page has no tabs. */
export async function FilesTab({ tenant, analysisId, base, query, tab }: { tenant: TenantContext; analysisId: string; base: string; query: Query; tab: 'files' | null }) {
  const { t, f } = await getI18n();
  const { formatInteger } = f;
  const filter = parseFileFilter(query.files);
  const fileList = await listAnalysisFiles(tenant, analysisId, { filter, page: pageOf(query) });
  const fileHref = (next: { filter?: FileFilter; page?: number }) => {
    const nextFilter = next.filter ?? filter;
    return `${hrefWith(base, { tab, files: nextFilter === 'all' ? '' : nextFilter, page: next.page && next.page > 1 ? next.page : '' })}#files`;
  };

  return (
      <Card id="files" className="scroll-mt-20 overflow-hidden">
        <CardHeader>
          <CardTitle>{t('Files')}</CardTitle>
          <CardDescription>{filter === 'parsed' ? t('Most complex first.') : t('In path order.')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 pb-4">
          <nav aria-label={t('Filter files')} className="flex flex-wrap gap-1">
            {FILE_FILTERS.map((key) => (
              <Button key={key} asChild size="sm" variant={key === filter ? 'secondary' : 'ghost'}>
                <Link href={fileHref({ filter: key, page: 1 })} scroll={false} aria-current={key === filter ? 'page' : undefined}>
                  {t(FILTER_LABEL[key])}
                </Link>
              </Button>
            ))}
          </nav>
          {fileList.total === 0 ? (
            <EmptyState
              icon={<FileCode2 />}
              title={filter === 'all' ? t('No files recorded yet') : t('No files match this filter')}
              description={filter === 'all' ? t('Files are listed here as the worker processes them.') : t('Choose another filter to see the other files of this analysis.')}
            />
          ) : (
            <>
              <Table label={t('Files')}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('File')}</TableHead>
                    <TableHead>{t('Language')}</TableHead>
                    <TableHead>{t('Status')}</TableHead>
                    <TableHead align="right">{t('Lines')}</TableHead>
                    <TableHead align="right">{t('Functions')}</TableHead>
                    <TableHead align="right">{t('Highest complexity')}</TableHead>
                    <TableHead align="right">{t('Deepest nesting')}</TableHead>
                    <TableHead>{t('Note')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {fileList.files.map((file) => (
                    <TableRow key={file.id}>
                      <TableCell>
                        <FilePath path={file.filePath} className="max-w-80 text-caption" />
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-fg-muted">{languageLabel(file.language) ?? none}</TableCell>
                      <TableCell>
                        <Badge tone={FILE_STATUS[file.parserStatus].tone} size="sm">
                          {t(FILE_STATUS[file.parserStatus].label)}
                        </Badge>
                      </TableCell>
                      <TableCell align="right" className="numeric">{file.totalLines !== null ? formatInteger(file.totalLines) : none}</TableCell>
                      <TableCell align="right" className="numeric">{file.functionCount !== null ? formatInteger(file.functionCount) : none}</TableCell>
                      <TableCell align="right" className="numeric">{file.maxComplexity ?? none}</TableCell>
                      <TableCell align="right" className="numeric">{file.maxNestingDepth ?? none}</TableCell>
                      <TableCell className="max-w-72 text-caption text-fg-muted">
                        {file.parserStatus === 'SKIPPED' && file.skipReason && file.skipReason in SKIP_REASON_LABEL ? t(SKIP_REASON_LABEL[file.skipReason as SkipReason]) : (file.errorMessage ?? '')}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <LinkPager page={fileList.page} pageCount={fileList.pageCount} pageSize={FILES_PAGE_SIZE} total={fileList.total} shown={fileList.files.length} label={t('File pages')} hrefOf={(page) => fileHref({ page })} />
            </>
          )}
        </CardContent>
      </Card>
  );
}
