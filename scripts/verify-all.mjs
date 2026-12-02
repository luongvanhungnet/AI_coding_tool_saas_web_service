#!/usr/bin/env node
/**
 * Unified agent verification harness for TemplateForge Studio.
 *
 * Runs workspace typecheck, production build + Studio bundle budget check,
 * Vitest suite, legacy Game Studio syntax guard, DSL lint + full-stack export
 * + SQLite migration + live /api/health/ready smoke checks, and (optionally)
 * Playwright E2E tests.
 *
 * Usage:
 *   npm run verify:agent -- [--json] [--skip-e2e] [--keep-temp] [--continue-on-error]
 */

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { mkdtemp, readdir, readFile, rm, stat, symlink } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const NPM_BIN = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const STUDIO_CHUNK_LIMIT_BYTES = 500 * 1000; // 500 kB (Vite chunkSizeWarningLimit)
const MAX_CAPTURE_CHARS = 128 * 1024;

const SMOKE_EXAMPLES = [
  { slug: 'ecommerce', file: 'examples/ecommerce.dsl.md' },
  { slug: 'ecommerce-advanced', file: 'examples/ecommerce-advanced.dsl.md' },
];

const LEGACY_SYNTAX_FILES = ['server.js', 'starter-projects.js'];

const USAGE_TEXT = `Usage: node scripts/verify-all.mjs [options]

Options:
  --json               Emit a deterministic JSON verification report to stdout
  --skip-e2e           Skip Stage 6 (Playwright E2E tests)
  --only <stages>      Run only the comma-separated stage IDs
  --skip <stages>      Skip the comma-separated stage IDs
  --markdown           Emit a Markdown report to stdout
  --assert-clean       Require a clean working tree before and after verification
  --keep-temp          Preserve OS temp directories created during Stage 5
  --continue-on-error  Run remaining stages even if an earlier stage fails
  -h, --help           Show this help message
`;

export function parseCliArgs(argv) {
  const flags = {
    json: false,
    skipE2e: false,
    keepTemp: false,
    continueOnError: false,
    help: false,
  };
  const unknown = [];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case '--only':
      case '--skip': {
        const value = argv[index + 1];
        if (!value || value.startsWith('-')) {
          unknown.push(`${arg} requires stage IDs`);
          break;
        }
        flags[arg.slice(2)] = value.split(',').map(stage => stage.trim());
        index += 1;
        break;
      }
      case '--markdown':
        flags.markdown = true;
        break;
      case '--assert-clean':
        flags.assertClean = true;
        break;
      case '--json':
        flags.json = true;
        break;
      case '--skip-e2e':
        flags.skipE2e = true;
        break;
      case '--keep-temp':
        flags.keepTemp = true;
        break;
      case '--continue-on-error':
        flags.continueOnError = true;
        break;
      case '-h':
      case '--help':
        flags.help = true;
        break;
      default:
        unknown.push(arg);
        break;
    }
  }

  return { flags, unknown };
}

