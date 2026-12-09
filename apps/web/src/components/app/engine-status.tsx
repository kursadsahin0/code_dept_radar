import { Info } from 'lucide-react';
import { getI18n } from '@/lib/i18n/server';

/** Notice on the organization-wide pages: where the detailed results of an analysis are. */
export async function EngineStatusNotice() {
  const { t } = await getI18n();
  return (
    <div role="note" className="mb-6 flex items-start gap-2.5 rounded-md border border-accent/25 bg-accent-subtle px-3.5 py-3 text-label text-fg-muted">
      <Info className="mt-0.5 size-4 shrink-0 text-accent-text" aria-hidden />
      <p>
        <span className="text-fg">{t('Debt detection runs with every new analysis.')}</span>{' '}
        {t('This page reads the real findings of your organization. Open an analysis of a project for the issue explorer, code and comparison.')}
      </p>
    </div>
  );
}
