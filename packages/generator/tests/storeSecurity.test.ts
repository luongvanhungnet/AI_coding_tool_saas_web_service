import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { AUTH_COMPANION_SENSITIVE_PROFILE_KEYS } from '@templateforge/core';
import { createProjectFromCompleteTemplate } from '@templateforge/templates';
import { generateFullStackBundle } from '../src/index.js';

function writeBundleToTempDir(files: Record<string, string>, prefix: string): string {
  const tempAppDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  for (const [rel, content] of Object.entries(files)) {
    const dest = path.join(tempAppDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, 'utf8');
  }
  const distDir = path.join(tempAppDir, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(
    path.join(distDir, 'index.html'),
    '<!doctype html><html><body><div id="root">Store</div></body></html>',
    'utf8',
  );
  const rootNodeModules = path.resolve(process.cwd(), 'node_modules');
  fs.symlinkSync(rootNodeModules, path.join(tempAppDir, 'node_modules'), 'junction');
  return tempAppDir;
}

async function getFreePort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForServerReady(baseUrl: string, proc: ChildProcess): Promise<boolean> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (proc.exitCode !== null) return false;
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return true;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

async function waitForExit(proc: ChildProcess, timeoutMs = 4000): Promise<number | null> {
  if (proc.exitCode !== null) return proc.exitCode;
  return new Promise<number | null>((resolve) => {
    const timer = setTimeout(() => resolve(proc.exitCode), timeoutMs);
    proc.once('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
}

async function stopServer(proc: ChildProcess | null): Promise<void> {
  if (!proc) return;
  if (proc.exitCode === null) {
    proc.kill();
    await waitForExit(proc, 4000);
  }
  await new Promise((r) => setTimeout(r, 100));
}

describe('generated store defensive security & spam foundations', () => {
  it('verifies emitted server/security.mjs helpers (rate limiter, origin policy, env creds, validation, revocable DB sessions)', async () => {
    const project = createProjectFromCompleteTemplate('project.clothing_store', 'Security Unit Store');
    const files = generateFullStackBundle(project);
    expect(files['server/security.mjs']).toBeTruthy();

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-sec-unit-'));
    const memDb = new DatabaseSync(':memory:');
    try {
      const secPath = path.join(tempDir, 'server', 'security.mjs');
      fs.mkdirSync(path.dirname(secPath), { recursive: true });
      fs.writeFileSync(secPath, files['server/security.mjs'], 'utf8');

      const sec = await import(pathToFileURL(secPath).href);

      // 1. Bounded per-IP per-route TTL rate limiter
      let clock = 10_000;
      const limiter = sec.createRateLimiter({ now: () => clock, maxEntries: 3 });
      const rule = { max: 2, windowMs: 1000 };

      expect(limiter.check('1.1.1.1', 'login', rule).allowed).toBe(true);
      expect(limiter.check('1.1.1.1', 'login', rule).allowed).toBe(true);
      const blocked = limiter.check('1.1.1.1', 'login', rule);
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);

      // Separate route bucket is isolated
      expect(limiter.check('1.1.1.1', 'reviews', rule).allowed).toBe(true);
      // TTL reset
      clock += 1001;
      expect(limiter.check('1.1.1.1', 'login', rule).allowed).toBe(true);

      // Memory cap enforcement
      limiter.check('2.2.2.2', 'login', rule);
      limiter.check('3.3.3.3', 'login', rule);
      limiter.check('4.4.4.4', 'login', rule);
      expect(limiter.size()).toBeLessThanOrEqual(3);

      // 2. Origin policy & trusted storefront origin
      const trusted = sec.parseTrustedOrigins({
        STOREFRONT_ORIGIN: 'https://shop.trusted.test/store',
        TRUSTED_ORIGINS: 'https://admin.trusted.test',
      });
      expect(trusted.has('https://shop.trusted.test')).toBe(true);
      expect(trusted.has('https://admin.trusted.test')).toBe(true);

      expect(
        sec.evaluateOriginPolicy({
          method: 'POST',
          headers: { host: 'store.example', origin: 'https://store.example' },
          protocol: 'https',
          trustedOrigins: trusted,
        }),
      ).toMatchObject({ allowed: true, corsOrigin: 'https://store.example' });

      expect(
        sec.evaluateOriginPolicy({
          method: 'POST',
          headers: { host: 'store.example', origin: 'https://shop.trusted.test' },
          protocol: 'https',
          trustedOrigins: trusted,
        }),
      ).toMatchObject({ allowed: true, corsOrigin: 'https://shop.trusted.test' });

      expect(
        sec.evaluateOriginPolicy({
          method: 'POST',
          headers: { host: 'store.example', origin: 'https://evil.example' },
          protocol: 'https',
          trustedOrigins: trusted,
        }),
      ).toMatchObject({ allowed: false, status: 403 });

      expect(
        sec.evaluateOriginPolicy({
          method: 'POST',
          headers: { host: 'store.example', origin: 'null' },
          protocol: 'https',
          trustedOrigins: trusted,
        }),
      ).toMatchObject({ allowed: false, status: 403 });

      expect(
        sec.evaluateOriginPolicy({
          method: 'POST',
          headers: { host: 'store.example', 'sec-fetch-site': 'cross-site' },
          protocol: 'https',
          trustedOrigins: trusted,
        }),
      ).toMatchObject({ allowed: false, status: 403 });

      expect(
        sec.evaluateOriginPolicy({
          method: 'POST',
          headers: { host: 'store.example', referer: 'https://evil.example/form' },
          protocol: 'https',
          trustedOrigins: trusted,
        }),
      ).toMatchObject({ allowed: false, status: 403 });

      expect(
        sec.evaluateOriginPolicy({
          method: 'OPTIONS',
          headers: { host: 'store.example', origin: 'https://shop.trusted.test' },
          protocol: 'https',
          trustedOrigins: trusted,
        }),
      ).toMatchObject({ allowed: true, preflight: true, status: 204, corsOrigin: 'https://shop.trusted.test' });

      expect(
        sec.evaluateOriginPolicy({
          method: 'OPTIONS',
          headers: { host: 'store.example', origin: 'https://evil.example' },
          protocol: 'https',
          trustedOrigins: trusted,
        }),
      ).toMatchObject({ allowed: false, preflight: true, status: 403 });

      // Non-browser client without origin/referer/cross-site fetch metadata is allowed
      expect(
        sec.evaluateOriginPolicy({
          method: 'POST',
          headers: { host: '127.0.0.1:4000' },
          protocol: 'http',
          trustedOrigins: trusted,
        }),
      ).toMatchObject({ allowed: true });

      // 3. Production credential checks & demo account gate
      const secretFile = path.join(tempDir, '.server-secret');
      expect(() => sec.loadAuthSecret({ env: { NODE_ENV: 'production' }, secretFile })).toThrow();
      expect(() =>
        sec.loadAuthSecret({ env: { NODE_ENV: 'production', AUTH_SECRET: 'replace-with-a-32-byte-hex-secret' }, secretFile }),
      ).toThrow();
      const prodSecret = sec.loadAuthSecret({
        env: { NODE_ENV: 'production', AUTH_SECRET: 'a'.repeat(32) },
        secretFile,
      });
      expect(prodSecret).toBe('a'.repeat(32));

      expect(() =>
        sec.validateProductionCredentials({
          env: { NODE_ENV: 'production' },
          hasExistingAdmin: false,
        }),
      ).toThrow();
      expect(() =>
        sec.validateProductionCredentials({
          env: {
            NODE_ENV: 'production',
            STORE_ADMIN_EMAIL: 'admin@store.com',
            STORE_ADMIN_PASSWORD: 'Admin1234!',
          },
          hasExistingAdmin: false,
        }),
      ).toThrow();

      expect(sec.shouldBootstrapDemoAccounts({ NODE_ENV: 'production' })).toBe(false);
      expect(sec.shouldBootstrapDemoAccounts({ NODE_ENV: 'development', DISABLE_DEMO_ACCOUNTS: 'true' })).toBe(false);
      expect(sec.shouldBootstrapDemoAccounts({ NODE_ENV: 'development' })).toBe(true);

      // 4. Schema / length / prototype pollution validators
      expect(sec.validateRegisterInput({ name: 'Alice', email: 'alice@example.com', password: 'x'.repeat(129) }).ok).toBe(false);
      expect(sec.validateRegisterInput({ name: 'Alice', email: 'not-an-email', password: 'Password123' }).ok).toBe(false);
      expect(sec.validateLoginInput({ email: 'alice@example.com', password: 'x'.repeat(129) }).ok).toBe(false);
      expect(sec.validateReviewInput({ productId: 'cl_1', rating: 6, comment: 'Great' }).ok).toBe(false);
      expect(sec.validateReviewInput({ productId: 'cl_1', rating: 3.5, comment: 'Great' }).ok).toBe(false);
      expect(sec.validateReviewInput({ productId: 'cl_1', rating: 5, comment: '   ' }).ok).toBe(false);
      expect(sec.validateReviewInput({ productId: 'cl_1', rating: 5, comment: 'x'.repeat(1001) }).ok).toBe(false);

      const polluted = JSON.parse('{"__proto__":{"admin":true},"title":"x"}');
      expect(sec.validateGenericRecordPayload(polluted).ok).toBe(false);

      // 5. Revocable DB sessions & live DB role lookup
      memDb.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT UNIQUE NOT NULL,
          role TEXT NOT NULL DEFAULT 'user',
          salt TEXT NOT NULL,
          hash TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
      sec.ensureSessionSchema(memDb);
      const pw = sec.hashPassword('StrongPassword123');
      memDb
        .prepare('INSERT INTO users (id, name, email, role, salt, hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run('u_1', 'Admin One', 'admin1@example.com', 'admin', pw.salt, pw.hash, new Date().toISOString());

      const sessions = sec.createSessionManager({ db: memDb, secret: 's'.repeat(32), ttlMs: 60_000 });
      const tok = sessions.issueToken({ id: 'u_1', email: 'admin1@example.com', role: 'admin', name: 'Admin One' });
      expect(sessions.authenticate(`Bearer ${tok}`)?.role).toBe('admin');

      // Live DB role update takes effect immediately on existing token
      memDb.prepare('UPDATE users SET role = ? WHERE id = ?').run('user', 'u_1');
      expect(sessions.authenticate(`Bearer ${tok}`)?.role).toBe('user');

      // Revocation immediately invalidates token
      expect(sessions.revoke(`Bearer ${tok}`)).toBe(true);
      expect(sessions.authenticate(`Bearer ${tok}`)).toBeNull();
    } finally {
      memDb.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('enforces defensive security, origin policy, revocable auth, privacy, review checks, and rate limits on generated Fastify server', async () => {
    const project = createProjectFromCompleteTemplate('project.clothing_store', 'VogueThread Security');
    const files = generateFullStackBundle(project);
    const tempAppDir = writeBundleToTempDir(files, 'tf-sec-srv-');
    let serverProc: ChildProcess | null = null;

    try {
      const port = await getFreePort();
      const baseUrl = `http://127.0.0.1:${port}`;
      serverProc = spawn(process.execPath, ['server/index.mjs'], {
        cwd: tempAppDir,
        env: {
          ...process.env,
          PORT: String(port),
          HOST: '127.0.0.1',
          STOREFRONT_ORIGIN: 'https://shop.trusted.test',
          RATE_LIMIT_LOGIN_MAX: '5',
          RATE_LIMIT_REGISTER_MAX: '5',
          RATE_LIMIT_REVIEW_MAX: '5',
        },
        stdio: 'pipe',
      });

      const ready = await waitForServerReady(baseUrl, serverProc);
      expect(ready).toBe(true);

      // 1. Security response headers compatible with Vite/Tailwind/React & image policy
      const rootRes = await fetch(`${baseUrl}/`);
      expect(rootRes.status).toBe(200);
      const csp = rootRes.headers.get('content-security-policy') || '';
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("style-src 'self' 'unsafe-inline'");
      expect(csp).toContain("img-src 'self' data: blob: https:");
      expect(rootRes.headers.get('x-content-type-options')).toBe('nosniff');
      expect(rootRes.headers.get('x-frame-options')).toBe('DENY');
      expect(rootRes.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
      expect(rootRes.headers.get('permissions-policy')).toBeTruthy();
      expect(rootRes.headers.get('cross-origin-opener-policy')).toBe('same-origin');

      const bootRes = await fetch(`${baseUrl}/api/bootstrap`);
      expect(bootRes.status).toBe(200);
      expect(bootRes.headers.get('cache-control')).toBe('no-store');

      // 2. Bounded request body (> 128 KiB -> 413 generic error)
      const hugeRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'a@b.com', password: 'x'.repeat(140 * 1024) }),
      });
      expect(hugeRes.status).toBe(413);
      const hugeJson = (await hugeRes.json()) as { ok: boolean; error: string };
      expect(hugeJson.ok).toBe(false);
      expect(hugeJson.error).not.toMatch(/stack|FST_ERR/i);

      // 3. Explicit origin policy for mutating browser requests
      const evilOriginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example',
        },
        body: JSON.stringify({ email: 'admin@store.com', password: 'Admin1234!' }),
      });
      expect(evilOriginRes.status).toBe(403);

      const trustedOriginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://shop.trusted.test',
        },
        body: JSON.stringify({ email: 'admin@store.com', password: 'Admin1234!' }),
      });
      expect(trustedOriginRes.status).toBe(200);
      expect(trustedOriginRes.headers.get('access-control-allow-origin')).toBe('https://shop.trusted.test');
      expect(trustedOriginRes.headers.get('vary')).toContain('Origin');

      // 4. Register/login input validation & non-escalated role
      const badReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Bad', email: 'bad-email', password: 'Password123' }),
      });
      expect(badReg.status).toBe(400);

      const longPwReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Long', email: 'long@example.com', password: 'p'.repeat(129) }),
      });
      expect(longPwReg.status).toBe(400);

      const regAliceRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Alice Security',
          email: 'alice.sec@example.com',
          password: 'Password123',
          role: 'admin',
        }),
      });
      expect(regAliceRes.status).toBe(200);
      const regAliceData = (await regAliceRes.json()) as { ok: boolean; user: { role: string }; token: string };
      expect(regAliceData.user.role).toBe('user');

      const regBobRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Bob Buyer',
          email: 'bob.sec@example.com',
          password: 'Password123',
        }),
      });
      expect(regBobRes.status).toBe(200);
      const regBobData = (await regBobRes.json()) as { token: string };

      // 5. Revocable bearer auth on logout
      const meBefore = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${regAliceData.token}` },
      });
      expect(meBefore.status).toBe(200);

      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${regAliceData.token}` },
      });
      expect(logoutRes.status).toBe(200);

      const meAfter = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${regAliceData.token}` },
      });
      expect(meAfter.status).toBe(401);

      // Re-login Alice for cross-user checks
      const aliceLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'alice.sec@example.com', password: 'Password123' }),
      });
      const aliceToken = ((await aliceLoginRes.json()) as { token: string }).token;

      // 6. Live DB role authorization check for existing bearer token
      const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@store.com', password: 'Admin1234!' }),
      });
      const adminToken = ((await adminLoginRes.json()) as { token: string }).token;

      expect(
        (await fetch(`${baseUrl}/api/admin/analytics`, { headers: { Authorization: `Bearer ${adminToken}` } })).status,
      ).toBe(200);

      const sqliteDb = new DatabaseSync(path.join(tempAppDir, 'server', 'app-data.sqlite'));
      try {
        sqliteDb.prepare('UPDATE users SET role = ? WHERE email = ?').run('user', 'admin@store.com');
        const demotedAnalytics = await fetch(`${baseUrl}/api/admin/analytics`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        expect(demotedAnalytics.status).toBe(403);
        sqliteDb.prepare('UPDATE users SET role = ? WHERE email = ?').run('admin', 'admin@store.com');
      } finally {
        sqliteDb.close();
      }

      // 7. Guest checkout preserved; order reads protected by authenticated owner/admin
      const guestCheckout = await fetch(`${baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Guest Shopper',
          customerEmail: 'guest@example.com',
          shippingAddress: '10 Guest Lane',
          items: [{ productId: 'cl_1', quantity: 1 }],
        }),
      });
      expect(guestCheckout.status).toBe(200);

      const bobOrderRes = await fetch(`${baseUrl}/api/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${regBobData.token}`,
        },
        body: JSON.stringify({
          customerName: 'Bob Buyer',
          customerEmail: 'bob.sec@example.com',
          shippingAddress: '20 Bob Ave',
          items: [{ productId: 'cl_1', quantity: 1 }],
        }),
      });
      expect(bobOrderRes.status).toBe(200);
      const bobOrderId = ((await bobOrderRes.json()) as { order: { id: string } }).order.id;

      expect((await fetch(`${baseUrl}/api/orders/${bobOrderId}`)).status).toBe(401);
      expect(
        (await fetch(`${baseUrl}/api/orders/${bobOrderId}`, { headers: { Authorization: `Bearer ${aliceToken}` } })).status,
      ).toBe(403);
      expect(
        (await fetch(`${baseUrl}/api/orders/${bobOrderId}`, { headers: { Authorization: `Bearer ${regBobData.token}` } })).status,
      ).toBe(200);
      expect(
        (await fetch(`${baseUrl}/api/orders/${bobOrderId}`, { headers: { Authorization: `Bearer ${adminToken}` } })).status,
      ).toBe(200);

      // 8. Review validation, product existence check, authenticated author, and 429 Retry-After rate limiting
      const anonReview = await fetch(`${baseUrl}/api/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: 'cl_1', rating: 5, comment: 'Anon spam' }),
      });
      expect(anonReview.status).toBe(401);

      const missingProdReview = await fetch(`${baseUrl}/api/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ productId: 'no_such_product', rating: 5, comment: 'Nice!' }),
      });
      expect(missingProdReview.status).toBe(404);

      const badRatingReview = await fetch(`${baseUrl}/api/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ productId: 'cl_1', rating: 6, comment: 'Too high' }),
      });
      expect(badRatingReview.status).toBe(400);

      const validReviewRes = await fetch(`${baseUrl}/api/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ productId: 'cl_1', rating: 5, comment: 'Great coat!', author: 'Spoofed Name' }),
      });
      expect(validReviewRes.status).toBe(200);
      const validReviewData = (await validReviewRes.json()) as { review: { author: string } };
      expect(validReviewData.review.author).toBe('Alice Security');

      // 3rd mutating request to /api/reviews within window hits RATE_LIMIT_REVIEW_MAX=2
      const secondValidReview = await fetch(`${baseUrl}/api/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ productId: 'cl_1', rating: 4, comment: 'Still warm' }),
      });
      expect(secondValidReview.status).toBe(200);

      const rateLimitedReview = await fetch(`${baseUrl}/api/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ productId: 'cl_1', rating: 5, comment: 'Spam 3' }),
      });
      expect(rateLimitedReview.status).toBe(429);
      const retryAfter = Number(rateLimitedReview.headers.get('retry-after'));
      expect(Number.isFinite(retryAfter) && retryAfter >= 1).toBe(true);
      const rateLimitBody = (await rateLimitedReview.json()) as { ok: boolean; error: string };
      expect(rateLimitBody.ok).toBe(false);
      expect(rateLimitBody.error).not.toMatch(/127\.0\.0\.1|alice|cl_1/i);

      // 9. Generic /api/collections/:collectionId/records privacy/admin enforcement
      expect((await fetch(`${baseUrl}/api/collections/products/records`)).status).toBe(200);
      expect((await fetch(`${baseUrl}/api/collections/orders/records`)).status).toBe(401);
      expect((await fetch(`${baseUrl}/api/collections/customers/records`)).status).toBe(401);
      expect(
        (await fetch(`${baseUrl}/api/collections/orders/records`, { headers: { Authorization: `Bearer ${aliceToken}` } })).status,
      ).toBe(403);
      expect(
        (
          await fetch(`${baseUrl}/api/collections/custom/records`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
            body: JSON.stringify({ title: 'nope' }),
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await fetch(`${baseUrl}/api/collections/products/records`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
            body: JSON.stringify({ name: 'Bypass' }),
          })
        ).status,
      ).toBe(405);
    } finally {
      await stopServer(serverProc);
      fs.rmSync(tempAppDir, { recursive: true, force: true });
    }
  }, 45000);

  it('requires configured credentials and disables public demo bootstrap in production mode', async () => {
    const project = createProjectFromCompleteTemplate('project.clothing_store', 'VogueThread Prod');
    const files = generateFullStackBundle(project);
    const tempAppDir = writeBundleToTempDir(files, 'tf-sec-prod-');
    let failProc: ChildProcess | null = null;
    let okProc: ChildProcess | null = null;

    try {
      const portFail = await getFreePort();
      failProc = spawn(process.execPath, ['server/index.mjs'], {
        cwd: tempAppDir,
        env: {
          ...process.env,
          NODE_ENV: 'production',
          PORT: String(portFail),
          HOST: '127.0.0.1',
        },
        stdio: 'pipe',
      });
      const failCode = await waitForExit(failProc, 5000);
      expect(failCode).not.toBe(0);
      expect(failCode).not.toBeNull();

      const portOk = await getFreePort();
      const baseUrl = `http://127.0.0.1:${portOk}`;
      okProc = spawn(process.execPath, ['server/index.mjs'], {
        cwd: tempAppDir,
        env: {
          ...process.env,
          NODE_ENV: 'production',
          PORT: String(portOk),
          HOST: '127.0.0.1',
          AUTH_SECRET: 'prod-secret-key-with-at-least-32-chars-1234',
          STORE_ADMIN_EMAIL: 'owner@voguethread.example',
          STORE_ADMIN_PASSWORD: 'StrongProductionPass2026!',
        },
        stdio: 'pipe',
      });

      const ready = await waitForServerReady(baseUrl, okProc);
      expect(ready).toBe(true);

      // Demo account bootstrap disabled in production
      const demoLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@store.com', password: 'Admin1234!' }),
      });
      expect(demoLogin.status).toBe(401);

      // Configured admin credentials work
      const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'owner@voguethread.example', password: 'StrongProductionPass2026!' }),
      });
      expect(adminLogin.status).toBe(200);
      const adminData = (await adminLogin.json()) as { ok: boolean; user: { role: string } };
      expect(adminData.ok).toBe(true);
      expect(adminData.user.role).toBe('admin');
    } finally {
      await stopServer(failProc);
      await stopServer(okProc);
      fs.rmSync(tempAppDir, { recursive: true, force: true });
    }
  }, 45000);

  it('verifies emitted request-id validation, Pino log redaction paths, URL sanitization, and DB readiness probe (200 healthy & 503 unavailable)', async () => {
    const project = createProjectFromCompleteTemplate('project.clothing_store', 'Logging Unit Store');
    const files = generateFullStackBundle(project);
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-log-unit-'));
    const memDb = new DatabaseSync(':memory:');

    try {
      const secPath = path.join(tempDir, 'server', 'security.mjs');
      fs.mkdirSync(path.dirname(secPath), { recursive: true });
      fs.writeFileSync(secPath, files['server/security.mjs'], 'utf8');

      const sec = await import(pathToFileURL(secPath).href);

      // 1. x-request-id validation (safe charset, max 64 chars)
      expect(sec.REQUEST_ID_HEADER).toBe('x-request-id');
      expect(sec.resolveRequestId('req_Trace-01.abc')).toBe('req_Trace-01.abc');
      expect(sec.resolveRequestId('a'.repeat(64))).toBe('a'.repeat(64));

      const overlong = sec.resolveRequestId('a'.repeat(65));
      expect(overlong).not.toBe('a'.repeat(65));
      expect(overlong.length).toBeLessThanOrEqual(64);
      expect(overlong).toMatch(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/);

      const unsafe = sec.resolveRequestId('bad id\r\nX-Injected: true');
      expect(unsafe).not.toContain('\r');
      expect(unsafe).not.toContain('\n');
      expect(unsafe).not.toContain(' ');
      expect(unsafe).toMatch(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/);

      // 2. Redaction paths configuration includes all required paths
      expect(sec.STORE_LOG_REDACT_PATHS).toEqual(
        expect.arrayContaining([
          'req.headers.authorization',
          'req.headers.cookie',
          '*.password',
          '*.apiKey',
          '*.vnp_SecureHash',
        ]),
      );

      // 3. URL sanitization redacts vnp_SecureHash, apiKey, password, email query params
      const sanitizedUrl = sec.sanitizeUrlForLog(
        '/api/payments/vnpay/ipn?vnp_TxnRef=TXN123&vnp_Amount=10000&vnp_SecureHash=deadbeef0123456789&apiKey=sk-query-secret',
      );
      expect(sanitizedUrl).toContain('vnp_TxnRef=TXN123');
      expect(sanitizedUrl).toContain('vnp_SecureHash=[REDACTED]');
      expect(sanitizedUrl).toContain('apiKey=[REDACTED]');
      expect(sanitizedUrl).not.toContain('deadbeef0123456789');
      expect(sanitizedUrl).not.toContain('sk-query-secret');

      // 4. Real Fastify Pino logger with emitted buildFastifyLoggerOptions redacts all secret paths
      const logStream = new PassThrough();
      const rawChunks: string[] = [];
      logStream.on('data', (chunk) => rawChunks.push(chunk.toString('utf8')));

      const app = Fastify({
        requestIdHeader: false,
        genReqId: (req) => sec.resolveRequestId(req.headers?.[sec.REQUEST_ID_HEADER]),
        logger: sec.buildFastifyLoggerOptions({ env: { LOG_LEVEL: 'info' }, stream: logStream }),
      });

      app.addHook('onSend', async (req, reply, payload) => {
        reply.header(sec.REQUEST_ID_HEADER, req.id);
        return payload;
      });

      memDb.exec(
        'CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL);',
      );
      memDb
        .prepare('INSERT INTO schema_migrations (id, checksum, applied_at) VALUES (?, ?, ?)')
        .run('001_init.sql', 'a'.repeat(64), '2026-01-01T00:00:00.000Z');
      memDb
        .prepare('INSERT INTO schema_migrations (id, checksum, applied_at) VALUES (?, ?, ?)')
        .run('002_support.sql', 'b'.repeat(64), '2026-01-01T00:00:00.000Z');

      app.get('/api/health/ready', async (_req, reply) => {
        const readiness = sec.checkDatabaseReadiness(memDb);
        return reply.status(readiness.statusCode).send(readiness.body);
      });

      app.post('/api/probe-redact', async (req) => {
        req.log.info(
          {
            loginPayload: { password: 'MySecretPassword!99' },
            chatPayload: { apiKey: 'sk-probe-apikey-999' },
            vnpayPayload: { vnp_SecureHash: 'ff00aa11bb22cc33dd44ee55' },
          },
          'probe redaction check',
        );
        return { ok: true };
      });

      // Probe redaction on Fastify inject
      const probeRes = await app.inject({
        method: 'POST',
        url: '/api/probe-redact?vnp_SecureHash=queryhash987654321',
        headers: {
          authorization: 'Bearer probe-bearer-secret-xyz',
          cookie: 'sid=probe-cookie-secret-xyz',
          'x-request-id': 'req-unit-probe-1',
        },
        payload: { ok: true },
      });
      expect(probeRes.statusCode).toBe(200);
      expect(probeRes.headers['x-request-id']).toBe('req-unit-probe-1');

      // Healthy /api/health/ready -> 200
      const readyOk = await app.inject({
        method: 'GET',
        url: '/api/health/ready',
        headers: { 'x-request-id': 'req-ready-ok' },
      });
      expect(readyOk.statusCode).toBe(200);
      expect(readyOk.headers['x-request-id']).toBe('req-ready-ok');
      expect(readyOk.json()).toEqual({ ok: true, db: 'ok', migrationsApplied: 2 });

      // Close SQLite DB -> /api/health/ready returns 503 with no PII/credentials/error internals
      memDb.close();
      const readyDown = await app.inject({
        method: 'GET',
        url: '/api/health/ready',
        headers: { 'x-request-id': 'req-ready-down' },
      });
      expect(readyDown.statusCode).toBe(503);
      expect(readyDown.headers['x-request-id']).toBe('req-ready-down');
      expect(readyDown.json()).toEqual({ ok: false, db: 'unavailable', migrationsApplied: 0 });
      expect(readyDown.body).not.toMatch(/sqlite|password|secret|stack|\/tmp/i);

      await app.close();

      const allLogText = rawChunks.join('');
      const logLines = allLogText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      expect(logLines.length).toBeGreaterThanOrEqual(4);
      const parsedLogs = logLines.map((line) => JSON.parse(line) as Record<string, any>);

      // Verify structured correlation IDs and redaction markers
      const probeLogs = parsedLogs.filter((entry) => entry.reqId === 'req-unit-probe-1');
      expect(probeLogs.length).toBeGreaterThanOrEqual(2);
      const probeReqLog = probeLogs.find((entry) => entry.req?.headers);
      expect(probeReqLog?.req?.headers?.authorization).toBe('[REDACTED]');
      expect(probeReqLog?.req?.headers?.cookie).toBe('[REDACTED]');
      const customProbeLog = probeLogs.find((entry) => entry.msg === 'probe redaction check');
      expect(customProbeLog?.loginPayload?.password).toBe('[REDACTED]');
      expect(customProbeLog?.chatPayload?.apiKey).toBe('[REDACTED]');
      expect(customProbeLog?.vnpayPayload?.vnp_SecureHash).toBe('[REDACTED]');

      // Zero raw secret leakage across all captured log output
      for (const secret of [
        'MySecretPassword!99',
        'sk-probe-apikey-999',
        'ff00aa11bb22cc33dd44ee55',
        'queryhash987654321',
        'probe-bearer-secret-xyz',
        'probe-cookie-secret-xyz',
      ]) {
        expect(allLogText).not.toContain(secret);
      }
    } finally {
      try {
        memDb.close();
      } catch {
        // already closed
      }
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('propagates/generates x-request-id, serves /api/health/ready, and leaks zero secrets in structured JSON logs across login, VNPay callback, and support-chat requests', async () => {
    const project = createProjectFromCompleteTemplate('project.clothing_store', 'Observability Store');
    project.theme.currency = 'VND';
    project.theme.locale = 'vi-VN';
    const productsCol = project.collections.find((c) => c.id === 'products');
    if (productsCol) {
      productsCol.seedData = productsCol.seedData.map((row) => ({ ...row, price: 250000, stock: 10 }));
    }
    const files = generateFullStackBundle(project);
    const tempAppDir = writeBundleToTempDir(files, 'tf-sec-obs-');

    const VNPAY_HASH_SECRET = 'vnpay-test-hash-secret-9988776655';
    const DEEPSEEK_API_KEY = 'sk-test-deepseek-secret-44332211';
    const AUTH_SECRET = 'auth-test-secret-key-at-least-32-chars-9999';
    const COOKIE_SECRET = 'session_id=cookie_super_secret_value_888';
    const CLIENT_API_KEY = 'sk-client-body-secret-776655';

    // Start a local loopback mock for DeepSeek Chat Completions so /api/support-chat runs end-to-end
    const mockDeepSeek = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    answered: true,
                    answer: 'Free shipping applies for qualifying orders per store policy.',
                    citationIds: ['shipping-policy'],
                  }),
                },
              },
            ],
          }),
        );
      });
    });

    await new Promise<void>((resolve) => mockDeepSeek.listen(0, '127.0.0.1', () => resolve()));
    const mockAddr = mockDeepSeek.address();
    const mockPort = typeof mockAddr === 'object' && mockAddr ? mockAddr.port : 0;
    const mockBaseUrl = `http://127.0.0.1:${mockPort}`;

    let serverProc: ChildProcess | null = null;
    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];

    try {
      const port = await getFreePort();
      const baseUrl = `http://127.0.0.1:${port}`;
      serverProc = spawn(process.execPath, ['server/index.mjs'], {
        cwd: tempAppDir,
        env: {
          ...process.env,
          PORT: String(port),
          HOST: '127.0.0.1',
          LOG_LEVEL: 'info',
          AUTH_SECRET,
          VNPAY_TMN_CODE: 'TESTTMN01',
          VNPAY_HASH_SECRET,
          VNPAY_PAYMENT_URL: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
          VNPAY_RETURN_URL: `${baseUrl}/api/payments/vnpay/return`,
          DEEPSEEK_API_KEY,
          DEEPSEEK_BASE_URL: mockBaseUrl,
          SUPPORT_CHAT_ALLOWED_BASE_URLS: mockBaseUrl,
        },
        stdio: 'pipe',
      });
      serverProc.stdout?.on('data', (chunk) => stdoutChunks.push(chunk.toString('utf8')));
      serverProc.stderr?.on('data', (chunk) => stderrChunks.push(chunk.toString('utf8')));

      const ready = await waitForServerReady(baseUrl, serverProc);
      expect(ready).toBe(true);

      // 1. GET /api/health/ready returns 200 with { ok: true, db: 'ok', migrationsApplied: <n> }
      const readyReqId = 'req-ready-check-001';
      const readyRes = await fetch(`${baseUrl}/api/health/ready`, {
        headers: { 'x-request-id': readyReqId },
      });
      expect(readyRes.status).toBe(200);
      expect(readyRes.headers.get('x-request-id')).toBe(readyReqId);
      const readyJson = (await readyRes.json()) as { ok: boolean; db: string; migrationsApplied: number };
      expect(readyJson).toEqual({ ok: true, db: 'ok', migrationsApplied: 3 });

      // 2. Omitted x-request-id generates safe correlation ID; invalid x-request-id is rejected and replaced
      const genRes = await fetch(`${baseUrl}/api/health`);
      const generatedId = genRes.headers.get('x-request-id') || '';
      expect(generatedId).toMatch(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/);

      const badHeaderVal = 'invalid request id; with spaces & >64 ' + 'x'.repeat(40);
      const sanitizedRes = await fetch(`${baseUrl}/api/health`, {
        headers: { 'x-request-id': badHeaderVal },
      });
      const replacementId = sanitizedRes.headers.get('x-request-id') || '';
      expect(replacementId).not.toBe(badHeaderVal);
      expect(replacementId).toMatch(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/);

      // 3. Authenticated login + /api/auth/me with Authorization & Cookie headers
      const loginReqId = 'req-auth-login-002';
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: COOKIE_SECRET,
          'x-request-id': loginReqId,
        },
        body: JSON.stringify({ email: 'admin@store.com', password: 'Admin1234!' }),
      });
      expect(loginRes.status).toBe(200);
      expect(loginRes.headers.get('x-request-id')).toBe(loginReqId);
      const loginData = (await loginRes.json()) as { ok: boolean; token: string };
      expect(loginData.ok).toBe(true);
      const authToken = loginData.token;

      const meReqId = 'req-auth-me-003';
      const meRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
          Cookie: COOKIE_SECRET,
          'x-request-id': meReqId,
        },
      });
      expect(meRes.status).toBe(200);
      expect(meRes.headers.get('x-request-id')).toBe(meReqId);

      // 4. VNPay callback (IPN + return) with real HMAC-SHA512 vnp_SecureHash
      const vnpParams: Record<string, string> = {
        vnp_Amount: '25000000',
        vnp_BankCode: 'NCB',
        vnp_ResponseCode: '00',
        vnp_TmnCode: 'TESTTMN01',
        vnp_TransactionNo: '14001234',
        vnp_TransactionStatus: '00',
        vnp_TxnRef: 'VNP_OBS_TXN_001',
      };
      const signData = Object.keys(vnpParams)
        .sort()
        .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(vnpParams[k]).replace(/%20/g, '+')}`)
        .join('&');
      const vnpSecureHash = crypto
        .createHmac('sha512', VNPAY_HASH_SECRET)
        .update(Buffer.from(signData, 'utf8'))
        .digest('hex');

      const vnpIpnReqId = 'req-vnpay-ipn-004';
      const vnpIpnRes = await fetch(
        `${baseUrl}/api/payments/vnpay/ipn?${signData}&vnp_SecureHash=${vnpSecureHash}`,
        { headers: { 'x-request-id': vnpIpnReqId } },
      );
      expect(vnpIpnRes.status).toBe(200);
      expect(vnpIpnRes.headers.get('x-request-id')).toBe(vnpIpnReqId);

      const vnpReturnReqId = 'req-vnpay-return-005';
      const vnpReturnRes = await fetch(
        `${baseUrl}/api/payments/vnpay/return?${signData}&vnp_SecureHash=${vnpSecureHash}&format=json`,
        { headers: { 'x-request-id': vnpReturnReqId } },
      );
      expect(vnpReturnRes.status).toBe(200);
      expect(vnpReturnRes.headers.get('x-request-id')).toBe(vnpReturnReqId);

      // 5. Support-chat request with Authorization, Cookie, and apiKey in payload
      const chatReqId = 'req-support-chat-006';
      const chatRes = await fetch(`${baseUrl}/api/support-chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          Cookie: COOKIE_SECRET,
          'x-request-id': chatReqId,
        },
        body: JSON.stringify({
          question: 'What is the shipping policy?',
          apiKey: CLIENT_API_KEY,
        }),
      });
      expect(chatRes.status).toBe(200);
      expect(chatRes.headers.get('x-request-id')).toBe(chatReqId);

      await stopServer(serverProc);
      serverProc = null;

      // Inspect captured structured JSON log output
      const stdoutText = stdoutChunks.join('');
      const stderrText = stderrChunks.join('');
      const combinedLogs = `${stdoutText}\n${stderrText}`;
      const jsonLines = stdoutText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      expect(jsonLines.length).toBeGreaterThanOrEqual(12);

      // Every stdout line must be valid structured JSON
      const parsedEntries = jsonLines.map((line) => JSON.parse(line) as Record<string, any>);

      // Every request correlation ID must appear in structured logs
      for (const expectedId of [
        readyReqId,
        generatedId,
        replacementId,
        loginReqId,
        meReqId,
        vnpIpnReqId,
        vnpReturnReqId,
        chatReqId,
      ]) {
        expect(parsedEntries.some((entry) => entry.reqId === expectedId)).toBe(true);
      }

      // Verify redacted markers are present for Authorization, Cookie, and vnp_SecureHash
      const meIncoming = parsedEntries.find((e) => e.reqId === meReqId && e.req?.headers);
      expect(meIncoming?.req?.headers?.authorization).toBe('[REDACTED]');
      expect(meIncoming?.req?.headers?.cookie).toBe('[REDACTED]');

      const vnpIncoming = parsedEntries.find((e) => e.reqId === vnpIpnReqId && e.req?.url);
      expect(vnpIncoming?.req?.url).toContain('vnp_SecureHash=[REDACTED]');

      // Assert zero leakage of any secret, credential, invalid request-id, or PII
      for (const forbidden of [
        'Admin1234!',
        authToken,
        COOKIE_SECRET,
        'cookie_super_secret_value_888',
        VNPAY_HASH_SECRET,
        vnpSecureHash,
        DEEPSEEK_API_KEY,
        CLIENT_API_KEY,
        AUTH_SECRET,
        'admin@store.com',
        badHeaderVal,
      ]) {
        expect(combinedLogs).not.toContain(forbidden);
      }
    } finally {
      await stopServer(serverProc);
      await new Promise<void>((resolve) => mockDeepSeek.close(() => resolve()));
      fs.rmSync(tempAppDir, { recursive: true, force: true });
    }
  }, 45000);

  it('verifies constant-time password hashing, explicit session expiration, logout revocation, and clean user profiles in emitted security + auth companion modules (T34)', async () => {
    const project = createProjectFromCompleteTemplate('project.clothing_store', 'Auth Companion Unit Store');
    const files = generateFullStackBundle(project);
    expect(files['server/security.mjs']).toBeTruthy();
    expect(files['src/components/AuthCompanion.tsx']).toBeTruthy();
    expect(files['src/components/AuthCompanion.tsx']).toMatch(/session\|expired\|revoked/i);

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-auth-t34-unit-'));
    const memDb = new DatabaseSync(':memory:');
    const timingSpy = vi.spyOn(crypto, 'timingSafeEqual');

    try {
      const secPath = path.join(tempDir, 'server', 'security.mjs');
      fs.mkdirSync(path.dirname(secPath), { recursive: true });
      fs.writeFileSync(secPath, files['server/security.mjs'], 'utf8');

      const sec = await import(pathToFileURL(secPath).href);

      // 1. Constant-time password verify on equal-length buffers & invalid password/hash rejection
      const pw = sec.hashPassword('CorrectStorePass#2026');
      expect(pw.salt).toMatch(/^[0-9a-f]{32}$/);
      expect(pw.hash).toMatch(/^[0-9a-f]{64}$/);

      timingSpy.mockClear();
      expect(sec.verifyPassword('CorrectStorePass#2026', pw.salt, pw.hash)).toBe(true);
      expect(timingSpy).toHaveBeenCalledTimes(1);
      expect(timingSpy.mock.calls[0][0].byteLength).toBe(32);
      expect(timingSpy.mock.calls[0][1].byteLength).toBe(32);

      timingSpy.mockClear();
      expect(sec.verifyPassword('WrongStorePass#2026', pw.salt, pw.hash)).toBe(false);
      expect(timingSpy).toHaveBeenCalledTimes(1);
      expect(timingSpy.mock.calls[0][0].byteLength).toBe(32);
      expect(timingSpy.mock.calls[0][1].byteLength).toBe(32);

      // Unequal length / empty / non-string expected hashes fail safely without RangeError
      timingSpy.mockClear();
      expect(sec.verifyPassword('CorrectStorePass#2026', pw.salt, pw.hash.slice(0, 32))).toBe(false);
      expect(sec.verifyPassword('CorrectStorePass#2026', pw.salt, '')).toBe(false);
      expect(sec.verifyPassword(null, pw.salt, pw.hash)).toBe(false);
      expect(timingSpy).not.toHaveBeenCalled();

      // 2. Explicit session expiration (token exp & DB expires_at) and revocation
      memDb.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT UNIQUE NOT NULL,
          role TEXT NOT NULL DEFAULT 'user',
          salt TEXT NOT NULL,
          hash TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
      sec.ensureSessionSchema(memDb);
      memDb
        .prepare('INSERT INTO users (id, name, email, role, salt, hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run('u_t34', 'T34 Member', 'member@example.com', 'user', pw.salt, pw.hash, '2026-01-01T00:00:00.000Z');

      const secret = 'k'.repeat(32);
      // Already-expired token (ttlMs <= 0) is rejected immediately
      const expiredMgr = sec.createSessionManager({ db: memDb, secret, ttlMs: -1000 });
      const alreadyExpiredTok = expiredMgr.issueToken({
        id: 'u_t34',
        email: 'member@example.com',
        role: 'user',
        name: 'T34 Member',
      });
      expect(expiredMgr.authenticate(`Bearer ${alreadyExpiredTok}`)).toBeNull();

      // Short-lived token succeeds before expiry and fails once past expiresAt
      const shortMgr = sec.createSessionManager({ db: memDb, secret, ttlMs: 35 });
      const shortTok = shortMgr.issueToken({
        id: 'u_t34',
        email: 'member@example.com',
        role: 'user',
        name: 'T34 Member',
      });
      const authedBefore = shortMgr.authenticate(`Bearer ${shortTok}`);
      expect(authedBefore).toEqual({
        id: 'u_t34',
        name: 'T34 Member',
        email: 'member@example.com',
        role: 'user',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      for (const forbiddenKey of AUTH_COMPANION_SENSITIVE_PROFILE_KEYS) {
        expect(Object.prototype.hasOwnProperty.call(authedBefore, forbiddenKey)).toBe(false);
      }

      await new Promise((r) => setTimeout(r, 50));
      expect(shortMgr.authenticate(`Bearer ${shortTok}`)).toBeNull();

      // Long-lived token whose SQLite sessions.expires_at is moved to the past is rejected
      const longMgr = sec.createSessionManager({ db: memDb, secret, ttlMs: 60_000 });
      const dbExpireTok = longMgr.issueToken({
        id: 'u_t34',
        email: 'member@example.com',
        role: 'user',
        name: 'T34 Member',
      });
      expect(longMgr.authenticate(`Bearer ${dbExpireTok}`)).toBeTruthy();
      memDb.prepare('UPDATE sessions SET expires_at = ? WHERE user_id = ?').run(Date.now() - 5000, 'u_t34');
      expect(longMgr.authenticate(`Bearer ${dbExpireTok}`)).toBeNull();

      // Revocation invalidates token and idempotent second revoke returns false
      const revTok = longMgr.issueToken({
        id: 'u_t34',
        email: 'member@example.com',
        role: 'user',
        name: 'T34 Member',
      });
      expect(longMgr.authenticate(`Bearer ${revTok}`)).toBeTruthy();
      expect(longMgr.revoke(`Bearer ${revTok}`)).toBe(true);
      expect(longMgr.revoke(`Bearer ${revTok}`)).toBe(false);
      expect(longMgr.authenticate(`Bearer ${revTok}`)).toBeNull();

      // Tampered token signature is rejected
      const [payload, sig] = revTok.split('.');
      const tampered = `${payload}.${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`;
      expect(longMgr.authenticate(`Bearer ${tampered}`)).toBeNull();
    } finally {
      timingSpy.mockRestore();
      memDb.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects invalid passwords, expired SQLite sessions, and revoked logout tokens with 401 while keeping user profiles free of secrets/hashes (T34)', async () => {
    const project = createProjectFromCompleteTemplate('project.clothing_store', 'Auth Revocation Store');
    const files = generateFullStackBundle(project);
    const tempAppDir = writeBundleToTempDir(files, 'tf-auth-t34-srv-');
    let serverProc: ChildProcess | null = null;

    const assertCleanUserProfile = (user: Record<string, unknown>) => {
      expect(Object.keys(user).sort()).toEqual(['createdAt', 'email', 'id', 'name', 'role']);
      for (const forbiddenKey of AUTH_COMPANION_SENSITIVE_PROFILE_KEYS) {
        expect(Object.prototype.hasOwnProperty.call(user, forbiddenKey)).toBe(false);
      }
    };

    try {
      const port = await getFreePort();
      const baseUrl = `http://127.0.0.1:${port}`;
      serverProc = spawn(process.execPath, ['server/index.mjs'], {
        cwd: tempAppDir,
        env: {
          ...process.env,
          PORT: String(port),
          HOST: '127.0.0.1',
          AUTH_SECRET: 't34-auth-test-secret-with-at-least-32-chars',
          RATE_LIMIT_LOGIN_MAX: '20',
          RATE_LIMIT_REGISTER_MAX: '20',
        },
        stdio: 'pipe',
      });

      expect(await waitForServerReady(baseUrl, serverProc)).toBe(true);

      // 1. Register user and verify profile payload has zero password hash / session secret fields
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'T34 Shopper',
          email: 't34.shopper@example.com',
          password: 'ValidPassword#123',
        }),
      });
      expect(regRes.status).toBe(200);
      const regBody = (await regRes.json()) as { ok: boolean; user: Record<string, unknown>; token: string };
      expect(regBody.ok).toBe(true);
      assertCleanUserProfile(regBody.user);

      // 2. Invalid password returns 401 with no token or user leakage
      const badPwRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 't34.shopper@example.com',
          password: 'WrongPassword#999',
        }),
      });
      expect(badPwRes.status).toBe(401);
      const badPwBody = (await badPwRes.json()) as Record<string, unknown>;
      expect(badPwBody.ok).toBe(false);
      expect(badPwBody.token).toBeUndefined();
      expect(badPwBody.user).toBeUndefined();

      // 3. Valid login + /api/auth/me return clean profile payloads
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 't34.shopper@example.com',
          password: 'ValidPassword#123',
        }),
      });
      expect(loginRes.status).toBe(200);
      const loginBody = (await loginRes.json()) as { ok: boolean; user: Record<string, unknown>; token: string };
      assertCleanUserProfile(loginBody.user);

      const meRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${loginBody.token}` },
      });
      expect(meRes.status).toBe(200);
      const meBody = (await meRes.json()) as { ok: boolean; user: Record<string, unknown> };
      assertCleanUserProfile(meBody.user);

      // 4. Server-side logout revokes only that session token; subsequent calls fail with 401
      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${loginBody.token}` },
      });
      expect(logoutRes.status).toBe(200);

      const revokedMe = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${loginBody.token}` },
      });
      expect(revokedMe.status).toBe(401);

      const revokedReview = await fetch(`${baseUrl}/api/reviews`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${loginBody.token}`,
        },
        body: JSON.stringify({ productId: 'cl_1', rating: 5, comment: 'Should fail 401' }),
      });
      expect(revokedReview.status).toBe(401);

      // Registration token is a distinct session and remains valid until expired
      const otherSessionMe = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${regBody.token}` },
      });
      expect(otherSessionMe.status).toBe(200);

      // 5. Expiring session expires_at in SQLite causes /api/auth/me to fail with 401
      const sqliteDb = new DatabaseSync(path.join(tempAppDir, 'server', 'app-data.sqlite'));
      try {
        sqliteDb
          .prepare('UPDATE sessions SET expires_at = ? WHERE user_id = ?')
          .run(Date.now() - 10_000, String(regBody.user.id));
      } finally {
        sqliteDb.close();
      }

      const expiredMe = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${regBody.token}` },
      });
      expect(expiredMe.status).toBe(401);
    } finally {
      await stopServer(serverProc);
      fs.rmSync(tempAppDir, { recursive: true, force: true });
    }
  }, 45000);
});