function stripAnsi(text) {
  return String(text || '').replace(/\x1B\[[0-9;]*[A-Za-z]/g, '');
}

export function redactSecrets(input) {
  let out = String(input || '');
  const envSecretKeys = [
    'DEEPSEEK_API_KEY',
    'VNP_HASH_SECRET',
    'VNPAY_HASH_SECRET',
    'AUTH_SECRET',
    'STORE_ADMIN_PASSWORD',
  ];
  for (const key of envSecretKeys) {
    const val = process.env[key];
    if (typeof val === 'string' && val.length >= 6) {
      out = out.split(val).join('[REDACTED]');
    }
  }
  out = out.replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[REDACTED]');
  out = out.replace(/\b(Bearer\s+)[A-Za-z0-9._~+/-]{8,}=*/gi, '$1[REDACTED]');
  out = out.replace(
    /\b(DEEPSEEK_API_KEY|VNP_HASH_SECRET|VNPAY_HASH_SECRET|AUTH_SECRET|STORE_ADMIN_PASSWORD)\s*=\s*[^\s,'";]+/gi,
    '$1=[REDACTED]',
  );
  return out;
}

function buildOfflineEnv(extra = {}) {
  const env = { ...process.env };
  // Never rely on or leak live paid API keys / payment secrets during offline verification.
  env.DEEPSEEK_API_KEY = '';
  env.VNP_HASH_SECRET = '';
  env.VNPAY_HASH_SECRET = '';
  env.NO_COLOR = '1';
  env.FORCE_COLOR = '0';
  return { ...env, ...extra };
}

function appendBounded(current, chunk) {
  const next = current + chunk;
  if (next.length <= MAX_CAPTURE_CHARS) return next;
  const half = Math.floor(MAX_CAPTURE_CHARS / 2);
  return `${next.slice(0, half)}\n...[truncated]...\n${next.slice(-half)}`;
}

function runCommand(command, args, options = {}) {
  const {
    cwd = REPO_ROOT,
    env = buildOfflineEnv(),
    timeoutMs = 10 * 60 * 1000,
    activeChildren,
  } = options;

  return new Promise((resolve) => {
    const startedAt = Date.now();
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;

    const child = spawn(command, args, {
      cwd,
      env,
      shell: process.platform === 'win32' && command.endsWith('.cmd'),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    if (activeChildren) activeChildren.add(child);

    const finish = (exitCode, errorMessage = null) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (activeChildren) activeChildren.delete(child);
      resolve({
        exitCode: typeof exitCode === 'number' ? exitCode : 1,
        durationMs: Date.now() - startedAt,
        stdout,
        stderr: errorMessage ? `${stderr}\n${errorMessage}`.trim() : stderr,
        timedOut,
      });
    };

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            try {
              child.kill('SIGTERM');
            } catch {
              // ignore
            }
            setTimeout(() => {
              if (child.exitCode === null) {
                try {
                  child.kill('SIGKILL');
                } catch {
                  // ignore
                }
              }
            }, 3000).unref();
          }, timeoutMs)
        : null;
    if (timer) timer.unref();

    child.stdout?.on('data', (buf) => {
      stdout = appendBounded(stdout, buf.toString('utf8'));
    });
    child.stderr?.on('data', (buf) => {
      stderr = appendBounded(stderr, buf.toString('utf8'));
    });

    child.on('error', (err) => {
      finish(1, `Failed to spawn ${command}: ${err.message}`);
    });
    child.on('close', (code, signal) => {
      if (timedOut) {
        finish(124, `Command timed out after ${timeoutMs}ms`);
      } else if (typeof code === 'number') {
        finish(code);
      } else {
        finish(1, `Terminated by signal ${signal || 'unknown'}`);
      }
    });
  });
}

function summarizeFailure(result, fallback) {
  const combined = stripAnsi(`${result.stderr || ''}\n${result.stdout || ''}`)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const meaningful = combined
    .filter((line) => !line.startsWith('>') && !line.startsWith('npm warn'))
    .slice(-3);
  const raw = meaningful.length > 0 ? meaningful.join(' | ') : fallback;
  const cleaned = redactSecrets(raw);
  return cleaned.length > 260 ? `${cleaned.slice(0, 257)}...` : cleaned;
}

function toKb(bytes) {
  return Number((bytes / 1000).toFixed(2));
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
    server.on('error', reject);
  });
}

async function stopChildProcess(proc) {
  if (!proc || proc.exitCode !== null) return;
  await new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(softTimer);
      clearTimeout(hardTimer);
      resolve();
    };
    proc.once('exit', finish);
    try {
      proc.kill('SIGTERM');
    } catch {
      finish();
      return;
    }
    const softTimer = setTimeout(() => {
      if (proc.exitCode === null) {
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }, 3000);
    const hardTimer = setTimeout(finish, 5000);
    softTimer.unref();
    hardTimer.unref();
  });
}

