const path = require('node:path');
const fs = require('node:fs');

const dbPath = process.env.SQLITE_DATABASE_PATH || 'data/appointments.sqlite';
const resolved = dbPath === ':memory:' ? dbPath : path.resolve(dbPath);
console.log('runtime:', process.version, process.versions.modules, process.versions.napi);
console.log('cwd:', process.cwd());
console.log('db:', resolved);
console.log('exists:', resolved === ':memory:' ? 'n/a' : fs.existsSync(resolved));

try {
  const Database = require('better-sqlite3');
  console.log('better-sqlite3 loaded');
  console.log('opening database');
  const db = new Database(resolved);
  console.log('db opened');
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  console.log('pragmas ok');
  db.close();
  console.log('closed ok');
} catch (error) {
  console.error('error:', error && (error.stack || error.message || error));
  process.exitCode = 1;
}

if (process.versions.electron) {
  require('electron').app.quit();
}
