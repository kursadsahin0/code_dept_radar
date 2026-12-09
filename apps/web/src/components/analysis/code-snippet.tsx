import { CopyButton } from '@/components/ui/copy-button';
import { cn } from '@/lib/utils';
import { FilePath } from './file-path';

type CodeSnippetProps = {
  /** Source excerpt. Rendered as text — never as HTML. */
  code: string;
  /** Line number of the first line in `code`. */
  startLine?: number | undefined;
  /** Inclusive range of lines (absolute numbers) to highlight as the finding location. */
  highlight?: { from: number; to: number } | undefined;
  /** Optional header with the file path. */
  path?: string | undefined;
  className?: string | undefined;
};

/**
 * Read-only code excerpt with line numbers and a highlighted finding range.
 * Only shown when the organization allows snippet storage (SECURITY_PLAN §7);
 * otherwise link to the line in the repository provider instead.
 */
export function CodeSnippet({ code, startLine = 1, highlight, path, className }: CodeSnippetProps) {
  const lines = code.replace(/\n$/, '').split('\n');
  const gutterWidth = `${String(startLine + lines.length - 1).length + 1}ch`;

  return (
    <figure className={cn('overflow-hidden rounded-lg border border-border bg-surface-sunken', className)}>
      {path ? (
        <figcaption className="flex h-(--control-lg) items-center justify-between gap-2 border-b border-border bg-surface px-3">
          <FilePath path={path} startLine={highlight?.from} endLine={highlight?.to} className="min-w-0" />
          <CopyButton value={code} label="Copy code" />
        </figcaption>
      ) : null}
      <div className="overflow-x-auto py-2">
        <pre className="min-w-max text-code">
          <code className="block">
            {lines.map((line, index) => {
              const number = startLine + index;
              const active = highlight !== undefined && number >= highlight.from && number <= highlight.to;
              return (
                <span
                  key={number}
                  className={cn(
                    'flex border-l-2 border-transparent pr-4',
                    active && 'border-accent bg-accent-subtle/60',
                  )}
                >
                  <span
                    aria-hidden
                    className={cn('shrink-0 pr-4 pl-3 text-right text-fg-disabled select-none numeric', active && 'text-fg-muted')}
                    style={{ width: `calc(${gutterWidth} + 1.75rem)` }}
                  >
                    {number}
                  </span>
                  <span className={cn('whitespace-pre text-fg-muted', active && 'text-fg')}>{line || ' '}</span>
                </span>
              );
            })}
          </code>
        </pre>
      </div>
    </figure>
  );
}