async function inspectStudioBundleBudget() {
  const distDir = path.join(REPO_ROOT, 'apps', 'studio', 'dist');
  const indexHtmlPath = path.join(distDir, 'index.html');
  const assetsDir = path.join(distDir, 'assets');

  if (!fs.existsSync(indexHtmlPath) || !fs.existsSync(assetsDir)) {
    return {
      ok: false,
      summary: 'Studio dist/index.html or dist/assets missing after build.',
      details: { limitKb: toKb(STUDIO_CHUNK_LIMIT_BYTES) },
    };
  }

  const indexHtml = await readFile(indexHtmlPath, 'utf8');
  const entryMatch = indexHtml.match(/<script[^>]+type="module"[^>]+src="\/assets\/([^"]+\.js)"/i);
  const assetFiles = await readdir(assetsDir);
  const jsFiles = assetFiles.filter((f) => f.endsWith('.js')).sort();

  if (jsFiles.length === 0) {
    return {
      ok: false,
      summary: 'No JS chunks found in apps/studio/dist/assets.',
      details: { limitKb: toKb(STUDIO_CHUNK_LIMIT_BYTES), jsChunkCount: 0 },
    };
  }

  const chunks = [];
  for (const file of jsFiles) {
    const fullPath = path.join(assetsDir, file);
    const info = await stat(fullPath);
    const content = await readFile(fullPath);
    const gzipBytes = gzipSync(content).length;
    chunks.push({
      file,
      bytes: info.size,
      sizeKb: toKb(info.size),
      gzipKb: toKb(gzipBytes),
    });
  }

  const entryFile = entryMatch?.[1] || jsFiles.find((f) => f.startsWith('index-')) || jsFiles[0];
  const entryChunk = chunks.find((c) => c.file === entryFile) || chunks[0];
  const largestChunk = chunks.reduce((max, c) => (c.bytes > max.bytes ? c : max), chunks[0]);
  const oversizedChunks = chunks.filter((c) => c.bytes >= STUDIO_CHUNK_LIMIT_BYTES);

  const ok = entryChunk.bytes < STUDIO_CHUNK_LIMIT_BYTES && oversizedChunks.length === 0;
  const details = {
    limitKb: toKb(STUDIO_CHUNK_LIMIT_BYTES),
    jsChunkCount: chunks.length,
    entryChunk: { file: entryChunk.file, sizeKb: entryChunk.sizeKb, gzipKb: entryChunk.gzipKb },
    largestChunk: { file: largestChunk.file, sizeKb: largestChunk.sizeKb, gzipKb: largestChunk.gzipKb },
    oversizedChunks: oversizedChunks.map((c) => ({ file: c.file, sizeKb: c.sizeKb })),
  };

  if (!ok) {
    const offenders = oversizedChunks.map((c) => `${c.file} (${c.sizeKb} kB)`).join(', ');
    return {
      ok: false,
      summary: `Studio bundle budget exceeded (>= 500 kB): ${offenders}`,
      details,
    };
  }

  return {
    ok: true,
    summary: `Studio entry ${entryChunk.file} (${entryChunk.sizeKb} kB, gzip ${entryChunk.gzipKb} kB); largest chunk ${largestChunk.file} (${largestChunk.sizeKb} kB) < 500 kB.`,
    details,
  };
}

function parseVitestSummary(output) {
  const clean = stripAnsi(output);
  const filesMatch = clean.match(/Test Files\s+([^\n]+)/);
  const testsMatch = clean.match(/Tests\s+([^\n]+)/);

  const extractCount = (line, label) => {
    if (!line) return 0;
    const m = line.match(new RegExp(`(\\d+)\\s+${label}`));
    return m ? Number(m[1]) : 0;
  };

  const testFilesPassed = extractCount(filesMatch?.[1], 'passed');
  const testFilesFailed = extractCount(filesMatch?.[1], 'failed');
  const testsPassed = extractCount(testsMatch?.[1], 'passed');
  const testsFailed = extractCount(testsMatch?.[1], 'failed');
  const testsSkipped = extractCount(testsMatch?.[1], 'skipped');

  return {
    testFilesPassed,
    testFilesFailed,
    testsPassed,
    testsFailed,
    testsSkipped,
  };
}

