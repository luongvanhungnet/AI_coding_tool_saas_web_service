import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdtemp, rm, symlink } from 'node:fs/promises';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';

const secret = 'fixture-key-legacy-server';
const require = createRequire(import.meta.url);
const { STARTER_PROJECTS } = require('../starter-projects.js') as { STARTER_PROJECTS: { id: string }[] };
let directory: string;
let server: ChildProcess | undefined;
let port: number;

beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'legacy-studio-test-'));
  await Promise.all([
    copyFile(new URL('../server.js', import.meta.url), path.join(directory, 'server.js')),
    copyFile(new URL('../starter-projects.js', import.meta.url), path.join(directory, 'starter-projects.js')),
    symlink(new URL('../public', import.meta.url), path.join(directory, 'public'), 'junction'),
  ]);
  const child = spawn(process.execPath, ['server.js'], {
    cwd: directory,
    env: { ...process.env, PORT: '0', DEEPSEEK_API_KEY: secret, DEEPSEEK_BASE_URL: 'http://127.0.0.1:1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server = child;
  port = await new Promise<number>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Legacy server did not report its bound ephemeral port')), 3_000);
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString();
      const address = /running at http:\/\/localhost:([1-9]\d*)/.exec(output);
      if (address) {
        clearTimeout(timeout);
        resolve(Number(address[1]));
      }
    });
    child.once('exit', code => {
      clearTimeout(timeout);
      reject(new Error(`Legacy server exited with code ${code}`));
    });
    child.once('error', error => {
      clearTimeout(timeout);
      reject(error);
    });
  });
});

afterAll(async () => {
  try {
    if (server?.pid && server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    }
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true });
  }
});

it('serves the root and starter projects without exposing the provider key', async () => {
  const base = `http://127.0.0.1:${port}`;
  const root = await fetch(base);
  expect(root.status).toBe(200);
  expect(root.headers.get('content-type')).toContain('text/html');
  expect(await root.text()).not.toContain(secret);
  const starters = await fetch(base + '/api/projects');
  expect(starters.status).toBe(200);
  const listing = await starters.text();
  for (const starter of STARTER_PROJECTS) expect(listing).toContain(starter.id);
  expect(listing).not.toContain(secret);
  const config = await fetch(base + '/api/config');
  expect(config.status).toBe(200);
  expect(await config.text()).not.toContain(secret);
});

it('rejects requests outside the static file directory', async () => {
  const status = await new Promise<number | undefined>((resolve, reject) => {
    const outgoing = request({ host: '127.0.0.1', port, path: '/%2e%2e/starter-projects.js' }, response => {
      response.resume();
      resolve(response.statusCode);
    });
    outgoing.once('error', reject);
    outgoing.end();
  });
  expect([400, 403, 404]).toContain(status);
});
