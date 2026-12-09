'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { useI18n } from '@/lib/i18n/client';

/**
 * Re-reads the page's server data on an interval while an analysis is in progress, so status and
 * counters follow what the worker has recorded. Stops when `active` turns false.
 */
export function AutoRefresh({ active, intervalMs = 2000 }: { active: boolean; intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [active, intervalMs, router]);
  return null;
}

/** Time since `since`, ticking every second. `initialNow` is the server's clock at render time. */
export function Elapsed({ since, initialNow }: { since: string; initialNow: string }) {
  const { f } = useI18n();
  const [now, setNow] = useState(() => new Date(initialNow).getTime());
  useEffect(() => {
    // Keep the server/client clock offset out of it: advance from the server's time by local ticks.
    const base = new Date(initialNow).getTime();
    const started = Date.now();
    const timer = setInterval(() => setNow(base + (Date.now() - started)), 1000);
    return () => clearInterval(timer);
  }, [initialNow]);
  return <span className="numeric">{f.formatDuration(Math.max(0, now - new Date(since).getTime()))}</span>;
}
