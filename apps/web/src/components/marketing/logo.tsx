import Link from 'next/link';

import { cn } from '@/lib/utils';
import { getI18n } from '@/lib/i18n/server';

/** Radar mark: concentric arcs with a sweep and a detected "blip". Uses currentColor + accent tokens. */
export function LogoMark({ className }: { className?: string | undefined }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={cn('size-6', className)}>
      <rect x="0.5" y="0.5" width="23" height="23" rx="6" className="fill-accent-solid" />
      <circle cx="12" cy="12" r="7" className="stroke-fg-on-accent/35" strokeWidth="1.25" />
      <circle cx="12" cy="12" r="3.75" className="stroke-fg-on-accent/55" strokeWidth="1.25" />
      <path d="M12 12 L17.5 7.6" className="stroke-fg-on-accent" strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="15.6" cy="14.9" r="1.35" className="fill-fg-on-accent" />
    </svg>
  );
}

export async function Logo({ className }: { className?: string | undefined }) {
  const { t } = await getI18n();
  return (
    <Link
      href="/"
      className={cn('focus-ring inline-flex items-center gap-2 rounded-sm text-subheading text-fg', className)}
      aria-label={t('Code Debt Radar — home')}
    >
      <LogoMark />
      <span className="tracking-tight">Code Debt Radar</span>
    </Link>
  );
}
