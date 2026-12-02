import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadOrCreatePairingToken, verifyBearerToken } from '../src/auth.js';
import { pruneOldWorkspaces, resolveSandboxedWorkspace, writeSandboxedFiles } from '../src/workspace.js';
import { LocalHostingManager } from '../src/localHost.js';
import { createBuildAgent } from '../src/app.js';
import { appendBuildLogs, BuildAgentError, BuildQueue, type BuildResult } from '../src/builder.js';
import {
  detectEnvironment,
  detectNpmVersion,
  getCandidateAndroidSdkPaths,
  type EnvironmentReport,
} from '../src/envCheck.js';

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function assertStructuredError(
  body: Record<string, unknown>,
  expectedCode: string,
) {
  expect(body.ok).toBe(false);
  expect(body.code).toBe(expectedCode);
  expect(typeof body.message).toBe('string');
  expect((body.message as string).length).toBeGreaterThan(0);
  expect(typeof body.error).toBe('string');
  expect((body.error as string).length).toBeGreaterThan(0);
  expect(Array.isArray(body.instructions)).toBe(true);
  expect((body.instructions as unknown[]).length).toBeGreaterThan(0);
}

describe('apps/build-agent — pairing auth, sandboxing, env detection, build queue & error codes', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-agent-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('enforces Bearer pairing token (401 ERR_UNAUTHORIZED) and Origin restriction (403 ERR_ORIGIN_FORBIDDEN)', async () => {
    const { app, pairingToken } = await createBuildAgent({
      dataDir: path.join(tmpRoot, 'data'),
      workspacesDir: path.join(tmpRoot, 'workspaces'),
    });

    try {
      const health = await app.inject({ method: 'GET', url: '/api/health' });
      expect(health.statusCode).toBe(200);
      expect(JSON.stringify(health.json())).not.toContain(pairingToken);

      const unauth = await app.inject({ method: 'GET', url: '/api/env' });
      expect(unauth.statusCode).toBe(401);
      assertStructuredError(unauth.json(), 'ERR_UNAUTHORIZED');

      const badToken = await app.inject({
        method: 'GET',
        url: '/api/env',
        headers: { authorization: 'Bearer wrong-token' },
      });
      expect(badToken.statusCode).toBe(401);
      assertStructuredError(badToken.json(), 'ERR_UNAUTHORIZED');

      const badOrigin = await app.inject({
        method: 'GET',
        url: '/api/env',
        headers: {
          authorization: `Bearer ${pairingToken}`,
          origin: 'https://evil.example.com',
        },
      });
      expect(badOrigin.statusCode).toBe(403);
      assertStructuredError(badOrigin.json(), 'ERR_ORIGIN_FORBIDDEN');

      const okEnv = await app.inject({
        method: 'GET',
        url: '/api/env',
        headers: { authorization: `Bearer ${pairingToken}` },
      });
      expect(okEnv.statusCode).toBe(200);
      const envJson = okEnv.json();
      expect(envJson.nodeVersion).toMatch(/^v\d+/);
      expect(envJson.npmVersion).toMatch(/^\d+\.\d+/);
      expect(envJson.readyForWebBuild).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('persists the rotated pairing token and rejects the old token', () => {
    const directory = path.join(tmpRoot, 'pairing');
    const first = loadOrCreatePairingToken(directory);
    const rotated = loadOrCreatePairingToken(directory, true);
    expect(rotated.token).not.toBe(first.token);
    expect(loadOrCreatePairingToken(directory)).toEqual(rotated);
    expect(verifyBearerToken(`Bearer ${first.token}`, rotated.token)).toBe(false);
    expect(verifyBearerToken(`Bearer ${rotated.token}`, rotated.token)).toBe(true);
  });

  it('temporarily locks out repeated invalid pairing attempts', async () => {
    let now = 0;
    const { app, pairingToken } = await createBuildAgent({
      dataDir: path.join(tmpRoot, 'data'),
      workspacesDir: path.join(tmpRoot, 'workspaces'),
      authRateLimit: { maxFailures: 2, windowMs: 100, now: () => now },
    });
    const request = (token: string) => app.inject({
      url: '/api/env', headers: { authorization: `Bearer ${token}` },
    });
    try {
      expect((await request('short')).statusCode).toBe(401);
      const limited = await request('wrong');
      expect(limited.statusCode).toBe(429);
      assertStructuredError(limited.json(), 'ERR_AUTH_RATE_LIMITED');
      expect((await request(pairingToken)).statusCode).toBe(429);
      now += 100;
      expect((await request(pairingToken)).statusCode).toBe(200);
      expect((await request('short')).statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('rejects symlink escapes and prunes inactive workspaces only', () => {
    const root = path.join(tmpRoot, 'workspaces');
    const outside = path.join(tmpRoot, 'outside');
    fs.mkdirSync(outside);
    fs.mkdirSync(root);
    fs.symlinkSync(outside, path.join(root, 'linked'), 'junction');
    expect(() => resolveSandboxedWorkspace(root, 'linked')).toThrow(/path traversal/i);
    const active = resolveSandboxedWorkspace(root, 'active');
    const stale = resolveSandboxedWorkspace(root, 'stale');
    fs.mkdirSync(active);
    fs.mkdirSync(stale);
    fs.symlinkSync(outside, path.join(active, 'linked'), 'junction');
    expect(() => writeSandboxedFiles(active, { 'linked/file.txt': 'content' })).toThrow(/path traversal/i);
    expect(() => writeSandboxedFiles(active, { '../file.txt': 'content' })).toThrow(/unsafe relative/i);
    pruneOldWorkspaces(root, { keepLatest: 0, protectedWorkspaces: new Set([active]) });
    expect(fs.existsSync(active)).toBe(true);
    expect(fs.existsSync(stale)).toBe(false);
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it('serves static assets and client routes, rejects traversal, and releases its port', async () => {
    for (const name of ['index.html', 'app.js', 'app.css', 'app.svg', 'app.json']) {
      fs.writeFileSync(path.join(tmpRoot, name), name);
    }
    const hosting = new LocalHostingManager();
    const agent = new http.Agent({ keepAlive: true });
    const site = await hosting.start({ projectId: 'test', port: 0, distDir: tmpRoot });
    const get = (requestPath: string) => new Promise<http.IncomingMessage>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: site.port, path: requestPath, agent }, res => {
        res.resume();
        res.on('end', () => resolve(res));
      }).on('error', reject);
    });
    try {
      for (const [file, type] of Object.entries({
        'app.js': 'application/javascript', 'app.css': 'text/css', 'app.svg': 'image/svg+xml', 'app.json': 'application/json',
      })) {
        const response = await get('/' + file);
        expect(response.statusCode).toBe(200);
        expect(response.headers['content-type']).toContain(type);
        expect(response.headers['x-content-type-options']).toBe('nosniff');
      }
      expect((await get('/settings/profile')).headers['content-type']).toContain('text/html');
      expect((await get('/missing.js')).statusCode).toBe(404);
      expect((await get('/%2e%2e/outside')).statusCode).toBe(403);
      await hosting.stop('test');
      await expect(hosting.start({ projectId: 'test', port: site.port, distDir: tmpRoot })).resolves.toMatchObject({
        port: site.port, host: '127.0.0.1',
      });
    } finally {
      agent.destroy();
      await hosting.stopAll();
    }
  });

  it('closes replaced listeners when hosting starts overlap for the same project', async () => {
    fs.writeFileSync(path.join(tmpRoot, 'index.html'), 'test');
    const hosting = new LocalHostingManager();
    const options = { projectId: 'overlap', distDir: tmpRoot, port: 0 };
    try {
      const sites = await Promise.all([hosting.start(options), hosting.start(options)]);
      await hosting.stopAll();
      for (const { port } of sites) {
        await expect(fetch(`http://127.0.0.1:${port}`, { signal: AbortSignal.timeout(1000) })).rejects.toThrow();
      }
    } finally {
      await hosting.stopAll();
    }
  });

  it('bounds stored log lines and cancels queued and active jobs through authenticated requests', async () => {
    const logs: string[] = [];
    appendBuildLogs(logs, Array.from({ length: 550 }, (_, index) => String(index)).join('\n'));
    expect(logs).toHaveLength(500);
    expect(logs[0]).toBe('50');
    expect(logs.at(-1)).toBe('549');

    const queue = new BuildQueue({ concurrency: 1 });
    const { app, pairingToken } = await createBuildAgent({
      dataDir: path.join(tmpRoot, 'data'), workspacesDir: path.join(tmpRoot, 'workspaces'), buildQueue: queue,
    });
    const active = queue.enqueue(signal => new Promise<void>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }), 'active').catch(error => error);
    const queued = queue.enqueue(async () => 'must not run', 'queued').catch(error => error);
    const cancel = (id: string, authenticated = true) => app.inject({
      method: 'DELETE', url: '/api/builds/' + id,
      headers: authenticated ? { authorization: `Bearer ${pairingToken}` } : {},
    });
    try {
      expect((await cancel('queued', false)).statusCode).toBe(401);
      expect((await cancel('queued')).json()).toMatchObject({ status: 'cancelled' });
      expect(await queued).toMatchObject({ code: 'ERR_BUILD_CANCELLED' });
      expect(queue.getStats().queued).toBe(0);
      expect((await cancel('active')).json()).toMatchObject({ status: 'cancelled' });
      expect(await active).toMatchObject({ code: 'ERR_BUILD_CANCELLED' });
      await expect(queue.enqueue(async () => 'next')).resolves.toBe('next');
      expect(queue.getStats().active).toBe(0);
    } finally {
      await app.close();
    }
  });

  it('blocks path traversal (ERR_PATH_TRAVERSAL) in build and hosting requests and serves static dist via local hosting', async () => {
    const workspacesDir = path.join(tmpRoot, 'workspaces');
    const { app, pairingToken } = await createBuildAgent({
      dataDir: path.join(tmpRoot, 'data'),
      workspacesDir,
    });

    try {
      // Traversal attempt in projectId
      const badProj = await app.inject({
        method: 'POST',
        url: '/api/build/web',
        headers: { authorization: `Bearer ${pairingToken}` },
        payload: { projectId: '../escape', files: { 'index.html': '<h1>x</h1>' } },
      });
      expect(badProj.statusCode).toBe(400);
      assertStructuredError(badProj.json(), 'ERR_PATH_TRAVERSAL');

      // Traversal attempt in file path
      const badFile = await app.inject({
        method: 'POST',
        url: '/api/build/web',
        headers: { authorization: `Bearer ${pairingToken}` },
        payload: { projectId: 'app-1', files: { '../../evil.txt': 'bad' } },
      });
      expect(badFile.statusCode).toBe(400);
      assertStructuredError(badFile.json(), 'ERR_PATH_TRAVERSAL');

      // Traversal attempt in file path on Android build route
      const badAndroidFile = await app.inject({
        method: 'POST',
        url: '/api/build/android',
        headers: { authorization: `Bearer ${pairingToken}` },
        payload: { projectId: 'app-1', files: { '../../evil.txt': 'bad' }, target: 'debug-apk' },
      });
      expect(badAndroidFile.statusCode).toBe(400);
      assertStructuredError(badAndroidFile.json(), 'ERR_PATH_TRAVERSAL');

      // Traversal attempt in local hosting start
      const badHostProj = await app.inject({
        method: 'POST',
        url: '/api/host/start',
        headers: { authorization: `Bearer ${pairingToken}` },
        payload: { projectId: '../escape', port: 14568, allowLan: false },
      });
      expect(badHostProj.statusCode).toBe(400);
      assertStructuredError(badHostProj.json(), 'ERR_PATH_TRAVERSAL');

      // Create valid dist directory and test local hosting start/serve/stop
      const distDir = path.join(workspacesDir, 'demo-site', 'dist');
      fs.mkdirSync(distDir, { recursive: true });
      fs.writeFileSync(path.join(distDir, 'index.html'), '<h1>Hello Local Site</h1>', 'utf8');

      const startRes = await app.inject({
        method: 'POST',
        url: '/api/host/start',
        headers: { authorization: `Bearer ${pairingToken}` },
        payload: { projectId: 'demo-site', port: 14567, allowLan: false },
      });
      expect(startRes.statusCode).toBe(200);
      const siteUrl = startRes.json().site.urls[0];
      expect(siteUrl).toContain('http://127.0.0.1:14567');

      const fetched = await fetch(siteUrl);
      expect(fetched.status).toBe(200);
      expect(await fetched.text()).toContain('Hello Local Site');

      const stopRes = await app.inject({
        method: 'POST',
        url: '/api/host/stop',
        headers: { authorization: `Bearer ${pairingToken}` },
        payload: { projectId: 'demo-site' },
      });
      expect(stopRes.statusCode).toBe(200);
      expect(stopRes.json().stopped).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('falls back to npm --version on PATH when sibling npm-cli.js is absent', () => {
    const fakeNodePath = path.join(tmpRoot, 'isolated-bin', 'node');
    const realPathVersion = detectNpmVersion({
      execPath: fakeNodePath,
    });
    expect(realPathVersion).toMatch(/^\d+\.\d+\.\d+/);

    const calls: Array<{ cmd: string; args: string[] }> = [];
    const fallbackVersion = detectNpmVersion({
      platform: 'linux',
      execPath: '/usr/bin/node',
      existsSync: () => false,
      exec: (cmd, args) => {
        calls.push({ cmd, args });
        return { ok: true, output: '10.8.2\n' };
      },
    });
    expect(fallbackVersion).toBe('10.8.2');
    expect(calls).toEqual([{ cmd: 'npm', args: ['--version'] }]);
  });

  it('reports Android remediations without blocking web builds', () => {
    const probe = (major: number, sdkAvailable: boolean) => detectEnvironment(tmpRoot, {
      platform: 'linux',
      env: sdkAvailable ? { ANDROID_HOME: '/test-sdk' } : {},
      existsSync: file => sdkAvailable && file.startsWith('/test-sdk'),
      readdirSync: directory => directory.endsWith('/platforms') ? ['android-34'] : ['34.0.0'],
      exec: command => ({ ok: true, output: command === 'java' ? `openjdk version "${major}.0.1"` : '10.9.0' }),
    });
    const unsupported = probe(25, false);
    expect(unsupported.readyForWebBuild).toBe(true);
    expect(unsupported.readyForAndroidBuild).toBe(false);
    expect(unsupported.remediations).toEqual([
      expect.objectContaining({ code: 'ERR_JDK_UNSUPPORTED', severity: 'error', message: expect.stringContaining('25'), fixCommand: expect.any(String) }),
      expect.objectContaining({ code: 'ERR_ANDROID_SDK_MISSING', severity: 'error', fixCommand: expect.any(String) }),
    ]);
    expect(probe(17, true)).toMatchObject({ readyForAndroidBuild: true, remediations: [] });
    expect(probe(19, true).readyForAndroidBuild).toBe(false);
  });

  it('discovers macOS (~/Library/Android/sdk) and Linux (/opt/android-sdk, /usr/lib/android-sdk) Android SDK paths', () => {
    // Candidate list verification per OS
    const macCandidates = getCandidateAndroidSdkPaths({
      platform: 'darwin',
      homeDir: '/Users/dev',
      env: {},
    });
    expect(macCandidates).toContain('/Users/dev/Library/Android/sdk');

    const linuxCandidates = getCandidateAndroidSdkPaths({
      platform: 'linux',
      homeDir: '/home/dev',
      env: {},
    });
    expect(linuxCandidates).toContain('/opt/android-sdk');
    expect(linuxCandidates).toContain('/usr/lib/android-sdk');
    expect(linuxCandidates).toContain('/home/dev/Android/Sdk');

    const winCandidates = getCandidateAndroidSdkPaths({
      platform: 'win32',
      homeDir: 'C:\\Users\\dev',
      env: {},
    });
    expect(winCandidates).toContain('C:\\Users\\dev\\AppData\\Local\\Android\\Sdk');
    expect(winCandidates).toContain('C:\\Android\\Sdk');

    // Real filesystem discovery for macOS ~/Library/Android/sdk
    const fakeMacHome = path.join(tmpRoot, 'mac-home');
    const macSdk = path.join(fakeMacHome, 'Library', 'Android', 'sdk');
    fs.mkdirSync(path.join(macSdk, 'platforms', 'android-34'), { recursive: true });
    fs.mkdirSync(path.join(macSdk, 'build-tools', '34.0.0'), { recursive: true });
    fs.mkdirSync(path.join(macSdk, 'platform-tools'), { recursive: true });
    fs.writeFileSync(path.join(macSdk, 'platform-tools', 'adb'), '#!/bin/sh\n', 'utf8');

    const macReport = detectEnvironment(path.join(tmpRoot, 'ws-mac'), {
      platform: 'darwin',
      homeDir: fakeMacHome,
      env: {},
      exec: (cmd, args) => {
        if (cmd === 'java' && args[0] === '-version') {
          return { ok: true, output: 'openjdk version "17.0.10" 2024-01-16' };
        }
        if (cmd === 'npm' && args[0] === '--version') {
          return { ok: true, output: '10.9.0' };
        }
        return { ok: false, output: '' };
      },
      execPath: path.join(tmpRoot, 'no-sibling', 'node'),
    });
    expect(macReport.androidSdk.found).toBe(true);
    expect(macReport.androidSdk.sdkPath).toBe(macSdk);
    expect(macReport.androidSdk.adbPath).toBe(path.join(macSdk, 'platform-tools', 'adb'));
    expect(macReport.androidSdk.platforms).toEqual(['android-34']);
    expect(macReport.androidSdk.buildTools).toEqual(['34.0.0']);
    expect(macReport.readyForAndroidBuild).toBe(true);

    // Linux /opt/android-sdk discovery
    const optReport = detectEnvironment(path.join(tmpRoot, 'ws-linux-opt'), {
      platform: 'linux',
      homeDir: path.join(tmpRoot, 'empty-home'),
      env: {},
      existsSync: (p) =>
        p === '/opt/android-sdk' ||
        p === '/opt/android-sdk/platforms' ||
        p === '/opt/android-sdk/build-tools' ||
        p === '/opt/android-sdk/platform-tools/adb',
      readdirSync: (p) => {
        if (p === '/opt/android-sdk/platforms') return ['android-35'];
        if (p === '/opt/android-sdk/build-tools') return ['35.0.0'];
        return [];
      },
      exec: (cmd, args) => {
        if (cmd === 'java' && args[0] === '-version') {
          return { ok: true, output: 'openjdk version "21.0.2" 2024-01-16' };
        }
        if (cmd === 'npm' && args[0] === '--version') {
          return { ok: true, output: '10.9.0' };
        }
        return { ok: false, output: '' };
      },
    });
    expect(optReport.androidSdk.found).toBe(true);
    expect(optReport.androidSdk.sdkPath).toBe('/opt/android-sdk');
    expect(optReport.androidSdk.adbPath).toBe('/opt/android-sdk/platform-tools/adb');
    expect(optReport.readyForAndroidBuild).toBe(true);

    // Linux /usr/lib/android-sdk discovery when /opt/android-sdk is absent
    const usrLibReport = detectEnvironment(path.join(tmpRoot, 'ws-linux-usr'), {
      platform: 'linux',
      homeDir: path.join(tmpRoot, 'empty-home'),
      env: {},
      existsSync: (p) =>
        p === '/usr/lib/android-sdk' ||
        p === '/usr/lib/android-sdk/platforms' ||
        p === '/usr/lib/android-sdk/build-tools' ||
        p === '/usr/lib/android-sdk/platform-tools/adb',
      readdirSync: (p) => {
        if (p === '/usr/lib/android-sdk/platforms') return ['android-34'];
        if (p === '/usr/lib/android-sdk/build-tools') return ['34.0.0'];
        return [];
      },
      exec: (cmd, args) => {
        if (cmd === 'java' && args[0] === '-version') {
          return { ok: true, output: 'openjdk version "17.0.12" 2024-07-16' };
        }
        if (cmd === 'npm' && args[0] === '--version') {
          return { ok: true, output: '10.9.0' };
        }
        return { ok: false, output: '' };
      },
    });
    expect(usrLibReport.androidSdk.found).toBe(true);
    expect(usrLibReport.androidSdk.sdkPath).toBe('/usr/lib/android-sdk');
    expect(usrLibReport.readyForAndroidBuild).toBe(true);
  });

  it('serializes builds in FIFO order (concurrency = 1, maxQueueDepth = 5) and rejects overflow with 429 ERR_BUILD_QUEUE_FULL', async () => {
    // 1. Direct BuildQueue invariants
    const queue = new BuildQueue();
    expect(queue.getStats()).toEqual({
      active: 0,
      queued: 0,
      concurrency: 1,
      maxQueueDepth: 5,
    });

    const gates = Array.from({ length: 6 }, () => createDeferred<void>());
    const started: string[] = [];
    let currentActive = 0;
    let peakActive = 0;

    const jobs = gates.map((gate, idx) =>
      queue.enqueue(async () => {
        currentActive += 1;
        peakActive = Math.max(peakActive, currentActive);
        started.push(`job-${idx + 1}`);
        try {
          await gate.promise;
          return `done-${idx + 1}`;
        } finally {
          currentActive -= 1;
        }
      }),
    );

    expect(queue.getStats()).toMatchObject({ active: 1, queued: 5 });

    // 7th job must reject immediately with ERR_BUILD_QUEUE_FULL (429)
    await expect(queue.enqueue(async () => 'overflow')).rejects.toMatchObject({
      name: 'BuildAgentError',
      code: 'ERR_BUILD_QUEUE_FULL',
      statusCode: 429,
    });

    // Release jobs one by one and confirm FIFO execution
    for (const gate of gates) {
      gate.resolve();
      await Promise.resolve();
    }
    const results = await Promise.all(jobs);
    expect(results).toEqual(['done-1', 'done-2', 'done-3', 'done-4', 'done-5', 'done-6']);
    expect(started).toEqual(['job-1', 'job-2', 'job-3', 'job-4', 'job-5', 'job-6']);
    expect(peakActive).toBe(1);
    expect(queue.getStats()).toMatchObject({ active: 0, queued: 0 });

    // Queue remains healthy and drains FIFO even after a task rejects
    const failingJob = queue.enqueue(async () => {
      throw new Error('simulated build crash');
    });
    const followUpJob = queue.enqueue(async () => 'recovered');
    await expect(failingJob).rejects.toThrow('simulated build crash');
    await expect(followUpJob).resolves.toBe('recovered');
    expect(queue.getStats()).toMatchObject({ active: 0, queued: 0 });

    // 2. End-to-end HTTP queue serialization & 429 overflow test via Fastify routes
    const httpGates = new Map<string, ReturnType<typeof createDeferred<void>>>();
    const httpOrder: string[] = [];
    let httpActive = 0;
    let httpPeakActive = 0;

    const { app, pairingToken } = await createBuildAgent({
      dataDir: path.join(tmpRoot, 'queue-data'),
      workspacesDir: path.join(tmpRoot, 'queue-workspaces'),
      webBuilder: async (opts): Promise<BuildResult> => {
        const projectName = path.basename(opts.workspaceDir);
        httpActive += 1;
        httpPeakActive = Math.max(httpPeakActive, httpActive);
        httpOrder.push(projectName);
        try {
          const gate = httpGates.get(projectName);
          if (gate) await gate.promise;
          return { ok: true, distDir: path.join(opts.workspaceDir, 'dist'), logs: [`built ${projectName}`] };
        } finally {
          httpActive -= 1;
        }
      },
    });

    try {
      const pendingRequests = [];
      for (let i = 1; i <= 6; i++) {
        const projectId = `proj-${i}`;
        httpGates.set(projectId, createDeferred<void>());
        pendingRequests.push(
          app.inject({
            method: 'POST',
            url: '/api/build/web',
            headers: { authorization: `Bearer ${pairingToken}` },
            payload: { projectId, files: { 'index.html': `<h1>${projectId}</h1>` } },
          }),
        );
      }

      // Let request 1 enter active execution and requests 2..6 enter the queue
      await new Promise((r) => setTimeout(r, 20));

      // 7th concurrent request must be rejected with HTTP 429 + ERR_BUILD_QUEUE_FULL
      const overflowWeb = await app.inject({
        method: 'POST',
        url: '/api/build/web',
        headers: { authorization: `Bearer ${pairingToken}` },
        payload: { projectId: 'proj-7', files: { 'index.html': '<h1>overflow</h1>' } },
      });
      expect(overflowWeb.statusCode).toBe(429);
      assertStructuredError(overflowWeb.json(), 'ERR_BUILD_QUEUE_FULL');

      // Web ZIP build hitting the same full queue also gets 429 ERR_BUILD_QUEUE_FULL
      const overflowZip = await app.inject({
        method: 'POST',
        url: '/api/build/web/zip',
        headers: { authorization: `Bearer ${pairingToken}` },
        payload: { projectId: 'proj-zip', files: { 'index.html': '<h1>overflow</h1>' } },
      });
      expect(overflowZip.statusCode).toBe(429);
      assertStructuredError(overflowZip.json(), 'ERR_BUILD_QUEUE_FULL');

      // Android build hitting the same full queue also gets 429 ERR_BUILD_QUEUE_FULL
      const overflowAndroid = await app.inject({
        method: 'POST',
        url: '/api/build/android',
        headers: { authorization: `Bearer ${pairingToken}` },
        payload: { projectId: 'proj-8', files: { 'index.html': '<h1>overflow</h1>' }, target: 'debug-apk' },
      });
      expect(overflowAndroid.statusCode).toBe(429);
      assertStructuredError(overflowAndroid.json(), 'ERR_BUILD_QUEUE_FULL');

      // Release queued builds in order
      for (let i = 1; i <= 6; i++) {
        httpGates.get(`proj-${i}`)?.resolve();
      }
      const completed = await Promise.all(pendingRequests);
      for (const res of completed) {
        expect(res.statusCode).toBe(200);
        expect(res.json().ok).toBe(true);
      }
      expect(httpOrder).toEqual(['proj-1', 'proj-2', 'proj-3', 'proj-4', 'proj-5', 'proj-6']);
      expect(httpPeakActive).toBe(1);
    } finally {
      await app.close();
    }
  });

  it('returns structured error codes (ERR_JDK_UNSUPPORTED, ERR_ANDROID_SDK_MISSING, ERR_BUILD_FAILED) with message and instructions', async () => {
    const baseEnv: EnvironmentReport = {
      platform: 'linux',
      arch: 'x64',
      nodeVersion: process.version,
      npmVersion: '10.9.0',
      java: {
        installed: true,
        versionText: 'openjdk version "17.0.10"',
        majorVersion: 17,
        gradleCompatible: true,
        note: 'JDK 17 detected (compatible with Android Gradle).',
      },
      androidSdk: {
        found: true,
        sdkPath: '/opt/android-sdk',
        adbPath: '/opt/android-sdk/platform-tools/adb',
        platforms: ['android-34'],
        buildTools: ['34.0.0'],
      },
      disk: { freeMb: 10240 },
      readyForWebBuild: true,
      readyForAndroidBuild: true,
      instructions: [],
      remediations: [],
    };

    // 1. ERR_JDK_UNSUPPORTED when JDK version is incompatible (e.g. JDK 23)
    const jdkAgent = await createBuildAgent({
      dataDir: path.join(tmpRoot, 'jdk-data'),
      workspacesDir: path.join(tmpRoot, 'jdk-ws'),
      detectEnv: () => ({
        ...baseEnv,
        java: {
          installed: true,
          versionText: 'openjdk version "23.0.1"',
          majorVersion: 23,
          gradleCompatible: false,
          note: 'Detected JDK 23. Android Gradle recommends JDK 17 or 21.',
        },
        readyForAndroidBuild: false,
        instructions: ['Install JDK 17 or JDK 21 and point JAVA_HOME to it for Android builds (current: JDK 23).'],
      }),
    });

    try {
      const res = await jdkAgent.app.inject({
        method: 'POST',
        url: '/api/build/android',
        headers: { authorization: `Bearer ${jdkAgent.pairingToken}` },
        payload: {
          projectId: 'android-jdk-fail',
          files: { 'index.html': '<h1>app</h1>' },
          target: 'debug-apk',
        },
      });
      expect(res.statusCode).toBe(422);
      assertStructuredError(res.json(), 'ERR_JDK_UNSUPPORTED');
    } finally {
      await jdkAgent.app.close();
    }

    // 2. ERR_ANDROID_SDK_MISSING when JDK 17 is valid but Android SDK is absent
    const sdkAgent = await createBuildAgent({
      dataDir: path.join(tmpRoot, 'sdk-data'),
      workspacesDir: path.join(tmpRoot, 'sdk-ws'),
      detectEnv: () => ({
        ...baseEnv,
        androidSdk: {
          found: false,
          sdkPath: null,
          adbPath: null,
          platforms: [],
          buildTools: [],
        },
        readyForAndroidBuild: false,
        instructions: ['Install Android Studio or Android SDK Command-line Tools and set ANDROID_HOME.'],
      }),
    });

    try {
      const res = await sdkAgent.app.inject({
        method: 'POST',
        url: '/api/build/android',
        headers: { authorization: `Bearer ${sdkAgent.pairingToken}` },
        payload: {
          projectId: 'android-sdk-fail',
          files: { 'index.html': '<h1>app</h1>' },
          target: 'debug-apk',
        },
      });
      expect(res.statusCode).toBe(422);
      assertStructuredError(res.json(), 'ERR_ANDROID_SDK_MISSING');
    } finally {
      await sdkAgent.app.close();
    }

    // 3. ERR_BUILD_FAILED on release-apk missing signing keystore, invalid schema, and failing web build
    const failAgent = await createBuildAgent({
      dataDir: path.join(tmpRoot, 'fail-data'),
      workspacesDir: path.join(tmpRoot, 'fail-ws'),
      detectEnv: () => baseEnv,
      webBuilder: async () => ({
        ok: false,
        code: 'ERR_BUILD_FAILED',
        error: 'Vite compilation error in src/App.tsx',
        message: 'Vite compilation error in src/App.tsx',
        logs: ['error TS2304: Cannot find name Foo'],
        instructions: ['Review the build logs and fix syntax or dependency errors before retrying.'],
      }),
    });

    try {
      const missingKeystore = await failAgent.app.inject({
        method: 'POST',
        url: '/api/build/android',
        headers: { authorization: `Bearer ${failAgent.pairingToken}` },
        payload: {
          projectId: 'android-release-nosign',
          files: { 'index.html': '<h1>app</h1>' },
          target: 'release-apk',
        },
      });
      expect(missingKeystore.statusCode).toBe(422);
      assertStructuredError(missingKeystore.json(), 'ERR_BUILD_FAILED');

      const invalidBody = await failAgent.app.inject({
        method: 'POST',
        url: '/api/build/web',
        headers: { authorization: `Bearer ${failAgent.pairingToken}` },
        payload: { projectId: '', files: {} },
      });
      expect(invalidBody.statusCode).toBe(400);
      assertStructuredError(invalidBody.json(), 'ERR_BUILD_FAILED');

      const failedWeb = await failAgent.app.inject({
        method: 'POST',
        url: '/api/build/web',
        headers: { authorization: `Bearer ${failAgent.pairingToken}` },
        payload: { projectId: 'broken-app', files: { 'index.html': '<h1>broken</h1>' } },
      });
      expect(failedWeb.statusCode).toBe(400);
      assertStructuredError(failedWeb.json(), 'ERR_BUILD_FAILED');

      // BuildAgentError sanity check
      const err = new BuildAgentError({
        code: 'ERR_BUILD_FAILED',
        message: 'Sample build failure',
      });
      expect(err.code).toBe('ERR_BUILD_FAILED');
    } finally {
      await failAgent.app.close();
    }
  });
});
