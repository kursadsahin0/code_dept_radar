import Link from 'next/link';
import { notFound } from 'next/navigation';

import { FilePath } from '@/components/analysis/file-path';
import { CATEGORY_LABEL } from '@/components/analysis/meta';
import { SeverityBadge } from '@/components/analysis/severity';
import { IssueStatusBadge } from '@/components/analysis/status';
import { PageHeader } from '@/components/app/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getIssue } from '@/modules/analysis/queries';
import { getAppContext } from '@/server/auth/session';
import { AppError } from '@/server/errors';
import { localizeIssueText, localizeRemediation } from '@/lib/i18n/issue-text';
import { getI18n } from '@/lib/i18n/server';

export async function generateMetadata() {
  return { title: (await getI18n()).t('Issue') };
}

export default async function IssuePage({ params }: { params: Promise<{ issueId: string }> }) {
  const { issueId } = await params;
  const { tenant } = await getAppContext();
  const { t, f, locale } = await getI18n();
  const { formatDateTime, formatEffort } = f;
  const issue = await getIssue(tenant, issueId).catch((error: unknown) => {
    if (error instanceof AppError && error.code === 'NOT_FOUND') notFound();
    throw error;
  });

  return (
    <>
      <PageHeader
        title={localizeIssueText(locale, issue.title)}
        description={
          <Link href={`/projects/${issue.project.id}`} className="focus-ring rounded-xs text-accent-text hover:underline">
            {issue.project.name}
          </Link>
        }
        actions={
          <Button asChild>
            <Link href={`/issues?project=${issue.project.id}`}>{t('All issues of this project')}</Link>
          </Button>
        }
      />
      <div className="grid gap-3 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader>
            <CardTitle>{t('Finding')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <FilePath path={issue.filePath} startLine={issue.startLine} endLine={issue.endLine ?? undefined} copyable />
            <p className="max-w-prose whitespace-pre-line text-body text-fg-muted">{localizeIssueText(locale, issue.description)}</p>
            {issue.suggestion ? (
              <div className="rounded-md border border-border-subtle bg-surface-sunken/60 p-3">
                <p className="text-caption text-fg-subtle">{t('Suggested fix')}</p>
                <p className="mt-1 max-w-prose whitespace-pre-line text-label text-fg">{localizeRemediation(t, issue.suggestion)}</p>
              </div>
            ) : null}
          </CardContent>
        </Card>
        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle>{t('Details')}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-2.5 text-label">
              <dt className="text-fg-muted">{t('Severity')}</dt>
              <dd>
                <SeverityBadge severity={issue.severity} />
              </dd>
              <dt className="text-fg-muted">{t('Status')}</dt>
              <dd>
                <IssueStatusBadge status={issue.status} />
              </dd>
              <dt className="text-fg-muted">{t('Category')}</dt>
              <dd className="text-fg">{t(CATEGORY_LABEL[issue.category])}</dd>
              <dt className="text-fg-muted">{t('Rule')}</dt>
              <dd className="truncate font-mono text-caption text-fg">{issue.ruleId}</dd>
              <dt className="text-fg-muted">{t('Effort')}</dt>
              <dd className="text-fg">{formatEffort(issue.effortMinutes)}</dd>
              <dt className="text-fg-muted">{t('Analysis')}</dt>
              <dd className="numeric text-fg">#{issue.analysis.number}</dd>
              <dt className="text-fg-muted">{t('Reported')}</dt>
              <dd className="text-fg">{formatDateTime(issue.createdAt)}</dd>
            </dl>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
