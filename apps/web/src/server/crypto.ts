import 'server-only';

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import { decodeEncryptionKey, serverEnv } from './env';
import { unavailable } from './errors';

/**
 * Encryption at rest for access tokens: AES-256-GCM with a random 96-bit nonce per value.
 * Format: `v1.<iv>.<tag>.<ciphertext>` (base64url). Without ENCRYPTION_KEY nothing is stored —
 * callers get an error instead of a plain-text fallback.
 */
const VERSION = 'v1';

function key(): Buffer {
  const raw = serverEnv().ENCRYPTION_KEY;
  const decoded = raw ? decodeEncryptionKey(raw) : null;
  if (!decoded) throw unavailable('Secure token storage is not configured on this deployment.');
  return decoded;
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [VERSION, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join('.');
}

/** Returns null when the value cannot be decrypted (wrong key, tampered or unknown format). */
export function decryptSecret(payload: string): string | null {
  const [version, iv, tag, ciphertext] = payload.split('.');
  if (version !== VERSION || !iv || !tag || !ciphertext) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
  } catch (error) {
    if (error instanceof Error && error.name === 'AppError') throw error;
    return null;
  }
}
