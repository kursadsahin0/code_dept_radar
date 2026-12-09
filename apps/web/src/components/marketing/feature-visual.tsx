import {
  Activity,
  Copy,
  FileDown,
  Gauge,
  FileText,
  History,
  Package,
  ScanSearch,
  Trash2,
  type LucideIcon,
} from 'lucide-react';

import type { ReactNode } from 'react';

import { ComplexityBadge } from '@/components/analysis/complexity-badge';
import { RatingBadge } from '@/components/analysis/debt-score';
import { SeverityBadge } from '@/components/analysis/severity';
import { Sparkline } from '@/components/analysis/trend';
import type { FeatureSlug } from '@/content/features';
import { PREVIEW_TREND } from '@/content/preview-data';
import { cn } from '@/lib/utils';
import { getI18n } from '@/lib/i18n/server';

export const FEATURE_ICON: Record<FeatureSlug, LucideIcon> = {
  'technical-debt-detection': ScanSearch,
  'complexity-analysis': Activity,
  'duplicate-code-detection': Copy,
  'dead-code-detection': Trash2,
  'maintainability-insights': Gauge,
  'dependency-analysis': Package,
  'historical-tracking': History,
  'actionable-reports': FileDown,
};

function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('truncate font-mono text-micro text-fg-muted', className)}>{children}</span>;
}

/**
 * Small, static illustration of what each capability surfaces, built from the real analysis
 * components. Decorative: the card text carries the meaning, so this is aria-hidden.
 */
export async function FeatureVisual({ slug, className }: { slug: FeatureSlug; className?: string | undefined }) {
  const { t } = await getI18n();
  const body = (() => {
    switch (slug) {
      case 'technical-debt-detection':
        return (
          <div className="flex flex-col gap-1.5">
            {(
              [
                ['HIGH', 'Duplicated block in 3 files'],
                ['MEDIUM', 'Function has 9 parameters'],
                ['LOW', 'Nesting depth 6 (max 4)'],
              ] as const
            ).map(([s, text]) => (
              <div key={text} className="flex items-center gap-2">
                <SeverityBadge severity={s} display="icon" />
                <span className="truncate text-caption text-fg-muted">{t(text)}</span>
              </div>
            ))}
          </div>
        );
      case 'complexity-analysis':
        return (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <Mono>buildInvoice()</Mono>
              <ComplexityBadge value={34} threshold={10} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <Mono>applyDiscounts()</Mono>
              <ComplexityBadge value={12} threshold={10} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <Mono>formatLine()</Mono>
              <ComplexityBadge value={3} threshold={10} />
            </div>
          </div>
        );
      case 'duplicate-code-detection':
        return (
          <div className="grid grid-cols-2 gap-2">
            {['card.ts:41', 'wallet.ts:88'].map((f) => (
              <div key={f} className="flex flex-col gap-1 rounded-md border border-border-subtle bg-surface-sunken p-2">
                <Mono>{f}</Mono>
                {[80, 64, 72].map((w, i) => (
                  <span key={i} className="h-1.5 rounded-full bg-warning/45" style={{ width: `${w}%` }} />
                ))}
              </div>
            ))}
          </div>
        );
      case 'dead-code-detection':
        return (
          <div className="flex flex-col gap-1.5">
            {[
              ['export function legacyTax()', '0 imports'],
              ['export const OLD_RATES', '0 imports'],
            ].map(([code, note]) => (
              <div key={code} className="flex items-center justify-between gap-2">
                <Mono className="text-fg-subtle line-through decoration-fg-subtle/60">{code}</Mono>
                <span className="shrink-0 text-micro text-fg-subtle">{t(note ?? '')}</span>
              </div>
            ))}
            <span className="text-micro text-fg-subtle">{t('Confidence: medium')}</span>
          </div>
        );
      case 'maintainability-insights':
        return (
          <div className="flex items-center gap-1.5">
            {(['A', 'B', 'C', 'D', 'E'] as const).map((r) => (
              <RatingBadge key={r} rating={r} size="sm" className={r === 'B' ? 'ring-2 ring-fg/70 ring-offset-2 ring-offset-surface' : 'opacity-50'} />
            ))}
            <span className="ml-2 text-caption text-fg-muted">{t('Debt ratio 7.4%')}</span>
          </div>
        );
      case 'dependency-analysis':
        return (
          <div className="flex flex-col gap-1.5">
            {[
              ['request@2.88.2', 'Deprecated', 'text-warning-text'],
              ['lodash@4.17.15', 'Advisory', 'text-danger-text'],
              ['react@19.3.1', 'Up to date', 'text-success-text'],
            ].map(([pkg, state, tone]) => (
              <div key={pkg} className="flex items-center justify-between gap-2">
                <Mono>{pkg}</Mono>
                <span className={cn('shrink-0 text-micro font-medium', tone)}>{t(state ?? '')}</span>
              </div>
            ))}
          </div>
        );
      case 'historical-tracking':
        return (
          <div className="flex items-end justify-between gap-3">
            <Sparkline values={PREVIEW_TREND.map((d) => d.score)} label={t('Health score rising over 12 analyses')} width={150} height={40} />
            <div className="text-right">
              <p className="numeric text-subheading text-fg">+16</p>
              <p className="text-micro text-fg-subtle">score, 12 runs</p>
            </div>
          </div>
        );
      case 'actionable-reports':
        return (
          <div className="flex flex-wrap gap-1.5">
            {[
              ['CSV', true],
              ['JSON', true],
              ['PDF', false],
            ].map(([fmt, ready]) => (
              <span
                key={String(fmt)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-sm border px-2 py-1 font-mono text-micro',
                  ready ? 'border-border text-fg-muted' : 'border-dashed border-border text-fg-subtle',
                )}
              >
                {fmt === 'PDF' ? <FileText className="size-3" /> : <FileDown className="size-3" />}
                .{String(fmt).toLowerCase()}
                {ready ? null : <span className="font-sans">· {t('planned')}</span>}
              </span>
            ))}
          </div>
        );
    }
  })();

  return (
    <div aria-hidden className={cn('rounded-md border border-border-subtle bg-surface-sunken/60 p-3', className)}>
      {body}
    </div>
  );
}
