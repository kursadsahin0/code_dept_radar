'use client';

import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/lib/i18n/client';

/** Skeleton shown while an app page's server data loads. Sized like a header, KPI row and a table. */
export default function AppLoading() {
  const { t } = useI18n();
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">{t('Loading…')}</span>
      <div className="mb-6 flex flex-col gap-2">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24 rounded-lg" />
        ))}
      </div>
      <div className="mt-6 flex flex-col gap-2 rounded-lg border border-border p-4">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-9" />
        ))}
      </div>
    </div>
  );
}
