import type { Metadata } from 'next';

/**
 * Site-wide configuration. The public URL is configurable — no production domain has been chosen yet.
 * Set NEXT_PUBLIC_SITE_URL in each environment (see .env.example).
 */
function resolveSiteUrl(): URL {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'http://localhost:3000';
  try {
    return new URL(raw);
  } catch {
    throw new Error(`NEXT_PUBLIC_SITE_URL is not a valid URL: "${raw}"`);
  }
}

export const site = {
  name: 'Code Debt Radar',
  url: resolveSiteUrl(),
  description:
    'Identify technical debt, uncover code complexity, and build healthier software with actionable code quality insights.',
} as const;

/** Rendered by app/opengraph-image.tsx. Listed explicitly because page-level openGraph replaces the inherited one. */
const OG_IMAGE = { url: '/opengraph-image', width: 1200, height: 630, alt: `${site.name} — find and reduce technical debt` };

export type PageMetadataInput = {
  title: string;
  description: string;
  /** Path beginning with "/", used for the canonical URL. */
  path: `/${string}`;
  /** Exclude from search engines (placeholder and utility pages). */
  noIndex?: boolean;
};

/** Page metadata with canonical URL, Open Graph and Twitter cards built from one input. */
export function pageMetadata(
  { title, description, path, noIndex = false }: PageMetadataInput,
  options: { locale?: 'en' | 'tr'; homeTitle?: string } = {},
): Metadata {
  const homeTitle = options.homeTitle ?? 'Find and reduce technical debt';
  const isHome = path === '/';
  return {
    title: isHome ? { absolute: `${site.name} — ${homeTitle}` } : title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: 'website',
      siteName: site.name,
      title: isHome ? site.name : `${title} · ${site.name}`,
      description,
      url: path,
      locale: options.locale === 'tr' ? 'tr_TR' : 'en_US',
      images: [OG_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title: isHome ? site.name : `${title} · ${site.name}`,
      description,
      images: [OG_IMAGE.url],
    },
    ...(noIndex ? { robots: { index: false, follow: true } } : {}),
  };
}
