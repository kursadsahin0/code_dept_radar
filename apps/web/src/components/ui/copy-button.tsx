'use client';

import { Check, Copy } from 'lucide-react';

import { useCopy } from '@/hooks/use-copy';
import { cn } from '@/lib/utils';
import { IconButton } from './icon-button';
import { useI18n } from '@/lib/i18n/client';

/** Copies `value` and confirms with a check mark; announces the result to screen readers. */
export function CopyButton({
  value,
  label = 'Copy',
  className,
}: {
  value: string;
  label?: string | undefined;
  className?: string | undefined;
}) {
  const { copied, copy } = useCopy();
  const { t } = useI18n();
  return (
    <>
      <IconButton
        label={copied ? t('Copied') : t(label)}
        size="xs"
        icon={copied ? <Check className="text-success-text" /> : <Copy />}
        onClick={() => void copy(value)}
        className={cn('text-fg-subtle', className)}
      />
      <span className="sr-only" aria-live="polite">
        {copied ? t('Copied to clipboard') : ''}
      </span>
    </>
  );
}
