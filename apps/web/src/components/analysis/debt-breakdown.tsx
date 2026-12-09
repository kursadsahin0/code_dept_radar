import type { IssueCategory } from '@cdr/shared/domain';
import Link from 'next/link';

import { formatEffort, formatInteger, formatPercent } from '@/lib/format';
import { cn } from '@/lib/utils';
import { CATEGORY_LABEL } from './meta';

type BreakdownRow = {
  category: IssueCategory;
  /** Remediation effort in minutes. */
  effortMinutes: number;
  issues: number;
  /** Link to the filtered issue list. */
  href?: string | undefined;
};

type DebtBreakdownProps = {
  data: readonly BreakdownRow[];
  className?: string | undefined;
};

/**
 * Remediation effort by category, largest first. Bars encode magnitude with a single hue
 * (not categorical colors); exact values are always printed beside each bar.
 */
export function DebtBreakdown({ data, className }: DebtBreakdownProps) {
  const rows = [...data].filter((d) => d.effortMinutes > 0).sort((a, b) => b.effortMinutes - a.effortMinutes);
  const total = rows.reduce((sum, d) => sum + d.effortMinutes, 0);
  const max = rows[0]?.effortMinutes ?? 0;

  if (rows.length === 0) {
    return <p className={cn('text-body text-fg-muted', className)}>No open debt in included categories.</p>;
  }

  return (
    <table className={cn('w-full border-collapse text-label', className)}>
      <caption className="sr-only">Technical debt by category, total {formatEffort(total)}</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">Category</th>
          <th scope="col">Share</th>
          <th scope="col">Effort</th>
          <th scope="col">Issues</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const label = CATEGORY_LABEL[row.category];
          return (
            <tr key={row.category} className="group">
              <th scope="row" className="w-0 py-1 pr-3 text-left font-normal whitespace-nowrap">
                {row.href ? (
                  <Link href={row.href} className="focus-ring rounded-xs text-fg hover:text-accent-text">
                    {label}
                  </Link>
                ) : (
                  <span className="text-fg">{label}</span>
                )}
              </th>
              <td className="w-full py-1 pr-3">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-chart-track" title={formatPercent(row.effortMinutes / total)}>
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-(--duration-slow)"
                    style={{ width: `${(row.effortMinutes / max) * 100}%` }}
                  />
                </div>
                <span className="sr-only">{formatPercent(row.effortMinutes / total)} of total</span>
              </td>
              <td className="py-1 pr-3 text-right font-mono whitespace-nowrap text-fg numeric">{formatEffort(row.effortMinutes)}</td>
              <td className="py-1 text-right font-mono whitespace-nowrap text-fg-subtle numeric">
                {formatInteger(row.issues)}
                <span className="sr-only"> issues</span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
