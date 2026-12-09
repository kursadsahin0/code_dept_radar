'use client';

import { RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n/client';

/** Re-runs the server queries for the current URL (no full page reload). */
export function RefreshButton({ label = 'Refresh', variant = 'secondary' }: { label?: string; variant?: 'secondary' | 'primary' }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button variant={variant} aria-busy={pending || undefined} disabled={pending} onClick={() => startTransition(() => router.refresh())}>
      <RefreshCw className={cn(pending && 'animate-spin')} aria-hidden />
      {t(label)}
    </Button>
  );
}
