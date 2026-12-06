import { cpSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const copies = [
  ['src/desktop/renderer/index.html', 'dist/src/desktop/renderer/index.html'],
  ['src/desktop/renderer/styles.css', 'dist/src/desktop/renderer/styles.css'],
  ['src/desktop/preload/preload.cjs', 'dist/src/desktop/preload/preload.cjs'],
];

for (const [from, to] of copies) {
  const dest = resolve(to);
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(resolve(from), dest);
}

const assetsFrom = resolve('src/desktop/renderer/assets');
const assetsTo = resolve('dist/src/desktop/renderer/assets');
mkdirSync(assetsTo, { recursive: true });
cpSync(assetsFrom, assetsTo, { recursive: true });

console.log('Desktop assets copied to dist.');
