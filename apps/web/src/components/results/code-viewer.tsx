'use client';

import type { TokenKind } from '@cdr/analysis-engine';
import { ExternalLink, FileX2 } from 'lucide-react';

import { FilePath } from '@/components/analysis/file-path';
import { Button } from '@/components/ui/button';
import { CopyButton } from '@/components/ui/copy-button';
import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/lib/i18n/client';
import type { Serialized } from '@/lib/serialized';
import { cn } from '@/lib/utils';
import type { IssueCode } from '@/modules/issues/code';

export type IssueCodeData = Serialized<IssueCode>;

/** Token colors come from the design system; identifiers and punctuation keep the text color. */
const TOKEN_CLASS: Record<TokenKind, string> = {
  plain: '',
  keyword: 'text-accent-text',
  string: 'text-success-text',
  number: 'text-warning-text',
  comment: 'text-fg-subtle italic',
};

function GitHubLink({ href }: { href: string | null }) {
  const { t } = useI18n();
  if (!href) return null;
  return (
    <Button asChild size="xs" variant="ghost">
      <a href={href} target="_blank" rel="noopener noreferrer">
        <ExternalLink aria-hidden /> {t('Open on GitHub')}
      </a>
    </Button>
  );
}

/**
 * Code around an issue, read from the repository at the analyzed commit.
 *
 * Every segment is rendered as a React text node — repository content is never parsed as HTML, so
 * markup inside a source file is shown as the characters it is. When the code could not be read,
 * the reason is shown instead; nothing is ever shown in its place.
 */
export function CodeViewer({ code, state, onRetry }: { code: IssueCodeData | null; state: 'loading' | 'ready' | 'error'; onRetry: () => void }) {
  const { t } = useI18n();
  if (state === 'loading') {
    return (
      <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-surface-sunken p-3" aria-busy="true" aria-label={t('Loading code')}>
        {[72, 88, 54, 80, 64, 92, 40].map((width, index) => (
          <Skeleton key={index} className="h-3.5" style={{ width: `${width}%` }} />
        ))}
      </div>
    );
  }
  if (state === 'error' || !code) {
    return (
      <div className="flex flex-col items-start gap-2 rounded-lg border border-border bg-surface-sunken p-4 text-label text-fg-muted">
        <p>{t('The code could not be loaded. Try again.')}</p>
        <Button size="sm" onClick={onRetry}>
          {t('Try again')}
        </Button>
      </div>
    );
  }
  if (!code.available) {
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface-sunken p-4">
        <p className="flex items-start gap-2 text-label text-fg">
          <FileX2 className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
          {t(code.message)}
        </p>
        <p className="text-caption text-fg-muted">{t('Analyses do not store source code. It is read from the repository when you open an issue.')}</p>
        <div>
          <GitHubLink href={code.githubUrl} />
        </div>
      </div>
    );
  }

  const text = code.lines.map((line) => line.tokens.map((token) => token.text).join('')).join('\n');
  const gutter = `${String(code.to).length + 1}ch`;
  return (
    <figure className="overflow-hidden rounded-lg border border-border bg-surface-sunken">
      <figcaption className="flex min-h-(--control-lg) flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-border bg-surface px-3 py-1">
        <FilePath path={code.filePath} startLine={code.startLine} endLine={code.endLine} className="min-w-0" />
        <span className="flex shrink-0 items-center gap-1">
          <GitHubLink href={code.githubUrl} />
          <CopyButton value={text} label="Copy code" />
        </span>
      </figcaption>
      <div className="max-h-[28rem] overflow-auto py-2" tabIndex={0} role="region" aria-label={t('Source code of {path}, lines {from} to {to}', { path: code.filePath, from: code.from, to: code.to })}>
        <pre className="min-w-max text-code">
          <code className="block">
            {code.lines.map((line) => {
              const active = line.number >= code.startLine && line.number <= code.endLine;
              return (
                <span key={line.number} data-line={line.number} data-highlighted={active || undefined} className={cn('flex border-l-2 border-transparent pr-4', active && 'border-accent bg-accent-subtle/60')}>
                  <span aria-hidden className={cn('numeric shrink-0 pr-4 pl-3 text-right text-fg-disabled select-none', active && 'text-fg-muted')} style={{ width: `calc(${gutter} + 1.75rem)` }}>
                    {line.number}
                  </span>
                  <span className={cn('whitespace-pre', active ? 'text-fg' : 'text-fg-muted')}>
                    {line.tokens.length === 0 ? ' ' : line.tokens.map((token, index) => (token.kind === 'plain' ? token.text : <span key={index} className={TOKEN_CLASS[token.kind]}>{token.text}</span>))}
                  </span>
                </span>
              );
            })}
          </code>
        </pre>
      </div>
      <p className="border-t border-border px-3 py-1.5 text-caption text-fg-subtle">
        {code.truncated
          ? t('Showing lines {from}–{to} of {total}. Open the file on GitHub for the rest.', { from: code.from, to: code.to, total: code.totalLines })
          : t('Lines {from}–{to} of {total}, at commit {commit}.', { from: code.from, to: code.to, total: code.totalLines, commit: (code.commitSha ?? '').slice(0, 10) })}
        {code.highlighted ? null : ` ${t('Syntax highlighting is not available for this language.')}`}
      </p>
    </figure>
  );
}
