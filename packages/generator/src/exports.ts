import JSZip from 'jszip';
import { demoMediaFiles, Project, projectToCommandText } from '@templateforge/core';
import {
  canonicalizeJsonValue,
  collectUsedTemplateIds,
  generateAppFiles,
  normalizeProjectForGeneration,
  resolveDeterministicTimestamp,
  sortFileMap,
} from './generate.js';
import { isEcommerceStorefrontProject } from './emitters/supportContracts.js';
import {
  buildPoliciesJson,
  SUPPORT_BACKEND_MJS,
  SUPPORT_MIGRATION_SQL,
} from './emitters/supportBackendEmitter.js';
import { SUPPORT_CHAT_ENV_EXAMPLE } from './supportChatContract.js';
import { emitSupportChatDocs, emitSupportChatModule } from './supportChatEmitter.js';
import { generateVnpayPaymentModule } from './vnpay.js';
import { generateStoreSeoModule, hasEcommerceProductCatalog } from './emitters/storeSeo.js';
import { buildServerSecurityModule } from './storeSecurity.js';
import { GENERATED_SALES_SERVER_MJS } from './salesServerTemplate.js';
import { emitOpenApiSpecJson } from './emitters/openApiEmitter.js';

export {
  emitOpenApiSpecJson,
  generateOpenApiSpec,
  resolveOpenApiModuleFlags,
  type OpenApiDocument,
  type OpenApiModuleFlags,
} from './emitters/openApiEmitter.js';

const MIN_DOS_ZIP_EPOCH_MS = Date.UTC(1980, 0, 1, 0, 0, 0);

function resolveDeterministicZipDate(project: Pick<Project, 'updatedAt' | 'createdAt'>): Date {
  const iso = resolveDeterministicTimestamp(project);
  const parsed = Date.parse(iso);
  if (Number.isFinite(parsed)) {
    return new Date(Math.max(parsed, MIN_DOS_ZIP_EPOCH_MS));
  }
  return new Date(MIN_DOS_ZIP_EPOCH_MS);
}

async function fetchDemoMedia(project: Project): Promise<Array<[string, ArrayBuffer]>> {
  const mediaFiles = [...demoMediaFiles(project)].sort();
  return Promise.all(mediaFiles.map(async file => {
    const response = await fetch('/demo-media/' + file);
    if (!response.ok) throw new Error('Could not include demo media ' + file);
    return ['public/demo-media/' + file, await response.arrayBuffer()];
  }));
}

async function addDemoMedia(zip: JSZip, project: Project, date: Date): Promise<void> {
  for (const [file, bytes] of await fetchDemoMedia(project)) {
    zip.file(file, bytes, { compression: 'STORE', date, createFolders: false });
  }
}

export async function generateBuildAgentFiles(project: Project): Promise<Record<string, string>> {
  const { files } = generateAppFiles(project);
  for (const [file, bytes] of await fetchDemoMedia(project)) {
    const octets = new Uint8Array(bytes);
    let binary = '';
    for (let offset = 0; offset < octets.length; offset += 8192) {
      binary += String.fromCharCode(...octets.subarray(offset, offset + 8192));
    }
    files[file] = btoa(binary);
  }
  return sortFileMap(files);
}

