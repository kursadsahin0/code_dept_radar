import type { MetadataRoute } from 'next';

import { site } from '@/lib/site';

/** Indexable marketing routes only (auth pages, the application and the design system preview are excluded). */
const ROUTES: readonly { path: string; priority: number }[] = [
  { path: '/', priority: 1 },
  { path: '/features', priority: 0.9 },
  { path: '/how-it-works', priority: 0.8 },
  { path: '/pricing', priority: 0.8 },
  { path: '/about', priority: 0.6 },
  { path: '/contact', priority: 0.5 },
  { path: '/privacy', priority: 0.3 },
  { path: '/terms', priority: 0.3 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  return ROUTES.map(({ path, priority }) => ({
    url: new URL(path, site.url).toString(),
    changeFrequency: 'monthly',
    priority,
  }));
}
