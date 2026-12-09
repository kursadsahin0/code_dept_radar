'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';
import { MotionConfig } from 'motion/react';
import type { ReactNode } from 'react';

/** App-wide theme + motion settings. Dark is the default; users can opt into light or system. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider attribute="data-theme" defaultTheme="dark" enableSystem disableTransitionOnChange>
      {/* Motion respects the OS "reduce motion" setting everywhere. */}
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </NextThemesProvider>
  );
}
