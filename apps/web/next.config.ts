import { existsSync } from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';

// One env file at the repository root is shared by the web app, Prisma CLI and tests.
// Values already present in the environment (e.g. set by the host) take precedence.
const rootEnv = path.resolve(import.meta.dirname, '../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Hide the Next.js development indicator (bottom-left icon).
  devIndicators: false,
  transpilePackages: ['@cdr/shared', '@cdr/db', '@cdr/analysis-engine'],
  serverExternalPackages: ['pg', 'pdfkit'],
  // Email/password pages were removed (Google sign-in only). Old links go to sign-in.
  headers: async () => {
    const production = process.env.NODE_ENV === 'production';
    const https = (process.env.APP_URL ?? '').startsWith('https://');
    // Content-Security-Policy. Next.js still needs 'unsafe-inline' for its bootstrap scripts (nonces would
    // remove it; see docs/DEPLOYMENT.md). Google sign-in needs its own script, frame and API origins.
    const csp = [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${production ? '' : " 'unsafe-eval'"} https://apis.google.com https://*.gstatic.com`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://*.googleapis.com https://*.google.com https://*.gstatic.com https://*.firebaseapp.com" + (production ? '' : ' ws://localhost:* http://localhost:*'),
      'frame-src https://*.firebaseapp.com https://*.google.com',
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join('; ');
    const headers = [
      { key: 'Content-Security-Policy', value: csp },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
      // Firebase's sign-in popup needs to read its window; same-origin would break it.
      { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
    ];
    if (production && https) headers.push({ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' });
    return [{ source: '/:path*', headers }];
  },
  redirects: async () => [
    { source: '/get-started', destination: '/sign-in', permanent: false },
    { source: '/sign-up', destination: '/sign-in', permanent: false },
    { source: '/forgot-password', destination: '/sign-in', permanent: false },
    { source: '/reset-password', destination: '/sign-in', permanent: false },
    { source: '/verify-email', destination: '/sign-in', permanent: false },
  ],
};

export default nextConfig;
