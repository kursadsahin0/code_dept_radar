import { formatCompact, formatInteger, formatPercent } from '@/lib/format';
import { cn } from '@/lib/utils';
import { LANGUAGE_META, type LanguageKey } from './meta';

type LanguageShare = { language: LanguageKey; linesOfCode: number };

type LanguageDistributionProps = {
  data: readonly LanguageShare[];
  className?: string | undefined;
};

/**
 * Lines of code by language: a stacked bar plus a labeled legend.
 * Language colors are fixed slots of the validated categorical palette (see COLOR_TOKENS.md);
 * the legend always carries names and values, so identity never depends on color alone.
 */
export function LanguageDistribution({ data, className }: LanguageDistributionProps) {
  const total = data.reduce((sum, d) => sum + d.linesOfCode, 0);
  const rows = [...data].filter((d) => d.linesOfCode > 0).sort((a, b) => b.linesOfCode - a.linesOfCode);

  if (total === 0) {
    return <p className={cn('text-body text-fg-muted', className)}>No analyzable source files.</p>;
  }

  return (
    <figure className={cn('@container flex flex-col gap-3', className)}>
      {/* 2px surface gaps between segments keep adjacent colors distinct. */}
      <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full" aria-hidden>
        {rows.map((d) => (
          <div
            key={d.language}
            className={cn('h-full first:rounded-l-full last:rounded-r-full', LANGUAGE_META[d.language].chart)}
            style={{ flexGrow: d.linesOfCode, flexBasis: 0, minWidth: 2 }}
            title={`${LANGUAGE_META[d.language].label}: ${formatInteger(d.linesOfCode)} lines`}
          />
        ))}
      </div>
      <figcaption className="sr-only">Lines of code by language, {formatInteger(total)} lines in total.</figcaption>
      <ul className="grid grid-cols-1 gap-x-6 gap-y-1.5 @lg:grid-cols-2">
        {rows.map((d) => (
          <li key={d.language} className="flex min-w-0 items-center gap-2 text-label">
            <span className={cn('size-2 shrink-0 rounded-xs', LANGUAGE_META[d.language].chart)} aria-hidden />
            <span className="truncate text-fg">{LANGUAGE_META[d.language].label}</span>
            <span className="ml-auto font-mono text-caption text-fg-muted numeric" title={`${formatInteger(d.linesOfCode)} lines`}>
              {formatCompact(d.linesOfCode)}
            </span>
            <span className="w-12 text-right font-mono text-caption text-fg-subtle numeric">
              {formatPercent(d.linesOfCode / total)}
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
