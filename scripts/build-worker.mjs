import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
await build({
  entryPoints: ['scripts/worker.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  external: ['pg', 'sharp'],
  outfile: '.next/standalone/worker.mjs',
  banner: {
    js: "import { createRequire as createWorkerRequire } from 'node:module'; import { fileURLToPath } from 'node:url'; import { dirname } from 'node:path'; const require = createWorkerRequire(import.meta.url); const __filename = fileURLToPath(import.meta.url); const __dirname = dirname(__filename);",
  },
});

// esbuild inserts the banner after resolving module bindings. Validate the complete bundle.
execFileSync(process.execPath, ['--check', '.next/standalone/worker.mjs'], { stdio: 'inherit' });
