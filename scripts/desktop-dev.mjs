import { spawn } from 'node:child_process';
import path from 'node:path';

const electronBin = path.resolve(
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'electron.cmd' : 'electron',
);

const child = spawn(electronBin, ['./dist/apps/local/src/desktop/main/main.js'], {
  stdio: 'inherit',
  env: { ...process.env, SERESTA_DESKTOP_SIMULATE: '1' },
  shell: process.platform === 'win32',
});

child.on('exit', (code) => process.exit(code ?? 0));
