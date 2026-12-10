/**
 * Builds the Content-Security-Policy for one response. Scripts are limited to a per-request nonce
 * (plus 'strict-dynamic', so scripts that nonced scripts load are trusted); 'unsafe-inline' is not
 * used for scripts. Styles keep 'unsafe-inline' because React renders inline `style` attributes,
 * which a nonce cannot cover.
 */
export function buildContentSecurityPolicy(nonce: string, { production }: { production: boolean }): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${production ? '' : " 'unsafe-eval'"} https://apis.google.com https://*.gstatic.com`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://*.googleapis.com https://*.google.com https://*.gstatic.com https://*.firebaseapp.com" +
      (production ? '' : ' ws://localhost:* http://localhost:*'),
    // 'self' lets the Firebase sign-in iframe (/__/auth/iframe) load from this site, proxied by netlify.toml.
    "frame-src 'self' https://*.firebaseapp.com https://*.google.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}

/** A fresh, unguessable nonce per response (base64 of 16 random bytes). */
export function createNonce(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64');
}
