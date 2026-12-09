import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { Showcase } from './showcase';

export const metadata: Metadata = {
  title: 'Design system',
  robots: { index: false, follow: false },
};

/**
 * Internal component gallery. Available in development; in production builds only when
 * ENABLE_DESIGN_SYSTEM_PREVIEW=true is set at build time (the page is statically prerendered),
 * e.g. on preview deployments.
 */
export default function DesignSystemPage() {
  if (process.env.NODE_ENV === 'production' && process.env.ENABLE_DESIGN_SYSTEM_PREVIEW !== 'true') {
    notFound();
  }
  return <Showcase />;
}