function parsePlaywrightSummary(output) {
  const clean = stripAnsi(output);
  const passedMatch = clean.match(/(\d+)\s+passed/);
  const failedMatch = clean.match(/(\d+)\s+failed/);
  const skippedMatch = clean.match(/(\d+)\s+skipped/);
  return {
    passed: passedMatch ? Number(passedMatch[1]) : 0,
    failed: failedMatch ? Number(failedMatch[1]) : 0,
    skipped: skippedMatch ? Number(skippedMatch[1]) : 0,
  };
}

async function runStageTypecheck(ctx) {
  const res = await runCommand(NPM_BIN, ['run', 'typecheck'], { activeChildren: ctx.activeChildren });
  if (res.exitCode !== 0) {
    return {
      status: 'failed',
      exitCode: res.exitCode,
      durationMs: res.durationMs,
      summary: summarizeFailure(res, 'Workspace TypeScript typecheck failed.'),
    };
  }
  const clean = stripAnsi(res.stdout);
  const workspaceCount = (clean.match(/> @templateforge\/[^\s]+ typecheck/g) || []).length;
  return {
    status: 'passed',
    exitCode: 0,
    durationMs: res.durationMs,
    summary:
      workspaceCount > 0
        ? `TypeScript typecheck passed across ${workspaceCount} workspaces.`
        : 'Workspace TypeScript typecheck passed.',
    details: { workspacesChecked: workspaceCount || 6 },
  };
}

async function runStageBuild(ctx) {
  const startedAt = Date.now();
  const res = await runCommand(NPM_BIN, ['run', 'build'], { activeChildren: ctx.activeChildren });
  if (res.exitCode !== 0) {
    return {
      status: 'failed',
      exitCode: res.exitCode,
      durationMs: Date.now() - startedAt,
      summary: summarizeFailure(res, 'Workspace build failed.'),
    };
  }

  const budget = await inspectStudioBundleBudget();
  return {
    status: budget.ok ? 'passed' : 'failed',
    exitCode: budget.ok ? 0 : 1,
    durationMs: Date.now() - startedAt,
    summary: budget.ok ? `All workspaces built. ${budget.summary}` : budget.summary,
    details: budget.details,
  };
}

async function runStageUnitTests(ctx) {
  const res = await runCommand(NPM_BIN, ['test'], { activeChildren: ctx.activeChildren });
  const stats = parseVitestSummary(`${res.stdout}\n${res.stderr}`);
  if (res.exitCode !== 0) {
    return {
      status: 'failed',
      exitCode: res.exitCode,
      durationMs: res.durationMs,
      summary: summarizeFailure(res, 'Vitest unit/integration suite failed.'),
      details: stats,
    };
  }

  const summary =
    stats.testsPassed > 0
      ? `Vitest passed: ${stats.testFilesPassed} test files, ${stats.testsPassed} tests passed${stats.testsSkipped ? `, ${stats.testsSkipped} skipped` : ''}.`
      : 'Vitest unit/integration suite passed.';

  return {
    status: 'passed',
    exitCode: 0,
    durationMs: res.durationMs,
    summary,
    details: stats,
  };
}

async function runStageLegacySyntax(ctx) {
  const startedAt = Date.now();
  const checks = [];
  let firstFailureCode = 0;
  let failureMessage = '';

  for (const file of LEGACY_SYNTAX_FILES) {
    const res = await runCommand(process.execPath, ['--check', file], {
      activeChildren: ctx.activeChildren,
    });
    const ok = res.exitCode === 0;
    checks.push({ file, ok, exitCode: res.exitCode });
    if (!ok && firstFailureCode === 0) {
      firstFailureCode = res.exitCode || 1;
      failureMessage = `${file}: ${summarizeFailure(res, 'syntax error')}`;
    }
  }

  return {
    status: firstFailureCode === 0 ? 'passed' : 'failed',
    exitCode: firstFailureCode,
    durationMs: Date.now() - startedAt,
    summary:
      firstFailureCode === 0
        ? `Syntax check passed for ${LEGACY_SYNTAX_FILES.join(' and ')}.`
        : `Legacy syntax check failed (${failureMessage}).`,
    details: { files: checks },
  };
}

