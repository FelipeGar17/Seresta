import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const outDir = resolve('dist/src/desktop/renderer');
mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: [resolve('src/desktop/renderer/main.tsx')],
  outfile: resolve('dist/src/desktop/renderer/renderer.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  jsx: 'automatic',
  jsxImportSource: 'preact',
  sourcemap: true,
  logLevel: 'info',
  // Redirigir únicamente el import exacto 'sweetalert2' a la variante ESM sin <style> inline (cumple CSP style-src 'self').
  plugins: [
    {
      name: 'swal2-csp-safe',
      setup(b) {
        b.onResolve({ filter: /^sweetalert2$/ }, () => ({
          path: resolve('node_modules/sweetalert2/dist/sweetalert2.esm.js'),
        }));
      },
    },
  ],
});

const staticCopies = [
  ['src/desktop/renderer/index.html', 'dist/src/desktop/renderer/index.html'],
  ['src/desktop/preload/preload.cjs', 'dist/src/desktop/preload/preload.cjs'],
];

for (const [from, to] of staticCopies) {
  const dest = resolve(to);
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(resolve(from), dest);
}

const assetsFrom = resolve('src/desktop/renderer/assets');
const assetsTo = resolve('dist/src/desktop/renderer/assets');
mkdirSync(assetsTo, { recursive: true });
cpSync(assetsFrom, assetsTo, { recursive: true });

console.log('Desktop renderer bundled and assets copied to dist.');
