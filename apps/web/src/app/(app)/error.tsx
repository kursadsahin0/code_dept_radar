'use client';

import { useEffect } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/state';
import { useI18n } from '@/lib/i18n/client';

/** Error boundary for app pages. Shows a safe message and the digest only — never the raw error. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useI18n();
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <ErrorState
      size="page"
      title={t('This page could not be loaded')}
      description={t('The server could not complete the request. This is usually temporary — check your connection and try again.')}
      errorId={error.digest}
      actions={
        <Button variant="primary" onClick={reset}>
          {t('Try again')}
        </Button>
      }
    />
  );
}
