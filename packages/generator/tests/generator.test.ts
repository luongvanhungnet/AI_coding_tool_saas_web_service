import { execSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { applyCommands } from '@templateforge/core';
import { createProjectFromCompleteTemplate, defaultRegistry } from '@templateforge/templates';
import {
  exportCommandTxt,
  exportProjectJson,
  generateAppFiles,
  generateFullStackBundle,
  generateSourceZip,
} from '../src/index.js';

describe('packages/generator — independent source generation & build', () => {
  it('generates minimal tree-shaken source project with required files and zero secrets', async () => {
    const project = createProjectFromCompleteTemplate('project.expense_manager') as any;
    project.apiKey = 'sk-must-not-leak';

    const generated = generateAppFiles(project);
    const paths = Object.keys(generated.files);

    expect(paths).toContain('package.json');
    expect(paths).toContain('package-lock.json');
    expect(paths).toContain('vite.config.ts');
    expect(paths).toContain('tsconfig.json');
    expect(paths).toContain('capacitor.config.ts');
    expect(paths).toContain('README.md');
    expect(paths).toContain('project.json');
    expect(paths).toContain('src/App.tsx');
    expect(paths).toContain('src/main.tsx');
    expect(paths).toContain('public/.gitkeep');

    // Tree-shaking check: unused templates (e.g. device.camera, business.inventory_list) must not be emitted
    const usedTemplatesCode = generated.files['src/components/UsedTemplates.tsx'];
    expect(usedTemplatesCode).toContain('business.summary_card');
    expect(usedTemplatesCode).toContain('chart.pie');
    expect(usedTemplatesCode).not.toContain('device.camera');
    expect(usedTemplatesCode).not.toContain('business.inventory_list');

    // Zero secrets or editor dependencies
    const allContent = Object.values(generated.files).join('\n');
    expect(allContent).not.toContain('sk-must-not-leak');
    expect(allContent).not.toContain('fastify');
    expect(allContent).not.toContain('@dnd-kit');

    // ZIP round-trip & exports
    const zipBytes = await generateSourceZip(project);
    const loadedZip = await JSZip.loadAsync(zipBytes);
    expect(loadedZip.file('package.json')).toBeTruthy();
    expect(loadedZip.file('src/App.tsx')).toBeTruthy();

    const jsonOut = exportProjectJson(project);
    expect(jsonOut).not.toContain('sk-must-not-leak');
    const txtOut = exportCommandTxt(project);
    expect(txtOut).toContain('CREATE_APP "Expense Manager"');

    const fullStack = generateFullStackBundle(project);
    expect(fullStack['server/index.mjs']).toContain('node:sqlite');
    expect(fullStack['server/sales.mjs']).toContain('createSalesService');
    expect(fullStack['src/components/StorefrontSales.tsx']).toBeUndefined();
    expect(fullStack['HOSTING_GUIDE.md']).toContain('CGNAT');
  });

  it('builds the exported standalone Expense Manager independently with tsc & vite build', () => {
    const project = createProjectFromCompleteTemplate('project.expense_manager', 'Standalone Expense App');
    const { files } = generateAppFiles(project);

    const tempAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-gen-build-'));
    try {
      for (const [rel, content] of Object.entries(files)) {
        const dest = path.join(tempAppDir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, content, 'utf8');
      }

      // Symlink root node_modules so Vite/React/TS compile fast offline without network hit
      const rootNodeModules = path.resolve(process.cwd(), 'node_modules');
      fs.symlinkSync(rootNodeModules, path.join(tempAppDir, 'node_modules'), 'junction');

      try {
        execSync('npx tsc --noEmit', { cwd: tempAppDir, stdio: 'pipe' });
      } catch (err: any) {
        throw new Error(`tsc failed:\n${err.stdout?.toString() || ''}\n${err.stderr?.toString() || ''}`);
      }
      execSync('npx vite build', { cwd: tempAppDir, stdio: 'pipe' });

      expect(fs.existsSync(path.join(tempAppDir, 'dist', 'index.html'))).toBe(true);
      const distAssets = fs.readdirSync(path.join(tempAppDir, 'dist', 'assets'));
      expect(distAssets.some((f) => f.endsWith('.js'))).toBe(true);
      expect(distAssets.some((f) => f.endsWith('.css'))).toBe(true);
    } finally {
      fs.rmSync(tempAppDir, { recursive: true, force: true });
    }
  });

  it('tree-shakes Auth templates cleanly and builds a Login-enabled project with tsc & vite build', () => {
    const base = createProjectFromCompleteTemplate('project.expense_manager', 'Auth Expense App');
    const withoutAuth = generateAppFiles(base);
    expect(withoutAuth.files['src/components/UsedTemplates.tsx']).not.toContain('auth.login_form');

    const withAuthRes = applyCommands(
      base,
      [
        { operation: 'ADD_PAGE', name: 'Login', icon: 'Lock' },
        {
          operation: 'ADD_TEMPLATE',
          templateId: 'auth.login_form',
          page: 'Login',
          componentId: 'login_box',
          props: { enableDemoAccount: true, demoEmail: 'tester@acme.com', demoPassword: 'TestPass123' },
        },
        {
          operation: 'ADD_TEMPLATE',
          templateId: 'auth.profile_bar',
          page: 'Dashboard',
          componentId: 'session_bar',
          props: { loginPage: 'Login' },
        },
      ],
      defaultRegistry as any,
    );
    expect(withAuthRes.ok).toBe(true);

    const { files } = generateAppFiles(withAuthRes.project);
    expect(files['src/components/UsedTemplates.tsx']).toContain('auth.login_form');
    expect(files['src/components/UsedTemplates.tsx']).toContain('auth.profile_bar');
    expect(files['src/runtime/dataStore.ts']).toContain('LocalAuthStore');

    const tempAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-gen-auth-'));
    try {
      for (const [rel, content] of Object.entries(files)) {
        const dest = path.join(tempAppDir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, content, 'utf8');
      }
      const rootNodeModules = path.resolve(process.cwd(), 'node_modules');
      fs.symlinkSync(rootNodeModules, path.join(tempAppDir, 'node_modules'), 'junction');
      execSync('npx tsc --noEmit', { cwd: tempAppDir, stdio: 'pipe' });
      execSync('npx vite build', { cwd: tempAppDir, stdio: 'pipe' });
      expect(fs.existsSync(path.join(tempAppDir, 'dist', 'index.html'))).toBe(true);
    } finally {
      fs.rmSync(tempAppDir, { recursive: true, force: true });
    }
  });

  it('builds and runs the exported Full-Stack E-Commerce Store (Vite frontend + Fastify SQLite server API)', async () => {
    const project = createProjectFromCompleteTemplate('project.clothing_store', 'VogueThread Store');
    const files = generateFullStackBundle(project);

    expect(files['server/sales.mjs']).toBeTruthy();
    expect(files['src/components/StorefrontSales.tsx']).toBeTruthy();
    expect(files['template-lock.json']).toBeTruthy();
    expect(files['commands.txt']).toContain('CREATE_APP "VogueThread Store"');
    expect(files['.env.example']).toContain('PORT=4000');
    expect(files['start.bat']).toContain('node server/index.mjs');
    expect(files['build.bat']).toContain('npm run build');
    expect(files['backup.bat']).toContain('app-data-backup.sqlite');
    expect(files['backend/database/migrations/001_init.sql']).toContain('CREATE TABLE IF NOT EXISTS records');

    const tempAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-gen-ecom-'));
    let serverProc: ReturnType<typeof spawn> | null = null;
    try {
      for (const [rel, content] of Object.entries(files)) {
        const dest = path.join(tempAppDir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, content, 'utf8');
      }
      const rootNodeModules = path.resolve(process.cwd(), 'node_modules');
      fs.symlinkSync(rootNodeModules, path.join(tempAppDir, 'node_modules'), 'junction');

      // 1. Typecheck and build the generated e-commerce React frontend
      execSync('npx tsc --noEmit', { cwd: tempAppDir, stdio: 'pipe' });
      execSync('npx vite build', { cwd: tempAppDir, stdio: 'pipe' });
      expect(fs.existsSync(path.join(tempAppDir, 'dist', 'index.html'))).toBe(true);

      // 2. Find an ephemeral free port and boot server/index.mjs
      const port = await new Promise<number>((resolve, reject) => {
        const srv = net.createServer();
        srv.listen(0, '127.0.0.1', () => {
          const addr = srv.address();
          const p = typeof addr === 'object' && addr ? addr.port : 0;
          srv.close(() => resolve(p));
        });
        srv.on('error', reject);
      });

      serverProc = spawn(process.execPath, ['server/index.mjs'], {
        cwd: tempAppDir,
        env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
        stdio: 'pipe',
      });

      const baseUrl = `http://127.0.0.1:${port}`;
      let ready = false;
      for (let attempt = 0; attempt < 40; attempt += 1) {
        try {
          const r = await fetch(`${baseUrl}/api/health`);
          if (r.ok) {
            ready = true;
            break;
          }
        } catch {
          // wait
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(ready).toBe(true);

      // 3. Verify GET /api/products & GET /api/categories
      const prodRes = await fetch(`${baseUrl}/api/products`);
      const prodData = (await prodRes.json()) as { products: Array<Record<string, any>> };
      expect(prodData.products.length).toBeGreaterThanOrEqual(3);
      const coat = prodData.products.find((p) => p.id === 'cl_1')!;
      expect(coat.price).toBe(189);
      expect(coat.stock).toBe(12);

      const catRes = await fetch(`${baseUrl}/api/categories`);
      const catData = (await catRes.json()) as { categories: Array<{ name: string }> };
      expect(catData.categories.some((c) => c.name === 'Outerwear')).toBe(true);

      // 4. Verify POST /api/checkout ignores spoofed client price, applies SAVE10 coupon, and enforces idempotency
      const checkoutBody = {
        customerName: 'Alice Shopper',
        customerEmail: 'alice@example.com',
        shippingAddress: '100 Main St, Austin, TX',
        paymentMethod: 'Credit Card',
        couponCode: 'SAVE10',
        idempotencyKey: 'test-idemp-key-001',
        items: [{ productId: 'cl_1', quantity: 2, price: 0.01 }], // Spoofed $0.01 price must be ignored!
      };
      const chk1 = await fetch(`${baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(checkoutBody),
      });
      const chk1Data = (await chk1.json()) as any;
      expect(chk1.ok).toBe(true);
      expect(chk1Data.ok).toBe(true);
      // 2 * 189 = 378 subtotal; SAVE10 = 37.80 discount -> 340.20 after discount; free shipping (>=100); 8% tax = 27.22 -> 367.42 total
      expect(chk1Data.order.subtotal).toBe(378);
      expect(chk1Data.order.discount).toBe(37.8);
      expect(chk1Data.order.total).toBe(367.42);

      // Duplicate submission with same idempotencyKey returns existing order without deducting stock again
      const chk2 = await fetch(`${baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(checkoutBody),
      });
      const chk2Data = (await chk2.json()) as any;
      expect(chk2Data.duplicate).toBe(true);
      expect(chk2Data.order.id).toBe(chk1Data.order.id);

      // Stock deducted exactly once: 12 - 2 = 10
      const afterProd = await (await fetch(`${baseUrl}/api/products/cl_1`)).json();
      expect(afterProd.product.stock).toBe(10);

      // 5. Unauthenticated admin call rejected with 401
      const unauthAdmin = await fetch(`${baseUrl}/api/admin/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Hacker Item', price: 10, stock: 5 }),
      });
      expect(unauthAdmin.status).toBe(401);

      // 6. Login as seeded Store Admin (admin@store.com / Admin1234!) and check /api/admin/analytics & status update
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@store.com', password: 'Admin1234!' }),
      });
      const loginData = (await loginRes.json()) as any;
      expect(loginData.ok).toBe(true);
      const token = loginData.token as string;

      const statusRes = await fetch(`${baseUrl}/api/admin/orders/${chk1Data.order.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: 'Shipped' }),
      });
      expect(statusRes.ok).toBe(true);

      const analyticsRes = await fetch(`${baseUrl}/api/admin/analytics`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const analyticsData = (await analyticsRes.json()) as any;
      expect(analyticsData.ok).toBe(true);
      expect(analyticsData.analytics.totalRevenue).toBeGreaterThanOrEqual(367.42);

      const policiesRes = await fetch(`${baseUrl}/api/policies`);
      expect(policiesRes.status).toBe(200);
      const policiesData = (await policiesRes.json()) as any;
      expect(policiesData.ok).toBe(true);
      expect(policiesData.policies).toHaveLength(6);
      expect(policiesData.merchant.storeName).toBe('VogueThread Store');
    } finally {
      if (serverProc) {
        serverProc.kill();
      }
      await new Promise((r) => setTimeout(r, 150));
      fs.rmSync(tempAppDir, { recursive: true, force: true });
    }
  }, 30000);

  it('runs idempotent SQLite migrations via --migrate-only, applies 002_test.sql once, preserves store data, rolls back failed migrations, and rejects tampered checksums', async () => {
    const project = createProjectFromCompleteTemplate('project.clothing_store', 'Migration Verified Store');
    const files = generateFullStackBundle(project);

    expect(files['server/migrations.mjs']).toBeTruthy();
    expect(files['backend/database/migrations/001_init.sql']).toContain('CREATE TABLE IF NOT EXISTS records');

    const tempAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-gen-mig-'));
    let serverProc: ReturnType<typeof spawn> | null = null;
    let occupiedServer: net.Server | null = null;
    try {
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

      // Occupy a TCP port to prove --migrate-only never binds an HTTP port
      const occupiedPort = await new Promise<number>((resolve, reject) => {
        const srv = net.createServer();
        srv.listen(0, '127.0.0.1', () => {
          const addr = srv.address();
          resolve(typeof addr === 'object' && addr ? addr.port : 0);
        });
        srv.on('error', reject);
        occupiedServer = srv;
      });

      const runMigrateOnly = () =>
        spawnSync(process.execPath, ['server/index.mjs', '--migrate-only'], {
          cwd: tempAppDir,
          env: { ...process.env, PORT: String(occupiedPort), HOST: '127.0.0.1' },
          encoding: 'utf8',
          timeout: 15000,
        });

      const dbPath = path.join(tempAppDir, 'server', 'app-data.sqlite');
      const migrationsDir = path.join(tempAppDir, 'backend', 'database', 'migrations');

      // 1. Run --migrate-only twice on the same SQLite DB
      const run1 = runMigrateOnly();
      expect(run1.status, `first --migrate-only failed:\n${run1.stderr}`).toBe(0);
      expect(fs.existsSync(dbPath)).toBe(true);

      let db = new DatabaseSync(dbPath);
      const initialMigrations = db
        .prepare('SELECT id, checksum, applied_at FROM schema_migrations ORDER BY id ASC')
        .all() as Array<{ id: string; checksum: string; applied_at: string }>;
      db.close();

      expect(initialMigrations.map((m) => m.id)).toEqual(['001_init.sql', '002_support.sql']);
      for (const row of initialMigrations) {
        expect(row.checksum).toMatch(/^[a-f0-9]{64}$/);
        expect(Date.parse(row.applied_at)).not.toBeNaN();
      }

      const run2 = runMigrateOnly();
      expect(run2.status, `second --migrate-only failed:\n${run2.stderr}`).toBe(0);

      db = new DatabaseSync(dbPath);
      const afterSecondRun = db
        .prepare('SELECT id, checksum, applied_at FROM schema_migrations ORDER BY id ASC')
        .all() as Array<{ id: string; checksum: string; applied_at: string }>;
      db.close();
      expect(afterSecondRun).toEqual(initialMigrations);

      // 2. Boot the store server, populate real products, users, orders, and audit logs, then shut it down
      const freePort = await new Promise<number>((resolve, reject) => {
        const srv = net.createServer();
        srv.listen(0, '127.0.0.1', () => {
          const addr = srv.address();
          const p = typeof addr === 'object' && addr ? addr.port : 0;
          srv.close(() => resolve(p));
        });
        srv.on('error', reject);
      });

      const bootServer = async (port: number) => {
        const proc = spawn(process.execPath, ['server/index.mjs'], {
          cwd: tempAppDir,
          env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
          stdio: 'pipe',
        });
        const baseUrl = `http://127.0.0.1:${port}`;
        let ready = false;
        for (let attempt = 0; attempt < 50; attempt += 1) {
          if (proc.exitCode !== null) break;
          try {
            const r = await fetch(`${baseUrl}/api/health`);
            if (r.ok) {
              ready = true;
              break;
            }
          } catch {
            // wait
          }
          await new Promise((r) => setTimeout(r, 100));
        }
        return { proc, baseUrl, ready };
      };

      const stopServer = async (proc: ReturnType<typeof spawn> | null) => {
        if (!proc) return;
        if (proc.exitCode === null) {
          proc.kill();
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 4000);
            proc.once('exit', () => {
              clearTimeout(timer);
              resolve();
            });
          });
        }
      };

      const booted1 = await bootServer(freePort);
      serverProc = booted1.proc;
      expect(booted1.ready).toBe(true);

      const loginRes = await fetch(`${booted1.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@store.com', password: 'Admin1234!' }),
      });
      const loginData = (await loginRes.json()) as { ok: boolean; token: string };
      expect(loginData.ok).toBe(true);

      const createProdRes = await fetch(`${booted1.baseUrl}/api/admin/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginData.token}` },
        body: JSON.stringify({ id: 'prod_persist_1', name: 'Persistent Coat', price: 99, stock: 7 }),
      });
      expect(createProdRes.ok).toBe(true);

      const orderRes = await fetch(`${booted1.baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Persist Buyer',
          customerEmail: 'persist@example.com',
          shippingAddress: '42 Migration Way',
          paymentMethod: 'Credit Card',
          items: [{ productId: 'prod_persist_1', quantity: 1 }],
        }),
      });
      const orderData = (await orderRes.json()) as { ok: boolean; order: { id: string } };
      expect(orderData.ok).toBe(true);

      const statusRes = await fetch(`${booted1.baseUrl}/api/admin/orders/${orderData.order.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginData.token}` },
        body: JSON.stringify({ status: 'Shipped' }),
      });
      expect(statusRes.ok).toBe(true);

      await stopServer(serverProc);
      serverProc = null;

      // Capture counts before adding 002_test.sql
      db = new DatabaseSync(dbPath);
      const beforeSnapshot = {
        products: db.prepare("SELECT COUNT(*) AS c FROM records WHERE collection_id = 'products'").get() as { c: number },
        orders: db.prepare("SELECT COUNT(*) AS c FROM records WHERE collection_id = 'orders'").get() as { c: number },
        users: db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number },
        auditLogs: db.prepare('SELECT COUNT(*) AS c FROM audit_logs').get() as { c: number },
      };
      db.close();
      expect(beforeSnapshot.products.c).toBeGreaterThanOrEqual(4);
      expect(beforeSnapshot.orders.c).toBeGreaterThanOrEqual(1);
      expect(beforeSnapshot.users.c).toBeGreaterThanOrEqual(1);
      expect(beforeSnapshot.auditLogs.c).toBeGreaterThanOrEqual(2);

      // 3. Add 002_test.sql migration and verify it executes exactly once across two runs
      const testMigrationPath = path.join(migrationsDir, '002_test.sql');
      fs.writeFileSync(
        testMigrationPath,
        `CREATE TABLE migration_probe (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL
);
INSERT INTO migration_probe (label) VALUES ('applied_once');
`,
        'utf8',
      );

      const run3 = runMigrateOnly();
      expect(run3.status, `002_test.sql first run failed:\n${run3.stderr}`).toBe(0);

      const run4 = runMigrateOnly();
      expect(run4.status, `002_test.sql second run failed:\n${run4.stderr}`).toBe(0);

      db = new DatabaseSync(dbPath);
      const probeRows = db.prepare('SELECT id, label FROM migration_probe').all() as Array<{ id: number; label: string }>;
      const recordedIds = (
        db.prepare('SELECT id FROM schema_migrations ORDER BY id ASC').all() as Array<{ id: string }>
      ).map((r) => r.id);
      const afterSnapshot = {
        products: db.prepare("SELECT COUNT(*) AS c FROM records WHERE collection_id = 'products'").get() as { c: number },
        orders: db.prepare("SELECT COUNT(*) AS c FROM records WHERE collection_id = 'orders'").get() as { c: number },
        users: db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number },
        auditLogs: db.prepare('SELECT COUNT(*) AS c FROM audit_logs').get() as { c: number },
      };
      db.close();

      expect(probeRows).toEqual([{ id: 1, label: 'applied_once' }]);
      expect(recordedIds).toEqual(['001_init.sql', '002_support.sql', '002_test.sql']);
      expect(afterSnapshot).toEqual(beforeSnapshot);

      // 4. Verify failing migration rolls back its transaction cleanly
      const brokenMigrationPath = path.join(migrationsDir, '003_broken.sql');
      fs.writeFileSync(
        brokenMigrationPath,
        `CREATE TABLE broken_partial (id INTEGER PRIMARY KEY);
INSERT INTO non_existent_table_xyz (id) VALUES (1);
`,
        'utf8',
      );
      const brokenRun = runMigrateOnly();
      expect(brokenRun.status).not.toBe(0);
      expect(brokenRun.stderr).toContain('003_broken.sql');

      db = new DatabaseSync(dbPath);
      const partialTable = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'broken_partial'")
        .get();
      const brokenRow = db.prepare("SELECT id FROM schema_migrations WHERE id = '003_broken.sql'").get();
      db.close();
      expect(partialTable).toBeUndefined();
      expect(brokenRow).toBeUndefined();
      fs.rmSync(brokenMigrationPath, { force: true });

      // 5. Restart full server to verify persisted products, orders, users, and audit logs survive restart
      const booted2 = await bootServer(freePort);
      serverProc = booted2.proc;
      expect(booted2.ready).toBe(true);
      const persistedProd = (await (await fetch(`${booted2.baseUrl}/api/products/prod_persist_1`)).json()) as {
        ok: boolean;
        product: { name: string; stock: number };
      };
      expect(persistedProd.ok).toBe(true);
      expect(persistedProd.product.name).toBe('Persistent Coat');
      expect(persistedProd.product.stock).toBe(6);

      const persistedOrdersRes = await fetch(`${booted2.baseUrl}/api/admin/orders`, {
        headers: { Authorization: `Bearer ${loginData.token}` },
      });
      const persistedOrdersData = (await persistedOrdersRes.json()) as { orders: Array<{ id: string; status: string }> };
      expect(persistedOrdersData.orders.find((o) => o.id === orderData.order.id)?.status).toBe('Shipped');

      const auditRes = await fetch(`${booted2.baseUrl}/api/admin/audit-logs`, {
        headers: { Authorization: `Bearer ${loginData.token}` },
      });
      const auditData = (await auditRes.json()) as { logs: Array<{ action: string; target_id: string }> };
      expect(auditData.logs.some((l) => l.target_id === 'prod_persist_1')).toBe(true);
      expect(auditData.logs.some((l) => l.target_id === orderData.order.id)).toBe(true);

      await stopServer(serverProc);
      serverProc = null;

      // 6. Verify tampered checksum detection on both --migrate-only and normal server startup
      fs.appendFileSync(testMigrationPath, '\n-- tampered after apply\n', 'utf8');

      const tamperedMigrate = runMigrateOnly();
      expect(tamperedMigrate.status).not.toBe(0);
      expect(tamperedMigrate.stderr).toMatch(/checksum/i);
      expect(tamperedMigrate.stderr).toContain('002_test.sql');

      const tamperedStartup = spawnSync(process.execPath, ['server/index.mjs'], {
        cwd: tempAppDir,
        env: { ...process.env, PORT: String(freePort), HOST: '127.0.0.1' },
        encoding: 'utf8',
        timeout: 15000,
      });
      expect(tamperedStartup.status).not.toBe(0);
      expect(tamperedStartup.stderr).toMatch(/checksum/i);
      expect(tamperedStartup.stderr).toContain('002_test.sql');
    } finally {
      if (serverProc && serverProc.exitCode === null) {
        serverProc.kill();
      }
      if (occupiedServer) {
        await new Promise<void>((resolve) => occupiedServer!.close(() => resolve()));
      }
      await new Promise((r) => setTimeout(r, 150));
      fs.rmSync(tempAppDir, { recursive: true, force: true });
    }
  }, 30000);
});