export async function generateSourceZip(project: Project): Promise<Uint8Array> {
  const { files } = generateAppFiles(project);
  const zipDate = resolveDeterministicZipDate(project);
  const zip = new JSZip();
  for (const [relPath, content] of Object.entries(files)) {
    zip.file(relPath, content, { date: zipDate, createFolders: false });
  }
  await addDemoMedia(zip, project, zipDate);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export function exportProjectJson(project: Project): string {
  return JSON.stringify(normalizeProjectForGeneration(project), null, 2);
}

export function exportCommandTxt(project: Project): string {
  return projectToCommandText(normalizeProjectForGeneration(project));
}

function buildServerMigrationsModule(): string {
  return `import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function computeMigrationChecksum(sql) {
  return crypto.createHash('sha256').update(String(sql), 'utf8').digest('hex');
}

export function listMigrationFiles(migrationsDir) {
  if (!migrationsDir || !fs.existsSync(migrationsDir) || !fs.statSync(migrationsDir).isDirectory()) {
    throw new Error(\`Migrations directory not found: \${migrationsDir}\`);
  }
  return fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((id) => ({ id, filePath: path.join(migrationsDir, id) }));
}

export function ensureMigrationsTable(db) {
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  db.exec(\`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  \`);
}

export function getAppliedMigrations(db) {
  ensureMigrationsTable(db);
  return db.prepare('SELECT id, checksum, applied_at FROM schema_migrations ORDER BY id ASC').all();
}

export function runMigrations({ db, migrationsDir, now = () => new Date().toISOString() }) {
  if (!db) {
    throw new Error('Database handle is required to run migrations.');
  }
  ensureMigrationsTable(db);

  const files = listMigrationFiles(migrationsDir);
  const existingRows = db
    .prepare('SELECT id, checksum, applied_at FROM schema_migrations ORDER BY id ASC')
    .all();
  const appliedMap = new Map(existingRows.map((row) => [String(row.id), row]));

  const loaded = files.map(({ id, filePath }) => {
    const sql = fs.readFileSync(filePath, 'utf8');
    const checksum = computeMigrationChecksum(sql);
    return { id, filePath, sql, checksum };
  });

  for (const item of loaded) {
    const existing = appliedMap.get(item.id);
    if (existing && String(existing.checksum) !== item.checksum) {
      throw new Error(
        \`Migration checksum mismatch for "\${item.id}": expected \${existing.checksum}, got \${item.checksum}. Refusing to start.\`,
      );
    }
  }

  const insertStmt = db.prepare(
    'INSERT INTO schema_migrations (id, checksum, applied_at) VALUES (?, ?, ?)',
  );
  const applied = [];
  const skipped = [];

  for (const item of loaded) {
    if (appliedMap.has(item.id)) {
      skipped.push(item.id);
      continue;
    }

    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;
      db.exec(item.sql);
      const appliedAt = String(now());
      insertStmt.run(item.id, item.checksum, appliedAt);
      db.exec('COMMIT');
      inTx = false;
      applied.push(item.id);
      appliedMap.set(item.id, { id: item.id, checksum: item.checksum, applied_at: appliedAt });
    } catch (err) {
      if (inTx) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore rollback error
        }
      }
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(\`Failed to apply migration "\${item.id}": \${detail}\`, { cause: err });
    }
  }

  return {
    applied,
    skipped,
    totalApplied: appliedMap.size,
  };
}
`;
}

function buildBackupScript(): string {
  return `import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_APP_ROOT = path.resolve(__dirname, '..');

function canonicalizePath(targetPath) {
  const pending = [];
  let current = path.resolve(targetPath);
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    pending.unshift(path.basename(current));
    current = parent;
  }
  const base = fs.existsSync(current) ? fs.realpathSync(current) : current;
  return pending.length > 0 ? path.join(base, ...pending) : base;
}

export function resolveSafePath(appRoot, rawInput, label, { allowRoot = false } = {}) {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    throw new Error(\`Invalid \${label}: path must be a non-empty string.\`);
  }
  if (rawInput.includes('\\0')) {
    throw new Error(\`Invalid \${label}: null byte detected in path.\`);
  }
  const segments = rawInput.split(/[\\\\/]+/);
  if (segments.includes('..')) {
    throw new Error(\`Refusing path traversal in \${label}: "\${rawInput}"\`);
  }

  const rootReal = fs.realpathSync(path.resolve(appRoot));
  const candidate = path.isAbsolute(rawInput)
    ? path.resolve(rawInput)
    : path.resolve(rootReal, rawInput);
  const canonical = canonicalizePath(candidate);
  const rel = path.relative(rootReal, canonical);
  if ((!allowRoot && rel === '') || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(\`Refusing path outside application root in \${label}: "\${rawInput}"\`);
  }
  return canonical;
}

export function computeFileSha256(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(65536);
    while (true) {
      const bytesRead = fs.readSync(fd, buf, 0, buf.length, null);
      if (bytesRead <= 0) break;
      hash.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function parseCliArgs(argv) {
  const opts = {
    outDir: 'backups',
    dbPath: path.join('server', 'app-data.sqlite'),
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--out' || arg === '--out-dir' || arg === '--outDir') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) throw new Error(\`Missing value for \${arg}\`);
      opts.outDir = next;
      i += 1;
    } else if (arg.startsWith('--out=')) {
      opts.outDir = arg.slice('--out='.length);
    } else if (arg.startsWith('--out-dir=')) {
      opts.outDir = arg.slice('--out-dir='.length);
    } else if (arg.startsWith('--outDir=')) {
      opts.outDir = arg.slice('--outDir='.length);
    } else if (arg === '--db') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) throw new Error('Missing value for --db');
      opts.dbPath = next;
      i += 1;
    } else if (arg.startsWith('--db=')) {
      opts.dbPath = arg.slice('--db='.length);
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/backup.mjs [--out <dir>] [--db <sqlite-path>] [--json]');
      process.exit(0);
    } else {
      throw new Error(\`Unknown argument: \${arg}\`);
    }
  }
  return opts;
}

export function runBackup({
  appRoot = DEFAULT_APP_ROOT,
  outDir = 'backups',
  dbPath = path.join('server', 'app-data.sqlite'),
  now = () => new Date(),
} = {}) {
  const safeDbPath = resolveSafePath(appRoot, dbPath, '--db');
  if (!fs.existsSync(safeDbPath) || !fs.statSync(safeDbPath).isFile()) {
    throw new Error(\`Source SQLite database not found: \${safeDbPath}\`);
  }

  const safeOutDir = resolveSafePath(appRoot, outDir, '--out');
  fs.mkdirSync(safeOutDir, { recursive: true });
  const verifiedOutDir = resolveSafePath(appRoot, safeOutDir, '--out');

  const timestamp = now().toISOString().replace(/[:.]/g, '-');
  let baseName = \`store-\${timestamp}.sqlite\`;
  let backupFile = path.join(verifiedOutDir, baseName);
  let suffix = 1;
  while (fs.existsSync(backupFile) || fs.existsSync(\`\${backupFile}.sha256\`)) {
    baseName = \`store-\${timestamp}-\${suffix}.sqlite\`;
    backupFile = path.join(verifiedOutDir, baseName);
    suffix += 1;
  }

  const checksumFile = \`\${backupFile}.sha256\`;
  const tmpToken = \`\${process.pid}-\${crypto.randomBytes(6).toString('hex')}\`;
  const tmpSqlite = path.join(verifiedOutDir, \`.backup-\${tmpToken}.tmp.sqlite\`);
  const tmpChecksum = path.join(verifiedOutDir, \`.backup-\${tmpToken}.tmp.sha256\`);

  let sourceDb = null;
  let verifyDb = null;
  try {
    sourceDb = new DatabaseSync(safeDbPath);
    sourceDb.exec('PRAGMA busy_timeout = 5000;');
    sourceDb.prepare('VACUUM INTO ?').run(tmpSqlite);
    sourceDb.close();
    sourceDb = null;

    verifyDb = new DatabaseSync(tmpSqlite, { readOnly: true });
    const checkRow = verifyDb.prepare('PRAGMA quick_check;').get();
    verifyDb.close();
    verifyDb = null;
    if (!checkRow || String(checkRow.quick_check).toLowerCase() !== 'ok') {
      throw new Error('Generated SQLite backup failed PRAGMA quick_check.');
    }

    const sha256 = computeFileSha256(tmpSqlite);
    const bytes = fs.statSync(tmpSqlite).size;

    fs.renameSync(tmpSqlite, backupFile);
    fs.writeFileSync(tmpChecksum, \`\${sha256}  \${baseName}\\n\`, 'utf8');
    fs.renameSync(tmpChecksum, checksumFile);

    return {
      ok: true,
      backupFile,
      checksumFile,
      fileName: baseName,
      sha256,
      bytes,
      timestamp,
    };
  } catch (err) {
    if (sourceDb) {
      try { sourceDb.close(); } catch {}
    }
    if (verifyDb) {
      try { verifyDb.close(); } catch {}
    }
    try { fs.rmSync(tmpSqlite, { force: true }); } catch {}
    try { fs.rmSync(tmpChecksum, { force: true }); } catch {}
    throw err;
  }
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
})();
if (isMain) {
  try {
    const cli = parseCliArgs(process.argv.slice(2));
    const result = runBackup({ outDir: cli.outDir, dbPath: cli.dbPath });
    if (cli.json) {
      console.log(JSON.stringify(result));
    } else {
      console.log(\`Backup created: \${result.backupFile}\`);
      console.log(\`SHA-256: \${result.sha256} (\${result.checksumFile})\`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(\`Backup failed: \${message}\`);
    process.exit(1);
  }
}
`;
}

function buildRestoreScript(): string {
  return `import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_APP_ROOT = path.resolve(__dirname, '..');

function canonicalizePath(targetPath) {
  const pending = [];
  let current = path.resolve(targetPath);
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    pending.unshift(path.basename(current));
    current = parent;
  }
  const base = fs.existsSync(current) ? fs.realpathSync(current) : current;
  return pending.length > 0 ? path.join(base, ...pending) : base;
}

export function resolveSafePath(appRoot, rawInput, label) {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    throw new Error(\`Invalid \${label}: path must be a non-empty string.\`);
  }
  if (rawInput.includes('\\0')) {
    throw new Error(\`Invalid \${label}: null byte detected in path.\`);
  }
  const segments = rawInput.split(/[\\\\/]+/);
  if (segments.includes('..')) {
    throw new Error(\`Refusing path traversal in \${label}: "\${rawInput}"\`);
  }

  const rootReal = fs.realpathSync(path.resolve(appRoot));
  const candidate = path.isAbsolute(rawInput)
    ? path.resolve(rawInput)
    : path.resolve(rootReal, rawInput);
  const canonical = canonicalizePath(candidate);
  const rel = path.relative(rootReal, canonical);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(\`Refusing path outside application root in \${label}: "\${rawInput}"\`);
  }
  return canonical;
}

export function computeFileSha256(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(65536);
    while (true) {
      const bytesRead = fs.readSync(fd, buf, 0, buf.length, null);
      if (bytesRead <= 0) break;
      hash.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

export function parseChecksumFile(content, expectedFileName) {
  const lines = String(content || '')
    .split(/\\r?\\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    throw new Error('Checksum file is empty.');
  }
  const match = /^([a-fA-F0-9]{64})(?:[ \\t]+\\*?(.+))?$/.exec(lines[0]);
  if (!match) {
    throw new Error('Malformed SHA-256 checksum file.');
  }
  const expectedHash = match[1].toLowerCase();
  const listedName = match[2] ? match[2].trim() : null;
  if (listedName) {
    if (listedName.includes('/') || listedName.includes('\\\\') || listedName.includes('..')) {
      throw new Error(\`Invalid filename in checksum file: "\${listedName}"\`);
    }
    if (listedName !== expectedFileName) {
      throw new Error(
        \`Checksum filename mismatch: expected "\${expectedFileName}", found "\${listedName}". Refusing to restore.\`,
      );
    }
  }
  return expectedHash;
}

function parseCliArgs(argv) {
  const opts = {
    from: '',
    dbPath: path.join('server', 'app-data.sqlite'),
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--from') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) throw new Error('Missing value for --from');
      opts.from = next;
      i += 1;
    } else if (arg.startsWith('--from=')) {
      opts.from = arg.slice('--from='.length);
    } else if (arg === '--db') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) throw new Error('Missing value for --db');
      opts.dbPath = next;
      i += 1;
    } else if (arg.startsWith('--db=')) {
      opts.dbPath = arg.slice('--db='.length);
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/restore.mjs --from <backup.sqlite> [--db <target-sqlite>] [--json]');
      process.exit(0);
    } else {
      throw new Error(\`Unknown argument: \${arg}\`);
    }
  }
  if (!opts.from) {
    throw new Error('Missing required argument: --from <backup.sqlite>');
  }
  return opts;
}

export function runRestore({
  appRoot = DEFAULT_APP_ROOT,
  from,
  dbPath = path.join('server', 'app-data.sqlite'),
} = {}) {
  const safeBackupPath = resolveSafePath(appRoot, from, '--from');
  if (!safeBackupPath.toLowerCase().endsWith('.sqlite')) {
    throw new Error(\`Backup file must have a .sqlite extension: "\${from}"\`);
  }
  if (!fs.existsSync(safeBackupPath) || !fs.statSync(safeBackupPath).isFile()) {
    throw new Error(\`Backup SQLite file not found: \${safeBackupPath}\`);
  }

  const safeTargetPath = resolveSafePath(appRoot, dbPath, '--db');
  if (safeBackupPath === safeTargetPath) {
    throw new Error('Refusing to restore a database onto itself.');
  }

  const rawChecksumPath = \`\${from}.sha256\`;
  const safeChecksumPath = resolveSafePath(appRoot, rawChecksumPath, 'checksum file');
  if (!fs.existsSync(safeChecksumPath) || !fs.statSync(safeChecksumPath).isFile()) {
    throw new Error(\`Missing required SHA-256 checksum file: \${safeChecksumPath}. Refusing to restore.\`);
  }

  const expectedHash = parseChecksumFile(
    fs.readFileSync(safeChecksumPath, 'utf8'),
    path.basename(safeBackupPath),
  );
  const actualHash = computeFileSha256(safeBackupPath);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  const actualBuf = Buffer.from(actualHash, 'hex');
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    throw new Error(
      \`SHA-256 checksum mismatch for "\${path.basename(safeBackupPath)}": expected \${expectedHash}, got \${actualHash}. Refusing to restore.\`,
    );
  }

  let verifyBackupDb = null;
  try {
    verifyBackupDb = new DatabaseSync(safeBackupPath, { readOnly: true });
    const integrity = verifyBackupDb.prepare('PRAGMA integrity_check;').all();
    verifyBackupDb.close();
    verifyBackupDb = null;
    if (
      integrity.length !== 1 ||
      String(integrity[0]?.integrity_check || '').toLowerCase() !== 'ok'
    ) {
      throw new Error('Backup SQLite file failed PRAGMA integrity_check. Refusing to restore.');
    }
  } catch (err) {
    if (verifyBackupDb) {
      try { verifyBackupDb.close(); } catch {}
    }
    throw err;
  }

  const targetDir = path.dirname(safeTargetPath);
  fs.mkdirSync(targetDir, { recursive: true });
  const token = \`\${process.pid}-\${crypto.randomBytes(6).toString('hex')}\`;
  const stagedPath = path.join(targetDir, \`.restore-\${token}.tmp.sqlite\`);
  const preRestorePath = \`\${safeTargetPath}.pre-restore.bak\`;
  const preRestoreTmp = path.join(targetDir, \`.pre-restore-\${token}.tmp.bak\`);

  let previousDb = null;
  let restoredDb = null;
  let createdPreRestoreBackup = false;
  try {
    fs.copyFileSync(safeBackupPath, stagedPath);
    const stagedHash = computeFileSha256(stagedPath);
    if (stagedHash !== expectedHash) {
      throw new Error('Staged backup copy checksum verification failed. Refusing to restore.');
    }

    if (fs.existsSync(safeTargetPath) && fs.statSync(safeTargetPath).isFile()) {
      let vacuumBackedUp = false;
      try {
        previousDb = new DatabaseSync(safeTargetPath);
        previousDb.exec('PRAGMA busy_timeout = 5000;');
        previousDb.prepare('VACUUM INTO ?').run(preRestoreTmp);
        previousDb.close();
        previousDb = null;
        vacuumBackedUp = true;
      } catch {
        if (previousDb) {
          try { previousDb.close(); } catch {}
          previousDb = null;
        }
        try { fs.rmSync(preRestoreTmp, { force: true }); } catch {}
      }
      if (!vacuumBackedUp) {
        fs.copyFileSync(safeTargetPath, preRestoreTmp);
      }
      fs.renameSync(preRestoreTmp, preRestorePath);
      createdPreRestoreBackup = true;
    }

    fs.renameSync(stagedPath, safeTargetPath);
    fs.rmSync(\`\${safeTargetPath}-wal\`, { force: true });
    fs.rmSync(\`\${safeTargetPath}-shm\`, { force: true });

    restoredDb = new DatabaseSync(safeTargetPath, { readOnly: true });
    const postCheck = restoredDb.prepare('PRAGMA quick_check;').get();
    restoredDb.close();
    restoredDb = null;
    if (!postCheck || String(postCheck.quick_check).toLowerCase() !== 'ok') {
      throw new Error('Restored SQLite database failed post-restore PRAGMA quick_check.');
    }

    return {
      ok: true,
      restoredFrom: safeBackupPath,
      targetDb: safeTargetPath,
      preRestoreBackup: createdPreRestoreBackup ? preRestorePath : null,
      sha256: actualHash,
    };
  } catch (err) {
    if (previousDb) {
      try { previousDb.close(); } catch {}
    }
    if (restoredDb) {
      try { restoredDb.close(); } catch {}
    }
    try { fs.rmSync(stagedPath, { force: true }); } catch {}
    try { fs.rmSync(preRestoreTmp, { force: true }); } catch {}
    throw err;
  }
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
})();
if (isMain) {
  try {
    const cli = parseCliArgs(process.argv.slice(2));
    const result = runRestore({ from: cli.from, dbPath: cli.dbPath });
    if (cli.json) {
      console.log(JSON.stringify(result));
    } else {
      console.log(\`Restored database: \${result.targetDb}\`);
      console.log(\`Verified SHA-256: \${result.sha256}\`);
      if (result.preRestoreBackup) {
        console.log(\`Previous DB saved to: \${result.preRestoreBackup}\`);
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(\`Restore failed: \${message}\`);
    process.exit(1);
  }
}
`;
}

export function generateFullStackBundle(rawProject: Project): Record<string, string> {
  const project = normalizeProjectForGeneration(rawProject);
  const deterministicUpdatedAt = resolveDeterministicTimestamp(project);
  const hasSeo = hasEcommerceProductCatalog(project);
  const base = generateAppFiles(project, { productSeo: hasSeo }).files;
  if (hasSeo) {
    base['server/seo.mjs'] = generateStoreSeoModule(project);
    base['.env.example'] += '\n# Public origin for product canonical URLs and sitemap\nSITE_URL=\n';
  }
  base['server/security.mjs'] = buildServerSecurityModule();
  base['.env.example'] += '\n# Production storefront security & structured logging\nSTORE_ADMIN_EMAIL=\nSTORE_ADMIN_PASSWORD=\n# NODE_ENV=production\n# STOREFRONT_ORIGIN=https://shop.example\n# TRUST_PROXY_LOOPBACK=false\n# LOG_LEVEL=info\n';
  base['server/vnpay.mjs'] = generateVnpayPaymentModule();
  base['.env.example'] += '\n# VNPay Hosted Checkout (optional, VND stores only)\nVNPAY_TMN_CODE=\nVNPAY_HASH_SECRET=\nVNPAY_PAYMENT_URL=https://sandbox.vnpayment.vn/paymentv2/vpcpay.html\nVNPAY_RETURN_URL=http://127.0.0.1:4000/api/payments/vnpay/return\n';
  base['.gitignore'] = 'node_modules/\ndist/\n.env\n.env.*\n!.env.example\nserver/.server-secret\nserver/*.sqlite*\nbackups/\n';
  const hasEcommerceSupport = isEcommerceStorefrontProject(collectUsedTemplateIds(project));
  if (hasEcommerceSupport) {
    base['.env.example'] += '\n' + SUPPORT_CHAT_ENV_EXAMPLE;
    base['server/support-chat.mjs'] = emitSupportChatModule();
    Object.assign(base, emitSupportChatDocs(project));
  }

  try {
    const pkg = JSON.parse(base['package.json']);
    pkg.scripts = canonicalizeJsonValue({
      ...pkg.scripts,
      'dev:api': 'node server/index.mjs',
      migrate: 'node server/index.mjs --migrate-only',
      backup: 'node scripts/backup.mjs',
      restore: 'node scripts/restore.mjs',
      'start:fullstack': 'npm run build && node server/index.mjs',
    });
    pkg.dependencies = canonicalizeJsonValue({
      ...pkg.dependencies,
      fastify: '^5.2.1',
    });
    base['package.json'] = JSON.stringify(pkg, null, 2);
    const lock = JSON.parse(base['package-lock.json']);
    lock.packages[''].dependencies = pkg.dependencies;
    base['package-lock.json'] = JSON.stringify(lock, null, 2);
  } catch {
    // ignore
  }

  base['server/package.json'] = JSON.stringify(
    {
      name: `${project.id}-server`,
      version: '1.0.0',
      type: 'module',
      scripts: { start: 'node index.mjs', migrate: 'node index.mjs --migrate-only' },
      dependencies: { fastify: '^5.2.1' },
    },
    null,
    2,
  );

  // Windows batch helpers (Section 15.1 & 15.4)
  base['start.bat'] = `@echo off\r\necho Starting Full-Stack Store...\r\nif not exist node_modules call npm install\r\nif not exist dist call npm run build\r\nnode server/index.mjs\r\n`;
  base['build.bat'] = `@echo off\r\necho Building ${project.name} Production Assets...\r\nif not exist node_modules call npm install\r\ncall npm run build\r\n`;
  base['backup.bat'] = `@echo off\r\nif not exist backups mkdir backups\r\nfor /f "tokens=1-3 delims=/ " %%a in ('date /t') do set dt=%%c-%%a-%%b\r\nif exist server\\app-data.sqlite copy /Y server\\app-data.sqlite "backups\\app-data-backup.sqlite"\r\ncopy /Y project.json "backups\\project-backup.json"\r\necho Backup completed in backups\\ directory.\r\n`;

  // Cross-platform SQLite backup & restore scripts with SHA-256 integrity verification
  base['scripts/backup.mjs'] = buildBackupScript();
  base['scripts/restore.mjs'] = buildRestoreScript();

  // Structured backend & database migration files (Section 11 & 15.1)
  base['backend/database/migrations/001_init.sql'] = `-- SQLite E-Commerce Schema Migration (001_init.sql)
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS records (
  collection_id TEXT NOT NULL,
  id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (collection_id, id)
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS carts (
  session_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (session_id, item_id)
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS flash_sales (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  product_id TEXT NOT NULL,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percent', 'fixed', 'fixed_price')),
  discount_value REAL NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  quota_total INTEGER NOT NULL CHECK (quota_total > 0),
  quota_used INTEGER NOT NULL DEFAULT 0 CHECK (quota_used >= 0 AND quota_used <= quota_total),
  max_per_order INTEGER CHECK (max_per_order IS NULL OR max_per_order > 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS flash_sale_allocations (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'committed', 'restored')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

  base['backend/src/services/pricing.mjs'] = `export function toMinorUnits(amount) {
  const num = Number(amount || 0);
  return Math.round((Number.isFinite(num) ? num : 0) * 100);
}

export function fromMinorUnits(minor) {
  return Math.round(Number(minor || 0)) / 100;
}
`;

  base['backend/src/middleware/auth.mjs'] = `// Authentication & RBAC middleware helpers re-exported by server/index.mjs
export const ROLES = { ADMIN: 'admin', CUSTOMER: 'user' };
`;

  base['backend/src/routes/commerce.mjs'] = `// Route table documentation for ${project.name}
export const COMMERCE_ENDPOINTS = [
  'GET /api/products',
  'GET /api/products/:id',
  'POST /api/admin/products',
  'PATCH /api/admin/products/:id',
  'DELETE /api/admin/products/:id',
  'GET /api/categories',
  'GET /api/cart',
  'POST /api/cart/items',
  'PATCH /api/cart/items/:id',
  'DELETE /api/cart/items/:id',
  'POST /api/checkout',
  'GET /api/orders/:id',
  'GET /api/admin/orders',
  'PATCH /api/admin/orders/:id/status',
  'POST /api/admin/orders/expire',
  'GET /api/admin/analytics',
  'GET /api/flash-sales',
  'GET /api/server-time',
  'GET /api/admin/flash-sales',
  'POST /api/admin/flash-sales',
  'PATCH /api/admin/flash-sales/:id',
  'DELETE /api/admin/flash-sales/:id',
  'POST /api/auth/login',
  'POST /api/auth/register',
  'POST /api/auth/logout',
  'GET /api/auth/me',${hasEcommerceSupport ? `
  'GET /api/policies',
  'GET /api/policies/:slug',
  'POST /api/support/tickets',
  'GET /api/support/tickets',
  'GET /api/support/tickets/:id',
  'POST /api/support/tickets/:id/messages',
  'GET /api/admin/support/tickets',
  'GET /api/admin/support/tickets/:id',
  'POST /api/admin/support/tickets/:id/messages',
  'PATCH /api/admin/support/tickets/:id/status',` : ''}
];
`;

  if (hasEcommerceSupport) {
    base['backend/database/migrations/002_support.sql'] = SUPPORT_MIGRATION_SQL;
    base['server/policies.json'] = buildPoliciesJson({
      ...project,
      updatedAt: deterministicUpdatedAt,
    });
    base['server/support.mjs'] = SUPPORT_BACKEND_MJS;
  }

  base['backend/database/migrations/003_order_lifecycle.sql'] = `-- SQLite Order Lifecycle & Atomic Restock Reconciliation Migration (003_order_lifecycle.sql)
CREATE TABLE IF NOT EXISTS order_lifecycle (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled', 'expired', 'refunded')),
  payment_method TEXT NOT NULL DEFAULT 'Cash on Delivery',
  items_snapshot_json TEXT NOT NULL DEFAULT '[]',
  expires_at TEXT,
  restocked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_order_lifecycle_status_expires
  ON order_lifecycle (status, expires_at);
`;

  base['frontend/README.md'] = `# Frontend Structure\n\nThe React + TypeScript + Vite frontend source is located in \`../src/\` and builds into \`../dist/\`.\n`;

  base['server/sales.mjs'] = GENERATED_SALES_SERVER_MJS;
  base['server/migrations.mjs'] = buildServerMigrationsModule();

  base['server/index.mjs'] = `import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import {
  REQUEST_ID_HEADER,
  resolveRequestId,
  buildFastifyLoggerOptions,
  checkDatabaseReadiness,
  isProductionEnv,
  resolveBodyLimit,
  loadAuthSecret,
  validateProductionCredentials,
  shouldBootstrapDemoAccounts,
  hashPassword,
  verifyPassword,
  createSessionManager,
  createRateLimiter,
  resolveRateLimitBucket,
  parseTrustedOrigins,
  evaluateOriginPolicy,
  buildSecurityHeaders,
  isSafeCollectionId,
  isSafeRecordId,
  validateRegisterInput,
  validateLoginInput,
  validateReviewInput,
  validateCheckoutInput,
  validateGenericRecordPayload,
  isOrderOwner,
  canReadCollectionPublicly,
  isDedicatedStoreCollection,
} from './security.mjs';

import { DatabaseSync } from 'node:sqlite';
import { runMigrations } from './migrations.mjs';
${hasSeo ? "import { registerStoreSeo } from './seo.mjs';" : ''}
import {
  VNPAY_EXPIRY_MS,
  createPendingVnpayPayment, ensurePaymentsSchema, getPendingVnpayCheckoutPayload,
  getPublicPaymentConfig, readVnpayConfig, registerVnpayRoutes, resolveCheckoutPaymentMethod,
} from './vnpay.mjs';
import { aggregateCheckoutItems, createSalesService, normalizeOrderStatus, registerSalesRoutes } from './sales.mjs';
${hasEcommerceSupport ? "import { createSupportChatService } from './support-chat.mjs';" : ''}
${hasEcommerceSupport ? "\nimport { registerSupportRoutes } from './support.mjs';" : ''}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..');
const envPath = path.join(appRoot, '.env');
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);
const migrateOnly = process.argv.includes('--migrate-only');
const migrationsDir = path.join(appRoot, 'backend', 'database', 'migrations');
const db = new DatabaseSync(path.join(__dirname, 'app-data.sqlite'));
let migrationResult;
try {
  migrationResult = runMigrations({ db, migrationsDir });
} catch (err) {
  try { db.close(); } catch {}
  throw err;
}
if (migrateOnly) {
  db.close();
  console.log(\`Migrations complete: applied=\${migrationResult.applied.length}, skipped=\${migrationResult.skipped.length}, total=\${migrationResult.totalApplied}\`);
  process.exit(0);
}

const projectFile = path.join(appRoot, 'project.json');
const paymentProject = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
const vnpayConfig = readVnpayConfig(process.env, paymentProject);
const distDir = path.join(appRoot, 'dist');
const secretFile = path.join(__dirname, '.server-secret');

function toMinorUnits(amount) {
  const n = Number(amount || 0);
  return Math.round((Number.isFinite(n) ? n : 0) * 100);
}

function fromMinorUnits(minor) {
  return Math.round(Number(minor || 0)) / 100;
}

const AUTH_SECRET = loadAuthSecret({ secretFile });
const app = Fastify({
  logger: buildFastifyLoggerOptions({ env: process.env }),
  requestIdHeader: false,
  genReqId: (req) => resolveRequestId(req.headers?.[REQUEST_ID_HEADER]),
  bodyLimit: resolveBodyLimit(),
  trustProxy: process.env.TRUST_PROXY_LOOPBACK === 'true' ? 'loopback' : false,
});

const sessionManager = createSessionManager({ db, secret: AUTH_SECRET });
const rateLimiter = createRateLimiter();
const trustedOrigins = parseTrustedOrigins();
const signToken = user => sessionManager.issueToken(user);
function verifyToken(header) {
  const user = sessionManager.authenticate(header);
  return user && isProductionEnv() && String(user.id).startsWith('usr_demo_') ? null : user;
}

app.setErrorHandler((error, req, reply) => {
  reply.header(REQUEST_ID_HEADER, req.id);
  const status = error.statusCode >= 400 ? error.statusCode : 500;
  if (status >= 500) {
    req.log.error({ err: error, statusCode: status }, 'request failed');
  }
  const message = status === 413 ? 'Payload too large.' : status >= 500 ? 'Internal server error.' : 'Invalid request.';
  return reply.status(status).send({ ok: false, error: message });
});

function listCol(colId) {
  return db.prepare('SELECT payload_json FROM records WHERE collection_id = ? ORDER BY updated_at DESC').all(colId).map((r) => JSON.parse(r.payload_json));
}

function getColItem(colId, id) {
  const row = db.prepare('SELECT payload_json FROM records WHERE collection_id = ? AND id = ?').get(colId, String(id));
  return row ? JSON.parse(row.payload_json) : null;
}

function upsertCol(colId, id, payload) {
  db.prepare(\`
    INSERT INTO records (collection_id, id, payload_json, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(collection_id, id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at
  \`).run(colId, String(id), JSON.stringify({ ...payload, id: String(id) }), new Date().toISOString());
}

function logAudit(actorEmail, action, targetId) {
  db.prepare('INSERT INTO audit_logs (id, actor_email, action, target_id, created_at) VALUES (?, ?, ?, ?, ?)').run(
    'aud_' + Date.now().toString(36) + '_' + crypto.randomBytes(2).toString('hex'),
    String(actorEmail || 'system'),
    String(action),
    String(targetId),
    new Date().toISOString(),
  );
}

function seedFromProject() {
  if (fs.existsSync(projectFile)) {
    const project = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
    const existingCount = db.prepare('SELECT COUNT(*) AS cnt FROM records').get().cnt;
    if (Number(existingCount) === 0 && Array.isArray(project.collections)) {
      for (const col of project.collections) {
        for (const row of col.seedData || []) {
          const id = String(row.id || 'rec_' + crypto.randomBytes(4).toString('hex'));
          upsertCol(col.id, id, { ...row, id });
        }
      }
    }
  }

  const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin' AND substr(id, 1, 9) != 'usr_demo_'").get();
  const prodCreds = validateProductionCredentials({
    env: process.env,
    hasExistingAdmin: Boolean(existingAdmin),
  });
  if (prodCreds.shouldProvisionAdmin) {
    const existing = db.prepare('SELECT id, role FROM users WHERE email = ?').get(prodCreds.adminEmail);
    if (existing && existing.role !== 'admin') {
      throw new Error('STORE_ADMIN_EMAIL is already registered as a customer.');
    }
    if (existing && isProductionEnv() && String(existing.id).startsWith('usr_demo_')) {
      throw new Error('Provision production with an admin email distinct from demo accounts.');
    }
    if (!existing) {
      const { salt, hash } = hashPassword(prodCreds.adminPassword);
      db.prepare('INSERT INTO users (id, name, email, role, salt, hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        'usr_admin_' + crypto.randomBytes(8).toString('hex'),
        'Store Admin',
        prodCreds.adminEmail,
        'admin',
        salt,
        hash,
        new Date().toISOString(),
      );
    }
  }

  if (shouldBootstrapDemoAccounts(process.env) && fs.existsSync(projectFile)) {
    const project = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
    for (const page of project.pages || []) {
      for (const comp of Object.values(page.components || {})) {
        if (comp.templateId === 'auth.login_form' && comp.props?.enableDemoAccount !== false && comp.props?.demoEmail && comp.props?.demoPassword) {
          const email = String(comp.props.demoEmail).trim().toLowerCase();
          if (!db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
            const { salt, hash } = hashPassword(String(comp.props.demoPassword));
            db.prepare('INSERT INTO users (id, name, email, role, salt, hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
              'usr_demo_' + crypto.randomBytes(3).toString('hex'),
              String(comp.props.demoName || 'Demo User'),
              email,
              String(comp.props.demoRole || 'user'),
              salt,
              hash,
              new Date().toISOString(),
            );
          }
        }
      }
    }
  }
}

seedFromProject();

function requireAdmin(req, reply) {
  const user = verifyToken(req.headers.authorization);
  if (!user) { reply.status(401).send({ ok: false, error: 'Authentication required.' }); return null; }
  if (user.role !== 'admin') { reply.status(403).send({ ok: false, error: 'Admin role required.' }); return null; }
  return user;
}

const salesService = createSalesService({
  db,
  getProduct: (id) => getColItem('products', id),
  listProducts: () => listCol('products'),
  upsertProduct: (id, payload) => upsertCol('products', id, payload),
  getOrder: (id) => getColItem('orders', id),
  upsertOrder: (id, payload) => upsertCol('orders', id, payload),
  logAudit,
});
app.addHook('onRequest', async (req, reply) => {
  reply.header(REQUEST_ID_HEADER, req.id);
  const isSensitive = req.url.startsWith('/api/');
  if (/^\\/(?:api|admin|account|cart)(?:\\/|$)/.test(req.url)) reply.header('X-Robots-Tag', 'noindex');
  const secHeaders = buildSecurityHeaders({
    isHttps: req.protocol === 'https',
    isSensitiveApi: isSensitive,
  });
  for (const [key, val] of Object.entries(secHeaders)) {
    reply.header(key, val);
  }

  const originEval = evaluateOriginPolicy({
    method: req.method,
    headers: req.headers,
    protocol: req.protocol,
    trustedOrigins,
  });

  if (!originEval.allowed) {
    return reply.status(originEval.status || 403).send({ ok: false, error: 'Origin not allowed.' });
  }

  if (originEval.corsOrigin) {
    reply.header('Access-Control-Allow-Origin', originEval.corsOrigin);
    reply.header('Vary', 'Origin');
    reply.header('Access-Control-Allow-Credentials', 'true');
    reply.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Cart-Session, Idempotency-Key, X-Request-Id');
    reply.header('Access-Control-Expose-Headers', 'X-Request-Id');
    reply.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  }

  if (originEval.preflight) {
    return reply.status(originEval.status || 204).send();
  }

  const rateBucket = resolveRateLimitBucket(req.method, req.url, process.env);
  if (rateBucket) {
    const ip = req.ip || req.socket?.remoteAddress || '127.0.0.1';
    const check = rateLimiter.check(ip, rateBucket.bucket, rateBucket.rule);
    if (!check.allowed) {
      reply.header('Retry-After', String(check.retryAfterSeconds));
      return reply.status(429).send({ ok: false, error: 'Too many requests. Please try again later.' });
    }
  }
});

app.addHook('onSend', async (req, reply, payload) => {
  reply.header(REQUEST_ID_HEADER, req.id);
  return payload;
});

registerSalesRoutes(app, { salesService, requireAdmin });
ensurePaymentsSchema(db);
registerVnpayRoutes(app, { db, distDir, getVnpayConfig: () => vnpayConfig, getColItem, upsertCol, logAudit, salesService });

app.get('/api/health', async () => ({ ok: true, service: 'templateforge-fullstack-store' }));
app.get('/api/health/ready', async (_req, reply) => {
  const readiness = checkDatabaseReadiness(db);
  return reply.status(readiness.statusCode).send(readiness.body);
});
${hasEcommerceSupport ? `
const supportChat = createSupportChatService({ docsDir: path.join(__dirname, 'support-docs') });
app.post('/api/support-chat', { bodyLimit: 8192 }, async (req, reply) => {
  const { httpStatus, result } = await supportChat.handleQuestion(req.body?.question, { clientId: req.ip });
  return reply.status(httpStatus).send(result);
});
` : ''}

app.get('/api/bootstrap', async (req) => {
  const user = verifyToken(req.headers.authorization);
  const orders = listCol('orders');
  const flashSales = salesService.getPublicOffers();
  return {
    user: user ? { id: user.id, name: user.name, email: user.email, role: user.role } : null,
    serverTime: flashSales.serverTime,
    flashSales,
    paymentConfig: getPublicPaymentConfig(vnpayConfig),
    collections: {
      products: listCol('products'),
      coupons: listCol('coupons'),
      reviews: listCol('reviews'),
      orders: user?.role === 'admin' ? orders : user ? orders.filter((o) => isOrderOwner(o, user)) : [],
    },
  };
});

// Authentication endpoints
app.post('/api/auth/register', async (req, reply) => {
  const validation = validateRegisterInput(req.body);
  if (!validation.ok) {
    return reply.status(400).send({ ok: false, error: validation.error });
  }
  const { name, email, password } = validation.value;
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
    return reply.status(409).send({ ok: false, error: 'Email already registered.' });
  }
  const { salt, hash } = hashPassword(password);
  const user = { id: 'usr_' + crypto.randomUUID(), name, email, role: 'user', createdAt: new Date().toISOString() };
  db.prepare('INSERT INTO users (id, name, email, role, salt, hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(user.id, user.name, user.email, user.role, salt, hash, user.createdAt);
  return { ok: true, user, token: signToken(user) };
});

app.post('/api/auth/login', async (req, reply) => {
  const validation = validateLoginInput(req.body);
  if (!validation.ok) {
    return reply.status(400).send({ ok: false, error: validation.error });
  }
  const { email, password } = validation.value;
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!row || (isProductionEnv() && String(row.id).startsWith('usr_demo_'))) return reply.status(401).send({ ok: false, error: 'Invalid credentials.' });
  if (!verifyPassword(password, row.salt, row.hash)) {
    return reply.status(401).send({ ok: false, error: 'Invalid credentials.' });
  }
  const user = { id: row.id, name: row.name, email: row.email, role: row.role, createdAt: row.created_at };
  return { ok: true, user, token: signToken(user) };
});

app.post('/api/auth/logout', async (req) => {
  sessionManager.revoke(req.headers.authorization);
  return { ok: true };
});

app.get('/api/auth/me', async (req, reply) => {
  const u = verifyToken(req.headers.authorization);
  if (!u) return reply.status(401).send({ ok: false, error: 'Not signed in.' });
  return { ok: true, user: u };
});

// Product & Category endpoints
app.get('/api/products', async (req) => {
  const q = String(req.query?.search || '').trim().toLowerCase();
  const cat = String(req.query?.category || '').trim();
  let products = listCol('products');
  if (cat && cat !== 'All') products = products.filter((p) => String(p.category || '') === cat);
  if (q) products = products.filter((p) => String(p.name || p.title || '').toLowerCase().includes(q) || String(p.description || '').toLowerCase().includes(q));
  return { products };
});

app.get('/api/products/:id', async (req, reply) => {
  const prod = getColItem('products', req.params.id);
  if (!prod) return reply.status(404).send({ ok: false, error: 'Product not found.' });
  return { ok: true, product: prod };
});

app.get('/api/categories', async () => {
  const products = listCol('products');
  const categories = Array.from(new Set(products.map((p) => String(p.category || 'General')))).map((name, idx) => ({
    id: 'cat_' + (idx + 1),
    name,
  }));
  return { categories };
});

async function handleCreateProduct(req, reply) {
  const admin = requireAdmin(req, reply);
  if (!admin) return;
  const body = req.body || {};
  const id = String(body.id || 'prod_' + Date.now().toString(36));
  const product = {
    ...body,
    id,
    price: fromMinorUnits(toMinorUnits(body.price || 0)),
    stock: Math.max(0, Math.floor(Number(body.stock ?? body.quantity ?? 0))),
  };
  upsertCol('products', id, product);
  logAudit(admin.email, 'CREATE_PRODUCT', id);
  return { ok: true, id, product };
}

app.post('/api/products', handleCreateProduct);
app.post('/api/admin/products', handleCreateProduct);

app.patch('/api/admin/products/:id', async (req, reply) => {
  const admin = requireAdmin(req, reply);
  if (!admin) return;
  const existing = getColItem('products', req.params.id);
  if (!existing) return reply.status(404).send({ ok: false, error: 'Product not found.' });
  const body = req.body || {};
  const updated = {
    ...existing,
    ...body,
    id: existing.id,
    price: body.price !== undefined ? fromMinorUnits(toMinorUnits(body.price)) : existing.price,
    stock: body.stock !== undefined ? Math.max(0, Math.floor(Number(body.stock))) : existing.stock,
  };
  upsertCol('products', existing.id, updated);
  logAudit(admin.email, 'UPDATE_PRODUCT', existing.id);
  return { ok: true, product: updated };
});

app.delete('/api/admin/products/:id', async (req, reply) => {
  const admin = requireAdmin(req, reply);
  if (!admin) return;
  db.prepare('DELETE FROM records WHERE collection_id = ? AND id = ?').run('products', String(req.params.id));
  logAudit(admin.email, 'DELETE_PRODUCT', req.params.id);
  return { ok: true };
});

// Cart endpoints (Section 12)
function getSessionId(req) {
  const u = verifyToken(req.headers.authorization);
  if (u?.id) return 'usr_' + u.id;
  return String(req.headers['x-cart-session'] || 'default_guest_session');
}

function buildCartResponse(sessionId) {
  const rows = db.prepare('SELECT * FROM carts WHERE session_id = ? ORDER BY updated_at ASC').all(sessionId);
  const products = listCol('products');
  const nowMs = salesService.now();
  let subtotalMinor = 0;
  const items = [];
  for (const r of rows) {
    const prod = products.find((p) => String(p.id) === String(r.product_id));
    if (!prod) continue;
    const baseUnitMinor = toMinorUnits(prod.price);
    const preview = salesService.previewItemPrice(r.product_id, baseUnitMinor, Number(r.quantity), nowMs);
    const unitMinor = preview.unitPriceMinor;
    subtotalMinor += unitMinor * Number(r.quantity);
    items.push({
      id: r.item_id,
      productId: r.product_id,
      title: String(prod.name || prod.title || 'Product'),
      price: fromMinorUnits(unitMinor),
      originalPrice: fromMinorUnits(baseUnitMinor),
      flashSaleId: preview.offer ? preview.offer.id : null,
      quantity: Number(r.quantity),
    });
  }
  return {
    items,
    itemCount: items.reduce((s, i) => s + i.quantity, 0),
    subtotal: fromMinorUnits(subtotalMinor),
  };
}

app.get('/api/cart', async (req) => buildCartResponse(getSessionId(req)));

app.post('/api/cart/items', async (req, reply) => {
  const sessionId = getSessionId(req);
  const { productId, quantity = 1 } = req.body || {};
  const prod = getColItem('products', productId);
  if (!prod) return reply.status(404).send({ ok: false, error: 'Product not found.' });
  const qty = Math.max(1, Math.floor(Number(quantity)));
  const stock = Number(prod.stock ?? prod.quantity ?? 0);
  const existing = db.prepare('SELECT * FROM carts WHERE session_id = ? AND product_id = ?').get(sessionId, String(productId));
  const desired = (existing ? Number(existing.quantity) : 0) + qty;
  if (desired > stock) return reply.status(409).send({ ok: false, error: 'Insufficient stock.' });
  const itemId = existing ? existing.item_id : 'ci_' + String(productId);
  db.prepare(\`
    INSERT INTO carts (session_id, item_id, product_id, quantity, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(session_id, item_id) DO UPDATE SET quantity = excluded.quantity, updated_at = excluded.updated_at
  \`).run(sessionId, itemId, String(productId), desired, new Date().toISOString());
  return { ok: true, cart: buildCartResponse(sessionId) };
});

app.patch('/api/cart/items/:id', async (req, reply) => {
  const sessionId = getSessionId(req);
  const itemId = String(req.params.id);
  const qty = Math.floor(Number(req.body?.quantity ?? 1));
  if (qty <= 0) {
    db.prepare('DELETE FROM carts WHERE session_id = ? AND (item_id = ? OR product_id = ?)').run(sessionId, itemId, itemId);
    return { ok: true, cart: buildCartResponse(sessionId) };
  }
  const row = db.prepare('SELECT * FROM carts WHERE session_id = ? AND (item_id = ? OR product_id = ?)').get(sessionId, itemId, itemId);
  if (!row) return reply.status(404).send({ ok: false, error: 'Cart item not found.' });
  const prod = getColItem('products', row.product_id);
  const stock = prod ? Number(prod.stock ?? prod.quantity ?? 0) : qty;
  if (qty > stock) return reply.status(409).send({ ok: false, error: 'Insufficient stock.' });
  db.prepare('UPDATE carts SET quantity = ?, updated_at = ? WHERE session_id = ? AND item_id = ?').run(qty, new Date().toISOString(), sessionId, row.item_id);
  return { ok: true, cart: buildCartResponse(sessionId) };
});

app.delete('/api/cart/items/:id', async (req) => {
  const sessionId = getSessionId(req);
  const itemId = String(req.params.id);
  db.prepare('DELETE FROM carts WHERE session_id = ? AND (item_id = ? OR product_id = ?)').run(sessionId, itemId, itemId);
  return { ok: true, cart: buildCartResponse(sessionId) };
});

app.get('/api/coupons', async () => ({ coupons: listCol('coupons') }));
app.post('/api/coupons', async (req, reply) => {
  const admin = requireAdmin(req, reply);
  if (!admin) return;
  const body = req.body || {};
  const id = String(body.id || 'cpn_' + Date.now().toString(36));
  upsertCol('coupons', id, { ...body, code: String(body.code || '').toUpperCase(), value: Number(body.value || 0), minOrder: Number(body.minOrder || 0), active: body.active !== false, id });
  logAudit(admin.email, 'CREATE_COUPON', id);
  return { ok: true, id };
});

app.get('/api/reviews', async () => ({ reviews: listCol('reviews') }));
app.post('/api/reviews', async (req, reply) => {
  const user = verifyToken(req.headers.authorization);
  if (!user) {
    return reply.status(401).send({ ok: false, error: 'Authentication required.' });
  }
  const validation = validateReviewInput(req.body);
  if (!validation.ok) {
    return reply.status(400).send({ ok: false, error: validation.error });
  }
  const { productId, rating, comment } = validation.value;
  const prod = getColItem('products', productId);
  if (!prod) {
    return reply.status(404).send({ ok: false, error: 'Product not found.' });
  }
  const id = 'rev_' + Date.now().toString(36) + '_' + crypto.randomBytes(2).toString('hex');
  const rec = {
    id,
    productId,
    rating,
    comment,
    author: user.name,
    createdAt: new Date().toISOString().slice(0, 10),
  };
  upsertCol('reviews', id, rec);
  return { ok: true, review: rec };
});

// Orders & Server-Authoritative Checkout (Section 10, 11, 12)
async function handleCheckout(req, reply) {
  const validated = validateCheckoutInput(req.body);
  if (!validated.ok) return reply.status(400).send({ ok: false, error: validated.error });
  const body = validated.value;
  const owner = verifyToken(req.headers.authorization);
  const paymentSpec = resolveCheckoutPaymentMethod(body.paymentMethod, vnpayConfig);
  if (!paymentSpec.ok) return reply.status(paymentSpec.statusCode).send({ ok: false, error: paymentSpec.error });
  const rawKey = String(body.idempotencyKey || req.headers['idempotency-key'] || '').trim();
  if (rawKey.length > 128) return reply.status(400).send({ ok: false, error: 'Invalid idempotency key.' });
  const identity = owner?.id ?? [body.customerName, body.customerEmail, body.shippingAddress];
  const idempKey = rawKey ? crypto.createHash('sha256').update(JSON.stringify([identity, rawKey])).digest('hex') : '';
  const sessionId = getSessionId(req);

  let inTx = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    inTx = true;

    if (idempKey) {
      const existingKey = db.prepare('SELECT order_id FROM idempotency_keys WHERE key = ?').get(idempKey);
      if (existingKey) {
        const existingOrder = getColItem('orders', existingKey.order_id);
        if (existingOrder) {
          db.exec('ROLLBACK');
          inTx = false;
          const payment = existingOrder.paymentMethod === 'VNPay' ? getPendingVnpayCheckoutPayload({ db, vnpayConfig, orderId: existingOrder.id, clientIp: req.ip }) : null;
          return { ok: true, order: existingOrder, duplicate: true, ...payment };
        }
      }
    }

    let rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
      const serverCart = buildCartResponse(sessionId);
      rawItems = serverCart.items;
    }
    const agg = aggregateCheckoutItems(rawItems);
    if (!agg.ok) {
      db.exec('ROLLBACK');
      inTx = false;
      return reply.status(agg.status || 400).send({ ok: false, error: agg.error });
    }
    if (!body.customerName || !String(body.customerEmail || '').includes('@') || !body.shippingAddress) {
      db.exec('ROLLBACK');
      inTx = false;
      return reply.status(400).send({ ok: false, error: 'Customer name, valid email, and shipping address required.' });
    }

    const nowMs = salesService.now();
    const products = listCol('products');
    let subtotalMinor = 0;
    let flashSaleDiscountMinor = 0;
    const verified = [];

    for (const item of agg.items) {
      const prod = products.find((p) => String(p.id) === String(item.productId));
      const qty = item.quantity;
      if (!prod) {
        db.exec('ROLLBACK');
        inTx = false;
        return reply.status(404).send({ ok: false, error: \`Product \${item.productId} not found.\` });
      }
      const stock = Number(prod.stock ?? prod.quantity ?? 0);
      if (stock < qty) {
        db.exec('ROLLBACK');
        inTx = false;
        return reply.status(409).send({ ok: false, error: \`Insufficient stock for \${prod.name || prod.title || prod.id}.\` });
      }
      const baseUnitPriceMinor = toMinorUnits(prod.price);
      const offerRes = salesService.resolveOfferForCheckout(item.productId, baseUnitPriceMinor, qty, {
        requestedSaleId: item.flashSaleId,
        nowMs,
        productName: String(prod.name || prod.title || item.productId),
      });
      if (!offerRes.ok) {
        db.exec('ROLLBACK');
        inTx = false;
        return reply.status(offerRes.status || 409).send({ ok: false, error: offerRes.error });
      }
      const unitPriceMinor = offerRes.unitPriceMinor;
      subtotalMinor += unitPriceMinor * qty;
      flashSaleDiscountMinor += offerRes.discountMinor * qty;
      verified.push({
        prod,
        qty,
        baseUnitPrice: fromMinorUnits(baseUnitPriceMinor),
        unitPrice: fromMinorUnits(unitPriceMinor),
        flashSaleId: offerRes.offer ? offerRes.offer.id : null,
        flashSaleDiscount: fromMinorUnits(offerRes.discountMinor * qty),
        stockField: 'stock' in prod ? 'stock' : 'quantity',
        remaining: stock - qty,
      });
    }

    let discountMinor = 0;
    let couponCode = '';
    if (body.couponCode) {
      const code = String(body.couponCode).trim().toUpperCase();
      const coupon = listCol('coupons').find((c) => String(c.code || '').toUpperCase() === code && c.active !== false);
      if (coupon && subtotalMinor >= toMinorUnits(coupon.minOrder || 0)) {
        couponCode = code;
        discountMinor = String(coupon.type || 'percent') === 'fixed'
          ? Math.min(subtotalMinor, toMinorUnits(coupon.value || 0))
          : Math.min(subtotalMinor, Math.round((subtotalMinor * Number(coupon.value || 0)) / 100));
      }
    }
    const afterMinor = Math.max(0, subtotalMinor - discountMinor);
    const shippingMinor = afterMinor >= toMinorUnits(100) ? 0 : toMinorUnits(10);
    const taxMinor = Math.round(afterMinor * 0.08);
    const unroundedTotal = afterMinor + shippingMinor + taxMinor;
    const totalMinor = vnpayConfig.currency === 'VND' ? Math.round(unroundedTotal / 100) * 100 : unroundedTotal;
    const { paymentMethod, initialStatus } = paymentSpec;

    const id = 'ord_' + Date.now().toString(36) + '_' + crypto.randomBytes(2).toString('hex');
    const flashSaleAllocations = [];
    for (const v of verified) {
      if (v.flashSaleId) {
        const alloc = salesService.consumeQuotaInTx({
          orderId: id,
          saleId: v.flashSaleId,
          productId: String(v.prod.id),
          quantity: v.qty,
          allocationStatus: paymentSpec.isVnpay ? 'pending' : 'committed',
          nowMs,
        });
        if (!alloc.ok) {
          db.exec('ROLLBACK');
          inTx = false;
          return reply.status(alloc.status || 409).send({ ok: false, error: alloc.error });
        }
        flashSaleAllocations.push({
          allocationId: alloc.allocationId,
          saleId: v.flashSaleId,
          productId: String(v.prod.id),
          quantity: v.qty,
          status: alloc.status,
        });
      }
    }

    for (const v of verified) {
      upsertCol('products', String(v.prod.id), { ...v.prod, [v.stockField]: v.remaining });
    }
    const pendingExpiryEnv = Number(process.env.ORDER_PENDING_EXPIRY_MS);
    const defaultPendingExpiryMs = Number.isInteger(pendingExpiryEnv) && pendingExpiryEnv > 0 ? pendingExpiryEnv : null;
    const expiresAt = paymentSpec.isVnpay
      ? new Date(nowMs + (defaultPendingExpiryMs || VNPAY_EXPIRY_MS)).toISOString()
      : defaultPendingExpiryMs
        ? new Date(nowMs + defaultPendingExpiryMs).toISOString()
        : null;
    const itemsSnapshot = verified.map((v) => ({
      productId: String(v.prod.id),
      quantity: Number(v.qty),
      stockField: v.stockField === 'quantity' ? 'quantity' : 'stock',
    }));
    const order = {
      id,
      orderNumber: 'ORD-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      userId: owner?.id ?? null,
      customerName: body.customerName,
      customerEmail: String(body.customerEmail).trim().toLowerCase(),
      shippingAddress: String(body.shippingAddress).trim(),
      paymentMethod,
      itemsSummary: verified.map((v) => \`\${v.qty}x \${v.prod.name || v.prod.title}\`).join(', '),
      itemsJson: JSON.stringify(
        verified.map((v) => ({
          productId: String(v.prod.id),
          productName: String(v.prod.name || v.prod.title),
          baseUnitPrice: v.baseUnitPrice,
          unitPrice: v.unitPrice,
          flashSaleId: v.flashSaleId,
          flashSaleDiscount: v.flashSaleDiscount,
          discount: fromMinorUnits(discountMinor),
          quantity: v.qty,
        })),
      ),
      couponCode,
      flashSaleDiscount: fromMinorUnits(flashSaleDiscountMinor),
      flashSaleAllocations,
      subtotal: fromMinorUnits(subtotalMinor),
      discount: fromMinorUnits(discountMinor),
      shipping: fromMinorUnits(shippingMinor),
      tax: fromMinorUnits(taxMinor),
      total: fromMinorUnits(totalMinor),
      status: initialStatus,
      expiresAt,
      restockedAt: null,
      createdAt: new Date(nowMs).toISOString().slice(0, 10),
    };
    const pendingPayment = paymentSpec.isVnpay
      ? createPendingVnpayPayment({ db, vnpayConfig, order, verifiedItems: verified, clientIp: req.ip })
      : null;
    if (pendingPayment) {
      order.paymentStatus = 'Pending';
      order.paymentTxnRef = pendingPayment.payment.txnRef;
    }
    salesService.registerOrderLifecycleInTx({
      orderId: id,
      status: initialStatus,
      paymentMethod,
      itemsSnapshot,
      expiresAt,
      nowMs,
    });
    upsertCol('orders', id, order);
    if (idempKey) {
      db.prepare('INSERT INTO idempotency_keys (key, order_id, created_at) VALUES (?, ?, ?)').run(idempKey, id, new Date(nowMs).toISOString());
    }
    db.prepare('DELETE FROM carts WHERE session_id = ?').run(sessionId);
    db.exec('COMMIT');
    inTx = false;
    return { ok: true, order, ...pendingPayment };
  } catch (err) {
    if (inTx) {
      try { db.exec('ROLLBACK'); } catch {}
    }
    return reply.status(500).send({ ok: false, error: 'Order failed.' });
  }
}

app.post('/api/orders', handleCheckout);
app.post('/api/checkout', handleCheckout);

app.get('/api/orders/:id', async (req, reply) => {
  const user = verifyToken(req.headers.authorization);
  if (!user) return reply.status(401).send({ ok: false, error: 'Authentication required.' });
  const ord = getColItem('orders', req.params.id);
  if (!ord) return reply.status(404).send({ ok: false, error: 'Order not found.' });
  if (!isOrderOwner(ord, user)) {
    return reply.status(403).send({ ok: false, error: 'Access denied.' });
  }
  return { ok: true, order: ord };
});

app.get('/api/orders', async (req, reply) => {
  const u = verifyToken(req.headers.authorization);
  if (!u) return reply.status(401).send({ ok: false, error: 'Authentication required.' });
  const all = listCol('orders');
  return { orders: u.role === 'admin' ? all : all.filter((o) => isOrderOwner(o, u)) };
});

app.get('/api/admin/orders', async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  return { orders: listCol('orders') };
});

async function handleUpdateOrderStatus(req, reply) {
  const admin = requireAdmin(req, reply);
  if (!admin) return;
  const { id } = req.params;
  const { status } = req.body || {};
  if (!status || !normalizeOrderStatus(status)) {
    return reply.status(400).send({ ok: false, error: 'Invalid order status.' });
  }
  const res = salesService.transitionOrderStatus({
    orderId: String(id),
    toStatus: String(status),
    actor: admin.email,
  });
  if (!res.ok) {
    return reply.status(res.status || 409).send({
      ok: false,
      ...(res.code ? { code: res.code } : {}),
      error: res.error,
      ...(res.from !== undefined ? { from: res.from } : {}),
      ...(res.to !== undefined ? { to: res.to } : {}),
      ...(res.allowed !== undefined ? { allowed: res.allowed } : {}),
    });
  }
  return { ok: true, order: res.order, restocked: res.restocked };
}

app.patch('/api/orders/:id/status', handleUpdateOrderStatus);
app.patch('/api/admin/orders/:id/status', handleUpdateOrderStatus);

app.post('/api/admin/orders/expire', async (req, reply) => {
  const admin = requireAdmin(req, reply);
  if (!admin) return;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const nowMs = body.now !== undefined ? Date.parse(String(body.now)) : salesService.now();
  if (!Number.isFinite(nowMs)) {
    return reply.status(400).send({ ok: false, error: 'Invalid expiry timestamp.' });
  }
  if (body.orderId !== undefined && body.orderId !== null && String(body.orderId).trim() !== '') {
    const res = salesService.transitionOrderStatus({
      orderId: String(body.orderId).trim(),
      toStatus: 'expired',
      actor: admin.email,
      auditAction: 'EXPIRE_ORDER',
      nowMs,
    });
    if (!res.ok) {
      return reply.status(res.status || 409).send({
        ok: false,
        ...(res.code ? { code: res.code } : {}),
        error: res.error,
        ...(res.from !== undefined ? { from: res.from } : {}),
        ...(res.to !== undefined ? { to: res.to } : {}),
        ...(res.allowed !== undefined ? { allowed: res.allowed } : {}),
      });
    }
    return { ok: true, order: res.order, restocked: res.restocked };
  }
  const sweep = salesService.sweepExpiredOrders({ nowMs, actor: admin.email });
  return { ok: true, ...sweep };
});

app.get('/api/admin/analytics', async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const orders = listCol('orders');
  const products = listCol('products');
  let actualMinor = 0;
  let pendingMinor = 0;
  let paidOrders = 0;
  let pendingOrders = 0;
  let cancelledOrders = 0;
  for (const o of orders) {
    const st = String(o.status || 'Paid').toLowerCase();
    const tMinor = toMinorUnits(o.total);
    if (st === 'cancelled' || st === 'refunded' || st === 'expired') cancelledOrders += 1;
    else if (st === 'pending') { pendingOrders += 1; pendingMinor += tMinor; }
    else { paidOrders += 1; actualMinor += tMinor; }
  }
  return {
    ok: true,
    analytics: {
      totalRevenue: fromMinorUnits(actualMinor),
      pendingRevenue: fromMinorUnits(pendingMinor),
      estimatedProfit: fromMinorUnits(Math.round(actualMinor * 0.35)),
      totalOrders: orders.length,
      paidOrders,
      pendingOrders,
      cancelledOrders,
      totalProducts: products.length,
      lowStockProducts: products.filter((p) => Number(p.stock ?? p.quantity ?? 0) <= 5).length,
    },
  };
});

app.get('/api/admin/audit-logs', async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  return { logs: db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100').all() };
});

app.get('/api/collections/:collectionId/records', async (req, reply) => {
  const { collectionId } = req.params;
  if (!isSafeCollectionId(collectionId)) {
    return reply.status(400).send({ ok: false, error: 'Invalid collection id.' });
  }
  if (!canReadCollectionPublicly(collectionId)) {
    const user = verifyToken(req.headers.authorization);
    if (!user) return reply.status(401).send({ ok: false, error: 'Authentication required.' });
    if (user.role !== 'admin') return reply.status(403).send({ ok: false, error: 'Admin role required.' });
  }
  return { records: listCol(collectionId) };
});
app.post('/api/collections/:collectionId/records', async (req, reply) => {
  const { collectionId } = req.params;
  if (!isSafeCollectionId(collectionId)) {
    return reply.status(400).send({ ok: false, error: 'Invalid collection id.' });
  }
  if (isDedicatedStoreCollection(collectionId) || collectionId === 'flash_sales') {
    return reply.status(405).send({ ok: false, error: 'Use the dedicated store endpoint.' });
  }
  const admin = requireAdmin(req, reply);
  if (!admin) return;
  const validation = validateGenericRecordPayload(req.body);
  if (!validation.ok) {
    return reply.status(400).send({ ok: false, error: validation.error });
  }
  const body = validation.value;
  const id = String(body.id || 'rec_' + Date.now().toString(36));
  const payload = { ...body, id };
  upsertCol(collectionId, id, payload);
  return { ok: true, record: payload };
});
app.delete('/api/collections/:collectionId/records/:id', async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const { collectionId, id } = req.params;
  if (!isSafeCollectionId(collectionId) || !isSafeRecordId(id)) {
    return reply.status(400).send({ ok: false, error: 'Invalid collection or record id.' });
  }
  db.prepare('DELETE FROM records WHERE collection_id = ? AND id = ?').run(collectionId, id);
  return { ok: true };
});


${hasEcommerceSupport ? "registerSupportRoutes(app, { db, verifyToken, requireAdmin, logAudit, policiesFile: path.join(__dirname, 'policies.json') });\n\n" : ''}${hasSeo ? `
registerStoreSeo(app, {
  listProducts: () => listCol('products'),
  getProduct: id => getColItem('products', id),
  renderIndexHtml: () => {
    const file = path.join(distDir, 'index.html');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '<!doctype html><html><head><title>Store</title></head><body><div id="root"></div></body></html>';
  },
});
` : ''}const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.ttf': 'font/ttf' };
app.setNotFoundHandler((req, reply) => {
  if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'API route not found' });
  if (!fs.existsSync(distDir)) return reply.status(404).send('Run npm run build first to build dist/');
  const cleanPath = req.url.split('?')[0].replace(/^\\/+/, '') || 'index.html';
  let filePath = path.resolve(distDir, cleanPath);
  const rel = path.relative(distDir, filePath);
  if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(distDir, 'index.html');
  }
  const ext = path.extname(filePath).toLowerCase();
  return reply.type(MIME[ext] || 'application/octet-stream').send(fs.readFileSync(filePath));
});

const sweepIntervalEnv = Number(process.env.ORDER_EXPIRY_SWEEP_INTERVAL_MS);
const sweepIntervalMs =
  Number.isFinite(sweepIntervalEnv) && sweepIntervalEnv >= 0 ? sweepIntervalEnv : 60_000;
let sweepTimer = null;
if (sweepIntervalMs > 0) {
  sweepTimer = setInterval(() => {
    try {
      salesService.sweepExpiredOrders();
    } catch {
      // ignore background sweep errors if database is closing
    }
  }, sweepIntervalMs);
  sweepTimer.unref();
}
app.addHook('onClose', async () => {
  if (sweepTimer) {
    clearInterval(sweepTimer);
    sweepTimer = null;
  }
});

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
})();
if (isMain) {
  const port = Number(process.env.PORT || 4000);
  const host = process.env.HOST || '127.0.0.1';
  await app.listen({ port, host });
  app.log.info({ host, port, migrationsApplied: migrationResult.totalApplied }, 'Full-stack server listening');
}

export { app, db };
`;

  base['backend/openapi.json'] = emitOpenApiSpecJson(project);

  base['API_DOCS.md'] = `# Full-Stack E-Commerce REST API Reference — ${project.name}

Machine-readable OpenAPI 3.1.0 specification: [\`backend/openapi.json\`](./backend/openapi.json)

Start both frontend build & backend server:
\`\`\`bash
npm install
npm run start:fullstack
\`\`\`

## Endpoints
- \`GET /api/health\` — Liveness status
- \`GET /api/health/ready\` — Readiness probe (verifies SQLite \`SELECT 1\` and applied migrations count; returns HTTP \`503\` if DB is unavailable)
- \`GET /api/bootstrap\` — Hydrates products, coupons, reviews, and user orders
- \`GET /api/products\` / \`GET /api/products/:id\`
- \`POST /api/admin/products\` / \`PATCH /api/admin/products/:id\` / \`DELETE /api/admin/products/:id\` (Admin)
- \`GET /api/categories\`
- \`GET /api/cart\` / \`POST /api/cart/items\` / \`PATCH /api/cart/items/:id\` / \`DELETE /api/cart/items/:id\`
- \`POST /api/checkout\` (and \`POST /api/orders\`) — Server-authoritative checkout with integer minor-unit pricing, coupon validation, idempotency duplicate protection, historical order item snapshot, and SQLite transaction stock deduction
- \`GET /api/orders/:id\` / \`GET /api/admin/orders\` / \`PATCH /api/admin/orders/:id/status\` / \`POST /api/admin/orders/expire\`
- \`GET /api/flash-sales\` / \`GET /api/server-time\`
- \`GET /api/admin/flash-sales\` / \`GET /api/admin/flash-sales/:id\` / \`POST /api/admin/flash-sales\` / \`PATCH /api/admin/flash-sales/:id\` / \`DELETE /api/admin/flash-sales/:id\` (Admin)
- \`GET /api/admin/analytics\` / \`GET /api/admin/audit-logs\`
- \`POST /api/auth/register\` / \`POST /api/auth/login\` / \`POST /api/auth/logout\` / \`GET /api/auth/me\`${hasEcommerceSupport ? `
- \`POST /api/support-chat\` - Retrieves public support documents and uses DeepSeek to respond with citations.
- \`GET /api/policies\` / \`GET /api/policies/:slug\` — Public editable Vietnamese sample store policies & merchant contact info
- \`POST /api/support/tickets\` / \`GET /api/support/tickets\` / \`GET /api/support/tickets/:id\` / \`POST /api/support/tickets/:id/messages\` — Rate-limited customer support tickets & ownership-scoped replies
- \`GET /api/admin/support/tickets\` / \`GET /api/admin/support/tickets/:id\` / \`POST /api/admin/support/tickets/:id/messages\` / \`PATCH /api/admin/support/tickets/:id/status\` — Admin support inbox, internal notes, responses, and status updates` : ''}
`;

  base['HOSTING_GUIDE.md'] = `# Hosting & Deployment Guide — ${project.name}

## 1. Startup, Backup & Restore
- **Cross-platform (Linux / macOS / Windows)**: Run \`npm run start:fullstack\` to build and launch the store.
- **Online SQLite backup (WAL-safe)**: Run \`npm run backup\` (or \`node scripts/backup.mjs --out backups\`) to create \`backups/store-<timestamp>.sqlite\` and its \`.sha256\` checksum.
- **Verified restore**: Stop the server and run \`npm run restore -- --from backups/store-<timestamp>.sqlite\`. The script verifies the SHA-256 checksum, backs up the existing database to \`server/app-data.sqlite.pre-restore.bak\`, and atomically replaces the target database.
- **Windows One-Click helpers**: Double-click \`start.bat\` or use \`backup.bat\` to copy \`server/app-data.sqlite\` and \`project.json\`.

## 2. Local Network & Public Internet Hosting (CGNAT Notice)
\`server/index.mjs\` binds to \`127.0.0.1:4000\` by default. Set \`HOST=0.0.0.0\` to share on LAN Wi-Fi. Note that residential ISPs using **CGNAT** block direct router port-forwarding; use a VPS, Cloudflare Tunnel, or Tailscale Funnel with HTTPS for public traffic.
`;

  return sortFileMap(base);
}

export async function generateFullStackZip(project: Project): Promise<Uint8Array> {
  const files = generateFullStackBundle(project);
  const zipDate = resolveDeterministicZipDate(project);
  const zip = new JSZip();
  for (const [relPath, content] of Object.entries(files)) {
    zip.file(relPath, content, { date: zipDate, createFolders: false });
  }
  await addDemoMedia(zip, project, zipDate);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
