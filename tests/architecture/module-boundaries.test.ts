import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = process.cwd();

const SOURCE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.mjs',
  '.cjs',
]);

const IGNORED_DIRS = new Set(['node_modules', 'dist', '.wrangler', 'assets']);

// Adaptadores SQLite heredados de Seresta Local que aún viven dentro de
// `src/core/` hasta completar la Etapa 2 (separación física en monorepo).
const LEGACY_CORE_SQLITE_FILES = new Set([
  'src/core/storage/sqlite-schema.ts',
  'src/core/storage/sqlite-storage.ts',
  'src/core/conversation/sqlite-store.ts',
  'src/core/messaging/sqlite-incoming-message-store.ts',
  'src/core/reservations/sqlite-reservation-repository.ts',
]);

const toPosix = (value: string): string => value.split(path.sep).join('/');

const collectSourceFiles = (relDir: string): string[] => {
  const absDir = path.join(REPO_ROOT, relDir);
  if (!existsSync(absDir)) return [];

  const collected: string[] = [];
  const walk = (currentAbs: string, currentRel: string): void => {
    const entries = readdirSync(currentAbs, { withFileTypes: true });
    for (const entry of entries) {
      const nextAbs = path.join(currentAbs, entry.name);
      const nextRel = currentRel ? `${currentRel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        walk(nextAbs, nextRel);
        continue;
      }
      if (
        entry.isFile() &&
        SOURCE_EXTENSIONS.has(path.posix.extname(entry.name))
      ) {
        collected.push(toPosix(nextRel));
      }
    }
  };

  const stats = statSync(absDir);
  if (stats.isFile()) {
    return [toPosix(relDir)];
  }
  walk(absDir, toPosix(relDir));
  return collected;
};

// Elimina comentarios /* ... */ y // ... respetando literales de cadena
// ('...', "...", `...`) para no cortar URLs como https:// ni falsos imports.
const stripComments = (source: string): string => {
  let out = '';
  let i = 0;
  let quote: "'" | '"' | '`' | null = null;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (quote !== null) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') {
        i += 1;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (
        i < source.length &&
        !(source[i] === '*' && source[i + 1] === '/')
      ) {
        if (source[i] === '\n') out += '\n';
        i += 1;
      }
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
};

const extractImportSpecifiers = (source: string): string[] => {
  const clean = stripComments(source);
  const specifiers: string[] = [];
  const patterns = [
    /\b(?:import|export)\b[\s\S]*?\bfrom\s+(['"])([^'"\n]+)\1/gu,
    /(?:^|;|\n)\s*import\s+(['"])([^'"\n]+)\1/gu,
    /\bimport\s*\(\s*(['"])([^'"\n]+)\1\s*\)/gu,
    /\brequire\s*\(\s*(['"])([^'"\n]+)\1\s*\)/gu,
  ];

  for (const pattern of patterns) {
    for (const match of clean.matchAll(pattern)) {
      const specifier = match[2];
      if (specifier) specifiers.push(specifier);
    }
  }

  return specifiers;
};

const resolveRelativeToRepo = (
  fromRelFile: string,
  specifier: string,
): string | null => {
  if (!specifier.startsWith('.')) return null;
  const fromDir = path.posix.dirname(fromRelFile);
  return path.posix.normalize(path.posix.join(fromDir, specifier));
};

const isPackageSpecifier = (specifier: string, pkgName: string): boolean =>
  specifier === pkgName || specifier.startsWith(`${pkgName}/`);

const isSqliteCorePath = (resolvedRepoPath: string): boolean =>
  resolvedRepoPath.startsWith('src/core/') &&
  path.posix.basename(resolvedRepoPath).startsWith('sqlite-');

describe('Fronteras de arquitectura entre módulos', () => {
  it('src/core/ no importa infraestructura externa ni capas de Local o Intermediario', () => {
    const coreFiles = collectSourceFiles('src/core');
    const forbiddenPackages = [
      'electron',
      'whatsapp-web.js',
      'googleapis',
      'qrcode',
      'qrcode-terminal',
      'preact',
      'notyf',
      'sweetalert2',
    ];
    const forbiddenInternalPrefixes = [
      'src/desktop/',
      'src/runtime/',
      'src/connectors/',
      'src/console/',
      'src/index.',
      'spikes/',
    ];

    const violations: string[] = [];

    for (const file of coreFiles) {
      const content = readFileSync(path.join(REPO_ROOT, file), 'utf8');
      const isLegacySqlite = LEGACY_CORE_SQLITE_FILES.has(file);

      for (const specifier of extractImportSpecifiers(content)) {
        if (specifier.startsWith('cloudflare:')) {
          violations.push(
            `${file} -> "${specifier}" (dependencia de Cloudflare prohibida en src/core/)`,
          );
          continue;
        }

        const matchedPkg = forbiddenPackages.find((pkg) =>
          isPackageSpecifier(specifier, pkg),
        );
        if (matchedPkg) {
          violations.push(
            `${file} -> "${specifier}" (paquete "${matchedPkg}" prohibido en src/core/)`,
          );
          continue;
        }

        if (!isLegacySqlite && isPackageSpecifier(specifier, 'better-sqlite3')) {
          violations.push(
            `${file} -> "${specifier}" (solo los 5 adaptadores SQLite heredados pueden importar better-sqlite3)`,
          );
          continue;
        }

        const resolved = resolveRelativeToRepo(file, specifier);
        if (!resolved) continue;

        const matchedPrefix = forbiddenInternalPrefixes.find((prefix) =>
          resolved.startsWith(prefix),
        );
        if (matchedPrefix) {
          violations.push(
            `${file} -> "${specifier}" (resuelve a "${resolved}", fuera de la frontera del núcleo)`,
          );
          continue;
        }

        if (!isLegacySqlite && isSqliteCorePath(resolved)) {
          violations.push(
            `${file} -> "${specifier}" (resuelve a "${resolved}"; no añadir dependencias a adaptadores SQLite desde el núcleo)`,
          );
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('src/desktop/renderer/ mantiene aislamiento de sandbox Electron', () => {
    const rendererFiles = collectSourceFiles('src/desktop/renderer');
    const forbiddenPackages = [
      'electron',
      'better-sqlite3',
      'whatsapp-web.js',
      'googleapis',
    ];
    const forbiddenInternalPrefixes = [
      'src/desktop/main/',
      'src/runtime/',
      'src/connectors/',
      'src/core/storage/',
      'spikes/',
    ];

    const violations: string[] = [];

    for (const file of rendererFiles) {
      const content = readFileSync(path.join(REPO_ROOT, file), 'utf8');
      for (const specifier of extractImportSpecifiers(content)) {
        if (specifier.startsWith('node:')) {
          violations.push(
            `${file} -> "${specifier}" (módulos Node prohibidos en renderer con sandbox)`,
          );
          continue;
        }

        const matchedPkg = forbiddenPackages.find((pkg) =>
          isPackageSpecifier(specifier, pkg),
        );
        if (matchedPkg) {
          violations.push(
            `${file} -> "${specifier}" (paquete "${matchedPkg}" prohibido en renderer)`,
          );
          continue;
        }

        const resolved = resolveRelativeToRepo(file, specifier);
        if (!resolved) continue;

        const matchedPrefix = forbiddenInternalPrefixes.find((prefix) =>
          resolved.startsWith(prefix),
        );
        if (matchedPrefix) {
          violations.push(
            `${file} -> "${specifier}" (resuelve a "${resolved}", prohibido en renderer)`,
          );
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('Seresta Local no depende de Seresta Intermediario', () => {
    const localFiles = [
      ...collectSourceFiles('src/index.ts'),
      ...collectSourceFiles('src/runtime'),
      ...collectSourceFiles('src/desktop'),
      ...collectSourceFiles('src/connectors'),
      ...collectSourceFiles('src/console'),
    ];

    const violations: string[] = [];

    for (const file of localFiles) {
      const content = readFileSync(path.join(REPO_ROOT, file), 'utf8');
      for (const specifier of extractImportSpecifiers(content)) {
        if (specifier.startsWith('cloudflare:')) {
          violations.push(
            `${file} -> "${specifier}" (dependencia de Cloudflare prohibida en Seresta Local)`,
          );
          continue;
        }

        const resolved = resolveRelativeToRepo(file, specifier);
        if (resolved && resolved.startsWith('spikes/')) {
          violations.push(
            `${file} -> "${specifier}" (resuelve a "${resolved}", Seresta Local no debe importar de spikes/)`,
          );
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('Seresta Intermediario no depende de Seresta Local ni de SQLite nativo', () => {
    const intermediaryFiles = collectSourceFiles('spikes/cloudflare-viability/src');
    const forbiddenPackages = ['electron', 'whatsapp-web.js', 'better-sqlite3'];
    const forbiddenInternalPrefixes = [
      'src/desktop/',
      'src/runtime/',
      'src/connectors/',
      'src/console/',
      'src/index.',
    ];

    const violations: string[] = [];

    for (const file of intermediaryFiles) {
      const content = readFileSync(path.join(REPO_ROOT, file), 'utf8');
      for (const specifier of extractImportSpecifiers(content)) {
        const matchedPkg = forbiddenPackages.find((pkg) =>
          isPackageSpecifier(specifier, pkg),
        );
        if (matchedPkg) {
          violations.push(
            `${file} -> "${specifier}" (paquete "${matchedPkg}" prohibido en Seresta Intermediario)`,
          );
          continue;
        }

        const resolved = resolveRelativeToRepo(file, specifier);
        if (!resolved) continue;

        const matchedPrefix = forbiddenInternalPrefixes.find((prefix) =>
          resolved.startsWith(prefix),
        );
        if (matchedPrefix) {
          violations.push(
            `${file} -> "${specifier}" (resuelve a "${resolved}", acoplamiento prohibido con Seresta Local)`,
          );
          continue;
        }

        if (isSqliteCorePath(resolved)) {
          violations.push(
            `${file} -> "${specifier}" (resuelve a "${resolved}", adaptador SQLite local prohibido en Workers/D1)`,
          );
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
