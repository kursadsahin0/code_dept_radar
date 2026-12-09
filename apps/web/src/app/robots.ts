import type { MetadataRoute } from 'next';

import { site } from '@/lib/site';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/design-system', '/sign-in', '/sign-up', '/forgot-password', '/reset-password', '/verify-email', '/invite/', '/api/', '/dashboard', '/projects', '/analyses', '/issues', '/technical-debt', '/dependencies', '/history', '/reports', '/settings'] },
    sitemap: new URL('/sitemap.xml', site.url).toString(),
  };
}
