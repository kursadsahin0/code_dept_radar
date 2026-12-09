import type { Metadata } from 'next';

import { pageMetadata, type PageMetadataInput } from '@/lib/site';
import { getI18n } from './server';

/** `pageMetadata` with title and description translated into the visitor's language. */
export async function localizedMetadata(input: PageMetadataInput): Promise<Metadata> {
  const { t, locale } = await getI18n();
  return pageMetadata({ ...input, title: t(input.title), description: t(input.description) }, { locale, homeTitle: t('Find and reduce technical debt') });
}
