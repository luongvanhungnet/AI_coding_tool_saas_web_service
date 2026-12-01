import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBuildAgent } from '../src/app.js';

describe('apps/build-agent — pairing auth, sandboxing, env detection & local hosting', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-agent-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('enforces Bearer pairing token (401) and Origin restriction (403)', async () => {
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

      const badToken = await app.inject({
        method: 'GET',
        url: '/api/env',
        headers: { authorization: 'Bearer wrong-token' },
      });
      expect(badToken.statusCode).toBe(401);

      const badOrigin = await app.inject({
        method: 'GET',
        url: '/api/env',
        headers: {
          authorization: `Bearer ${pairingToken}`,
          origin: 'https://evil.example.com',
        },
      });
      expect(badOrigin.statusCode).toBe(403);

      const okEnv = await app.inject({
        method: 'GET',
        url: '/api/env',
        headers: { authorization: `Bearer ${pairingToken}` },
      });
      expect(okEnv.statusCode).toBe(200);
      expect(okEnv.json().nodeVersion).toMatch(/^v\d+/);
    } finally {
      await app.close();
    }
  });

  it('blocks path traversal in build requests and serves static dist via local hosting', async () => {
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

      // Traversal attempt in file path
      const badFile = await app.inject({
        method: 'POST',
        url: '/api/build/web',
        headers: { authorization: `Bearer ${pairingToken}` },
        payload: { projectId: 'app-1', files: { '../../evil.txt': 'bad' } },
      });
      expect(badFile.statusCode).toBe(400);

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
});
