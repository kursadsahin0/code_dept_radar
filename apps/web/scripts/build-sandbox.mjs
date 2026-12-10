// Bundles the sandboxed analysis process (src/server/analysis/sandbox/child.ts) into one ESM file.
// The child runs under Node's permission model, which cannot load TypeScript or the esbuild loader
// (esbuild starts a process of its own), so it must be plain JavaScript with its engine inlined.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

mkdirSync(fileURLToPath(new URL('../dist/sandbox/', import.meta.url)), { recursive: true });
await build({
  entryPoints: [fileURLToPath(new URL('../src/server/analysis/sandbox/child.ts', import.meta.url))],
  outfile: fileURLToPath(new URL('../dist/sandbox/analysis-child.mjs', import.meta.url)),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  logLevel: 'warning',
  legalComments: 'none',
  // Bundled dependencies are CommonJS: they call require(), __filename and __dirname, which ESM lacks.
  banner: {
    js: [
      "import { createRequire as __cdrCreateRequire } from 'node:module';",
      "import { fileURLToPath as __cdrFileURLToPath } from 'node:url';",
      "import { dirname as __cdrDirname } from 'node:path';",
      'const require = __cdrCreateRequire(import.meta.url);',
      'const __filename = __cdrFileURLToPath(import.meta.url);',
      'const __dirname = __cdrDirname(__filename);',
    ].join('\n'),
  },
  sourcemap: false,
});
console.log('[sandbox] built dist/sandbox/analysis-child.mjs');
