import { ImageResponse } from 'next/og';

import { readDarkTokens, readGeistFont } from '@/lib/og-tokens';
import { site } from '@/lib/site';

export const alt = 'Code Debt Radar — find and reduce technical debt';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function OpengraphImage() {
  const [c, regular, semibold] = await Promise.all([
    readDarkTokens(['bg', 'surface', 'border', 'fg', 'fg-muted', 'accent', 'accent-solid', 'fg-on-accent']),
    readGeistFont('Regular'),
    readGeistFont('SemiBold'),
  ]);

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: 72,
          background: `radial-gradient(ellipse 70% 60% at 50% 0%, ${c['accent-solid']}55, ${c.bg} 70%)`,
          backgroundColor: c.bg,
          color: c.fg,
          fontFamily: 'Geist',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 14,
              background: c['accent-solid'],
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <div style={{ width: 30, height: 30, borderRadius: 999, border: `3px solid ${c['fg-on-accent']}`, display: 'flex' }} />
          </div>
          <span style={{ fontSize: 34, fontWeight: 600 }}>{site.name}</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <span style={{ fontSize: 68, fontWeight: 600, letterSpacing: -2, lineHeight: 1.08 }}>Your Codebase Has a Story.</span>
          <span style={{ fontSize: 68, fontWeight: 600, letterSpacing: -2, lineHeight: 1.08, color: c.accent }}>Discover Its Hidden Debt.</span>
          <span style={{ fontSize: 28, color: c['fg-muted'], maxWidth: 900 }}>{site.description}</span>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: 'Geist', data: regular, weight: 400, style: 'normal' },
        { name: 'Geist', data: semibold, weight: 600, style: 'normal' },
      ],
    },
  );
}
