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
    // Content-Security-Policy is set per request by src/proxy.ts (it needs a nonce).
    const headers = [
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
