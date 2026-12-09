'use client';

import { Check, Languages } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { setLocaleAction } from '@/lib/i18n/actions';
import { useI18n } from '@/lib/i18n/client';
import { LOCALE_LABEL, LOCALES, type Locale } from '@/lib/i18n/config';

/** Interface language menu. The choice is saved in a cookie and applied by re-rendering on the server. */
export function LanguageSwitcher() {
  const router = useRouter();
  const { locale, t } = useI18n();
  const [pending, startTransition] = useTransition();

  function choose(next: Locale) {
    if (next === locale) return;
    startTransition(async () => {
      await setLocaleAction(next);
      router.refresh();
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" disabled={pending} aria-label={t('Language: {language}', { language: LOCALE_LABEL[locale] })} className="gap-1.5 px-2">
          <Languages aria-hidden />
          <span className="text-caption font-medium uppercase">{locale}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-36">
        {LOCALES.map((code) => (
          <DropdownMenuItem key={code} onSelect={() => choose(code)} lang={code}>
            <span className="flex-1">{LOCALE_LABEL[code]}</span>
            {code === locale ? <Check className="size-4 text-accent-text" aria-hidden /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
