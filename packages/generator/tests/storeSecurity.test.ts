import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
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
});