async function smokeTestExportedExample(example, tempRoot, ctx) {
  const exampleAbs = path.join(REPO_ROOT, example.file);
  const exportDir = path.join(tempRoot, example.slug);

  // 1. Static DSL lint + dry-run apply check
  const checkRes = await runCommand(
    process.execPath,
    ['scripts/compile-dsl.mjs', '--check', '--json', example.file],
    { activeChildren: ctx.activeChildren },
  );
  if (checkRes.exitCode !== 0) {
    throw new Error(`dsl:compile --check failed for ${example.file}: ${summarizeFailure(checkRes, 'invalid DSL')}`);
  }
  let checkReport;
  try {
    checkReport = JSON.parse(checkRes.stdout);
  } catch (err) {
    throw new Error(`dsl:compile --check returned non-JSON for ${example.file}: ${err.message}`);
  }
  if (!checkReport.valid || (Array.isArray(checkReport.errors) && checkReport.errors.length > 0)) {
    throw new Error(`DSL validation reported errors for ${example.file}`);
  }

  // 2. Compile full-stack export into OS temp directory
  const compileRes = await runCommand(
    process.execPath,
    ['scripts/compile-dsl.mjs', exampleAbs, exportDir, 'fullstack'],
    { activeChildren: ctx.activeChildren },
  );
  if (compileRes.exitCode !== 0) {
    throw new Error(`dsl:compile fullstack export failed for ${example.file}: ${summarizeFailure(compileRes, 'compile failed')}`);
  }
  const generatedCountMatch = compileRes.stdout.match(/Generated\s+(\d+)\s+files/i);
  const generatedFiles = generatedCountMatch ? Number(generatedCountMatch[1]) : null;

  // Link workspace root node_modules so exported Fastify server runs offline with zero network hits
  const rootNodeModules = path.join(REPO_ROOT, 'node_modules');
  await symlink(rootNodeModules, path.join(exportDir, 'node_modules'), 'junction');

  const smokeEnv = buildOfflineEnv({
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    ORDER_EXPIRY_SWEEP_INTERVAL_MS: '0',
  });

  // 3. Run --migrate-only twice to verify initial migration + idempotency
  const migrate1 = await runCommand(process.execPath, ['server/index.mjs', '--migrate-only'], {
    cwd: exportDir,
    env: smokeEnv,
    timeoutMs: 30_000,
    activeChildren: ctx.activeChildren,
  });
  if (migrate1.exitCode !== 0) {
    throw new Error(`--migrate-only (run 1) failed for ${example.slug}: ${summarizeFailure(migrate1, 'migration error')}`);
  }

  const migrate2 = await runCommand(process.execPath, ['server/index.mjs', '--migrate-only'], {
    cwd: exportDir,
    env: smokeEnv,
    timeoutMs: 30_000,
    activeChildren: ctx.activeChildren,
  });
  if (migrate2.exitCode !== 0) {
    throw new Error(`--migrate-only (run 2 idempotency) failed for ${example.slug}: ${summarizeFailure(migrate2, 'migration error')}`);
  }

  const dbPath = path.join(exportDir, 'server', 'app-data.sqlite');
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Expected SQLite database not created at server/app-data.sqlite for ${example.slug}`);
  }

  // 4. Boot live exported server on an ephemeral loopback port and verify /api/health/ready
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const requestId = `verify-smoke-${example.slug}`;
  let serverStderr = '';
  const serverProc = spawn(process.execPath, ['server/index.mjs'], {
    cwd: exportDir,
    env: { ...smokeEnv, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  ctx.activeChildren.add(serverProc);
  serverProc.stderr?.on('data', (buf) => {
    serverStderr = appendBounded(serverStderr, buf.toString('utf8'));
  });

  try {
    let readyBody = null;
    let readyStatus = 0;
    let echoedRequestId = null;

    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (serverProc.exitCode !== null) {
        throw new Error(
          `Exported server for ${example.slug} exited prematurely (code ${serverProc.exitCode}): ${redactSecrets(serverStderr).slice(-200)}`,
        );
      }
      try {
        const res = await fetch(`${baseUrl}/api/health/ready`, {
          headers: { 'x-request-id': requestId },
        });
        readyStatus = res.status;
        echoedRequestId = res.headers.get('x-request-id');
        if (res.ok) {
          readyBody = await res.json();
          break;
        }
      } catch {
        // Server still starting
      }
      await new Promise((r) => setTimeout(r, 100));
    }

    if (readyStatus !== 200 || !readyBody || readyBody.ok !== true || readyBody.db !== 'ok') {
      throw new Error(
        `/api/health/ready smoke check failed for ${example.slug} (status=${readyStatus}, body=${JSON.stringify(readyBody)})`,
      );
    }
    if (typeof readyBody.migrationsApplied !== 'number' || readyBody.migrationsApplied < 1) {
      throw new Error(
        `/api/health/ready reported invalid migrationsApplied for ${example.slug}: ${JSON.stringify(readyBody)}`,
      );
    }
    if (echoedRequestId !== requestId) {
      throw new Error(
        `/api/health/ready did not echo x-request-id for ${example.slug} (expected ${requestId}, got ${echoedRequestId})`,
      );
    }

    return {
      slug: example.slug,
      file: example.file,
      dslValid: true,
      warnings: Array.isArray(checkReport.warnings) ? checkReport.warnings.length : 0,
      generatedFiles,
      migrateOnlyIdempotent: true,
      healthReady: {
        status: readyStatus,
        ok: readyBody.ok,
        db: readyBody.db,
        migrationsApplied: readyBody.migrationsApplied,
        requestIdEchoed: echoedRequestId === requestId,
      },
    };
  } finally {
    await stopChildProcess(serverProc);
    ctx.activeChildren.delete(serverProc);
  }
}

async function runStageDslFullStackSmoke(ctx) {
  const startedAt = Date.now();
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'templateforge-verify-'));
  ctx.tempRoots.add(tempRoot);

  const results = [];
  let failure = null;

  try {
    for (const example of SMOKE_EXAMPLES) {
      try {
        const exampleResult = await smokeTestExportedExample(example, tempRoot, ctx);
        results.push(exampleResult);
      } catch (err) {
        failure = err;
        results.push({
          slug: example.slug,
          file: example.file,
          ok: false,
          error: redactSecrets(err.message),
        });
        if (!ctx.flags.continueOnError) break;
      }
    }
  } finally {
    if (!ctx.flags.keepTemp) {
      await rm(tempRoot, { recursive: true, force: true }).catch(() => {});
      ctx.tempRoots.delete(tempRoot);
    }
  }

  const details = {
    examples: results,
    tempCleaned: !ctx.flags.keepTemp,
  };
  if (ctx.flags.keepTemp) {
    details.tempDir = tempRoot;
  }

  if (failure) {
    return {
      status: 'failed',
      exitCode: 1,
      durationMs: Date.now() - startedAt,
      summary: redactSecrets(failure.message),
      details,
    };
  }

  return {
    status: 'passed',
    exitCode: 0,
    durationMs: Date.now() - startedAt,
    summary: `Verified ${results.length}/${SMOKE_EXAMPLES.length} DSL examples (${results.map((r) => r.slug).join(', ')}): lint, fullstack export, --migrate-only, and live /api/health/ready OK.`,
    details,
  };
}

async function runStageE2e(ctx) {
  if (ctx.flags.skipE2e) {
    return {
      status: 'skipped',
      exitCode: 0,
      durationMs: 0,
      summary: 'Skipped via --skip-e2e.',
    };
  }

  const res = await runCommand(NPM_BIN, ['run', 'test:e2e'], { activeChildren: ctx.activeChildren });
  const stats = parsePlaywrightSummary(`${res.stdout}\n${res.stderr}`);
  if (res.exitCode !== 0) {
    return {
      status: 'failed',
      exitCode: res.exitCode,
      durationMs: res.durationMs,
      summary: summarizeFailure(res, 'Playwright E2E tests failed.'),
      details: stats,
    };
  }

  const summary =
    stats.passed > 0
      ? `Playwright E2E passed: ${stats.passed} passed${stats.skipped ? `, ${stats.skipped} skipped` : ''}.`
      : 'Playwright E2E tests passed.';

  return {
    status: 'passed',
    exitCode: 0,
    durationMs: res.durationMs,
    summary,
    details: stats,
  };
}

const STAGES = [
  { id: 'typecheck', name: 'Workspace Typecheck', run: runStageTypecheck },
  { id: 'build', name: 'Workspace Build & Studio Bundle Budget', run: runStageBuild },
  { id: 'unit-tests', name: 'Vitest Unit & Integration Tests', run: runStageUnitTests },
  { id: 'legacy-syntax', name: 'Legacy Game Studio Syntax Guard', run: runStageLegacySyntax },
  { id: 'dsl-fullstack-smoke', name: 'DSL Check, Full-Stack Export & Readiness Smoke', run: runStageDslFullStackSmoke },
  { id: 'e2e', name: 'Playwright End-to-End Tests', run: runStageE2e },
];

export async function runVerificationHarness(flags, { stages = STAGES, log = console.log } = {}) {
  const startedAt = Date.now();
  const ctx = {
    flags,
    activeChildren: new Set(),
    tempRoots: new Set(),
  };

  let aborted = false;
  const handleSignal = async () => {
    if (aborted) return;
    aborted = true;
    for (const child of ctx.activeChildren) {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
    if (!flags.keepTemp) {
      for (const dir of ctx.tempRoots) {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
        } catch {
          // ignore
        }
      }
    }
    process.exit(130);
  };

  process.once('SIGINT', handleSignal);
  process.once('SIGTERM', handleSignal);

  const stageReports = [];
  let firstFailureExitCode = 0;

  try {
    for (const stage of stages) {
      if (firstFailureExitCode !== 0 && !flags.continueOnError) {
        stageReports.push({
          id: stage.id,
          name: stage.name,
          status: 'skipped',
          exitCode: null,
          durationMs: 0,
          summary: 'Skipped after earlier stage failure.',
        });
        continue;
      }

      if (!flags.json) {
        log(`[verify:agent] Running ${stage.id}: ${stage.name}...`);
      }

      let outcome;
      try {
        outcome = await stage.run(ctx);
      } catch (err) {
        outcome = {
          status: 'failed',
          exitCode: 1,
          durationMs: 0,
          summary: redactSecrets(err?.message || String(err)),
        };
      }

      const stageEntry = {
        id: stage.id,
        name: stage.name,
        status: outcome.status,
        exitCode: outcome.exitCode,
        durationMs: outcome.durationMs,
        summary: outcome.summary,
        ...(outcome.details ? { details: outcome.details } : {}),
      };
      stageReports.push(stageEntry);

      if (!flags.json) {
        const badge =
          stageEntry.status === 'passed'
            ? 'PASS'
            : stageEntry.status === 'skipped'
              ? 'SKIP'
              : 'FAIL';
        log(
          `[verify:agent] [${badge}] ${stage.id} (${stageEntry.durationMs} ms): ${stageEntry.summary}`,
        );
      }

      if (stageEntry.status === 'failed' && firstFailureExitCode === 0) {
        firstFailureExitCode = typeof stageEntry.exitCode === 'number' && stageEntry.exitCode !== 0
          ? stageEntry.exitCode
          : 1;
      }
    }
  } finally {
    process.removeListener('SIGINT', handleSignal);
    process.removeListener('SIGTERM', handleSignal);
    for (const child of [...ctx.activeChildren]) {
      await stopChildProcess(child);
    }
    if (!flags.keepTemp) {
      for (const dir of [...ctx.tempRoots]) {
        await rm(dir, { recursive: true, force: true }).catch(() => {});
        ctx.tempRoots.delete(dir);
      }
    }
  }

  const passed = stageReports.filter((s) => s.status === 'passed').length;
  const failed = stageReports.filter((s) => s.status === 'failed').length;
  const skipped = stageReports.filter((s) => s.status === 'skipped').length;
  const ok = failed === 0;
  const exitCode = ok ? 0 : firstFailureExitCode || 1;

  return {
    schemaVersion: '1.0.0',
    ok,
    exitCode,
    flags: {
      json: Boolean(flags.json),
      skipE2e: Boolean(flags.skipE2e),
      keepTemp: Boolean(flags.keepTemp),
      continueOnError: Boolean(flags.continueOnError),
    },
    totalDurationMs: Date.now() - startedAt,
    summary: {
      total: stageReports.length,
      passed,
      failed,
      skipped,
    },
    stages: stageReports,
  };
}

async function main() {
  const { flags, unknown } = parseCliArgs(process.argv.slice(2));

  if (flags.help) {
    process.stdout.write(USAGE_TEXT);
    process.exitCode = 0;
    return;
  }

  const stageName = name => name === 'legacy' ? 'legacy-syntax' : name;
  const selected = new Set((flags.only ?? STAGES.map(stage => stage.id)).map(stageName));
  const skipped = new Set((flags.skip ?? []).map(stageName));
  const invalid = [...new Set([...selected, ...skipped])].filter(id => !STAGES.some(stage => stage.id === id));
  if (invalid.length) unknown.push(`Unknown stage(s): ${invalid.map(id => id || '(empty)').join(', ')}`);
  if (flags.markdown && flags.json) unknown.push('--markdown cannot be combined with --json');

  if (unknown.length > 0) {
    const message = `Unknown argument(s): ${unknown.join(', ')}`;
    if (flags.json) {
      process.stdout.write(
        `${JSON.stringify({ schemaVersion: '1.0.0', ok: false, exitCode: 2, error: message }, null, 2)}\n`,
      );
    } else {
      process.stderr.write(`${message}\n\n${USAGE_TEXT}`);
    }
    process.exitCode = 2;
    return;
  }

  const gitStatus = () => execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], {
    cwd: REPO_ROOT, encoding: 'utf8',
  });
  const assertClean = (before, after) => {
    if (before === after && !after) return;
    throw new Error(before !== after ? 'Git working tree changed during verification.' : 'Git working tree is dirty.');
  };
  const stages = STAGES.filter(stage => selected.has(stage.id) && !skipped.has(stage.id));
  let report;
  try {
    const before = flags.assertClean ? gitStatus() : '';
    if (flags.assertClean) assertClean(before, before);
    report = await runVerificationHarness(flags, { stages, log: flags.markdown ? () => {} : console.log });
    if (flags.assertClean) assertClean(before, gitStatus());
  } catch (error) {
    report = { ...report, schemaVersion: '1.0.0', ok: false, exitCode: 1, error: error.message };
  }

  if (flags.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else if (flags.markdown) {
    const escape = value => String(value).replaceAll('|', '&#124;').replace(/[\r\n]+/g, ' ');
    console.log(`# Verification ${report.ok ? 'passed' : 'failed'}\n`);
    if (report.error) console.log(escape(report.error) + '\n');
    console.log('| Stage | Status | Duration (ms) | Summary |\n| --- | --- | ---: | --- |');
    for (const stage of report.stages ?? []) {
      console.log(`| ${stage.id} | ${stage.status} | ${stage.durationMs} | ${escape(stage.summary)} |`);
    }
  } else if (report.error) {
    console.error(report.error);
  } else {
    const overall = report.ok ? 'PASSED' : 'FAILED';
    console.log(
      `\n[verify:agent] ${overall} in ${report.totalDurationMs} ms ` +
        `(${report.summary.passed} passed, ${report.summary.failed} failed, ${report.summary.skipped} skipped)`,
    );
  }

  process.exitCode = report.exitCode;
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  await main();
}
