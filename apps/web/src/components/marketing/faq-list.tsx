import { Plus } from 'lucide-react';

import type { FaqItem } from '@/content/faq';
import { getI18n } from '@/lib/i18n/server';

/** Native <details> accordion: works without JavaScript and is keyboard accessible by default. */
export async function FaqList({ items }: { items: readonly FaqItem[] }) {
  const { t } = await getI18n();
  return (
    <div className="divide-y divide-border-subtle rounded-lg border border-border bg-surface">
      {items.map((item) => (
        <details key={item.question} className="group">
          <summary className="focus-ring-inset flex cursor-pointer list-none items-center justify-between gap-4 rounded-lg px-5 py-4 text-subheading text-fg hover:bg-surface-hover [&::-webkit-details-marker]:hidden">
            <h3>{t(item.question)}</h3>
            <Plus
              className="size-4 shrink-0 text-fg-muted transition-transform duration-(--duration-fast) group-open:rotate-45"
              aria-hidden
            />
          </summary>
          <p className="max-w-prose px-5 pb-5 text-body text-fg-muted">{t(item.answer)}</p>
        </details>
      ))}
    </div>
  );
}
