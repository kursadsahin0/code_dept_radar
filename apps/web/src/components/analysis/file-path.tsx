import { CopyButton } from '@/components/ui/copy-button';
import { cn } from '@/lib/utils';
import { LineReference } from './line-reference';

type FilePathProps = {
  /** POSIX path relative to the project root, e.g. `src/server/auth/session.ts`. */
  path: string;
  startLine?: number | undefined;
  endLine?: number | undefined;
  /** Show a copy button that copies `path:line`. */
  copyable?: boolean | undefined;
  className?: string | undefined;
};

/**
 * Monospace file path. The directory part truncates first (with an ellipsis) and the file name never
 * truncates, so the most identifying part stays visible in narrow columns. Full path in the tooltip.
 */
export function FilePath({ path, startLine, endLine, copyable = false, className }: FilePathProps) {
  const slash = path.lastIndexOf('/');
  const dir = slash >= 0 ? path.slice(0, slash + 1) : '';
  const file = slash >= 0 ? path.slice(slash + 1) : path;
  const copyValue = startLine ? `${path}:${startLine}` : path;

  return (
    <span className={cn('inline-flex max-w-full min-w-0 items-center gap-1 font-mono text-label', className)} title={copyValue}>
      <span className="flex min-w-0">
        {dir ? <span className="truncate text-fg-subtle">{dir}</span> : null}
        <span className="shrink-0 text-fg">{file}</span>
      </span>
      {startLine ? <LineReference start={startLine} end={endLine} /> : null}
      {copyable ? <CopyButton value={copyValue} label="Copy path" /> : null}
    </span>
  );
}
