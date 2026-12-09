import Link from 'next/link';

import { Logo } from '@/components/marketing/logo';
import { Button } from '@/components/ui/button';
import { getI18n } from '@/lib/i18n/server';

export async function generateMetadata() {
  const { t } = await getI18n();
  return { title: t('Page not found'), robots: { index: false, follow: false } };
}

export default async function NotFound() {
  const { t } = await getI18n();
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-(--layout-gutter) text-center">
      <Logo />
      <div className="flex max-w-sm flex-col gap-2">
        <p className="numeric text-label text-accent-text">404</p>
        <h1 className="text-title text-fg">{t('Page not found')}</h1>
        <p className="text-body text-fg-muted">{t('The page you are looking for does not exist or has moved.')}</p>
      </div>
      <Button asChild variant="primary" size="lg">
        <Link href="/">{t('Back to home')}</Link>
      </Button>
    </main>
  );
}
