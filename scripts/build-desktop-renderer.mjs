import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const outDir = resolve('dist/apps/local/src/desktop/renderer');
mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: [resolve('apps/local/src/desktop/renderer/main.tsx')],
  outfile: resolve('dist/apps/local/src/desktop/renderer/renderer.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  jsx: 'automatic',
  jsxImportSource: 'preact',
  sourcemap: true,
  logLevel: 'info',
  plugins: [
    {
      name: 'csp-safe-ui-libs',
      setup(b) {
        // 1. SweetAlert2: usar variante ESM que no inyecta <style> inline.
        b.onResolve({ filter: /^sweetalert2$/ }, () => ({
          path: resolve('node_modules/sweetalert2/dist/sweetalert2.esm.js'),
        }));

        // 2. Driver.js: convertir asignaciones .style.cssText en style.setProperty() individuales (cumple CSP style-src 'self').
        b.onLoad({ filter: /driver\.js\.mjs$/ }, (args) => {
          const raw = readFileSync(args.path, 'utf8');
          const helper =
            'function __serestaApplyCss(el,rules){for(const p of rules.split(";")){const i=p.indexOf(":");if(i>0)el.style.setProperty(p.slice(0,i).trim(),p.slice(i+1).trim());}}\n';
          const patched = raw.replace(
            /([a-zA-Z_$][\w$]*)\.style\.cssText\s*\+?=\s*(`[^`$]*`|"[^"]*"|'[^']*')/g,
            '__serestaApplyCss($1,$2)',
          );
          return { contents: helper + patched, loader: 'js' };
        });
      },
    },
  ],
});

const staticCopies = [
  ['apps/local/src/desktop/renderer/index.html', 'dist/apps/local/src/desktop/renderer/index.html'],
  ['apps/local/src/desktop/preload/preload.cjs', 'dist/apps/local/src/desktop/preload/preload.cjs'],
];

for (const [from, to] of staticCopies) {
  const dest = resolve(to);
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(resolve(from), dest);
}

const assetsFrom = resolve('apps/local/src/desktop/renderer/assets');
const assetsTo = resolve('dist/apps/local/src/desktop/renderer/assets');
mkdirSync(assetsTo, { recursive: true });
cpSync(assetsFrom, assetsTo, { recursive: true });

console.log('Desktop renderer bundled and assets copied to dist.');
