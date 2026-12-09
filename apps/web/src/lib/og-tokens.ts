import 'server-only';

import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Reads dark-theme color values from tokens.css (the single source of truth), for places that
 * cannot use CSS variables — such as Open Graph images rendered by next/og.
 * The first declaration of each token in the file is the dark (default) theme.
 */
export async function readDarkTokens<const K extends string>(names: readonly K[]): Promise<Record<K, string>> {
  const css = await readFile(path.join(process.cwd(), 'src/styles/tokens.css'), 'utf8');
  const out = {} as Record<K, string>;
  for (const name of names) {
    const match = new RegExp(`--color-${name}:\\s*([^;]+);`).exec(css);
    if (!match?.[1]) throw new Error(`Token --color-${name} not found in tokens.css`);
    out[name] = match[1].trim();
  }
  return out;
}

export async function readGeistFont(weight: 'Regular' | 'SemiBold'): Promise<ArrayBuffer> {
  const file = await readFile(path.join(process.cwd(), `node_modules/geist/dist/fonts/geist-sans/Geist-${weight}.ttf`));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
}
