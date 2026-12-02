import { execSync, spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import Fastify from 'fastify';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { applyCommands, createEmptyProject, ProjectSchema, type ComponentInstance, type Project } from '@templateforge/core';
import { createProjectFromCompleteTemplate, defaultRegistry } from '@templateforge/templates';
import { COMPONENT_SNIPPETS } from '../src/emitters/coreEmitters.js';
import { DOMAIN_SNIPPETS, getActionSnippet } from '../src/emitters/domainEmitters.js';
import {
  ALLOWED_TICKET_TRANSITIONS,
  canTransitionTicketStatus,
  INVALID_TICKET_TRANSITION_CODE,
  sanitizeSupportText,
  SUPPORT_LIMITS,
  validateTicketTransition,
} from '../src/emitters/supportContracts.js';
import {
  exportCommandTxt,
  exportProjectJson,
  generateAppFiles,
  generateFullStackBundle,
  generateSourceZip,
  generateStoreSeoModule,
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

      const procRes = await fetch(`${baseUrl}/api/admin/orders/${chk1Data.order.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: 'Processing' }),
      });
      expect(procRes.ok).toBe(true);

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

      expect(initialMigrations.map((m) => m.id)).toEqual([
        '001_init.sql',
        '002_support.sql',
        '003_order_lifecycle.sql',
      ]);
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

      const procRes = await fetch(`${booted1.baseUrl}/api/admin/orders/${orderData.order.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginData.token}` },
        body: JSON.stringify({ status: 'Processing' }),
      });
      expect(procRes.ok).toBe(true);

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
      expect(recordedIds).toEqual([
        '001_init.sql',
        '002_support.sql',
        '002_test.sql',
        '003_order_lifecycle.sql',
      ]);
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

  it('backs up a live WAL SQLite store via scripts/backup.mjs with SHA-256, restores orders via scripts/restore.mjs, creates .pre-restore.bak, and fails closed on checksum mismatch or path traversal', async () => {
    const project = createProjectFromCompleteTemplate('project.clothing_store', 'Backup Verified Store');
    const files = generateFullStackBundle(project);

    expect(files['scripts/backup.mjs']).toBeTruthy();
    expect(files['scripts/backup.mjs']).toContain('VACUUM INTO');
    expect(files['scripts/restore.mjs']).toBeTruthy();
    expect(files['backup.bat']).toContain('app-data-backup.sqlite');

    const generatedPkg = JSON.parse(files['package.json']);
    expect(generatedPkg.scripts.backup).toBe('node scripts/backup.mjs');
    expect(generatedPkg.scripts.restore).toBe('node scripts/restore.mjs');

    const tempAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-gen-backup-'));
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-gen-outside-'));
    let serverProc: ReturnType<typeof spawn> | null = null;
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
        '<!doctype html><html><body><div id="root">Backup Store</div></body></html>',
        'utf8',
      );
      const rootNodeModules = path.resolve(process.cwd(), 'node_modules');
      fs.symlinkSync(rootNodeModules, path.join(tempAppDir, 'node_modules'), 'junction');

      const getFreePort = () =>
        new Promise<number>((resolve, reject) => {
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
            const r = await fetch(`${baseUrl}/api/health/ready`);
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

      // 1. Boot live store server and create orders
      const port1 = await getFreePort();
      const booted1 = await bootServer(port1);
      serverProc = booted1.proc;
      expect(booted1.ready).toBe(true);

      const loginRes = await fetch(`${booted1.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@store.com', password: 'Admin1234!' }),
      });
      const loginData = (await loginRes.json()) as { ok: boolean; token: string };
      expect(loginData.ok).toBe(true);

      const order1Res = await fetch(`${booted1.baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Backup Buyer One',
          customerEmail: 'buyer1@example.com',
          shippingAddress: '101 Backup Ave',
          paymentMethod: 'Credit Card',
          items: [{ productId: 'cl_1', quantity: 2 }],
        }),
      });
      const order1Data = (await order1Res.json()) as { ok: boolean; order: { id: string; total: number } };
      expect(order1Data.ok).toBe(true);

      const order2Res = await fetch(`${booted1.baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Backup Buyer Two',
          customerEmail: 'buyer2@example.com',
          shippingAddress: '202 Snapshot Blvd',
          paymentMethod: 'Credit Card',
          items: [{ productId: 'cl_1', quantity: 1 }],
        }),
      });
      const order2Data = (await order2Res.json()) as { ok: boolean; order: { id: string; total: number } };
      expect(order2Data.ok).toBe(true);

      const procRes = await fetch(`${booted1.baseUrl}/api/admin/orders/${order1Data.order.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginData.token}` },
        body: JSON.stringify({ status: 'Processing' }),
      });
      expect(procRes.ok).toBe(true);

      const shipRes = await fetch(`${booted1.baseUrl}/api/admin/orders/${order1Data.order.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginData.token}` },
        body: JSON.stringify({ status: 'Shipped' }),
      });
      expect(shipRes.ok).toBe(true);

      // Stock after 2 + 1 = 3 units ordered from initial 12 -> 9
      const preBackupProd = (await (await fetch(`${booted1.baseUrl}/api/products/cl_1`)).json()) as {
        product: { stock: number };
      };
      expect(preBackupProd.product.stock).toBe(9);

      // 2. Run scripts/backup.mjs WHILE the server is actively running (WAL mode live DB)
      // Verify backup.mjs rejects path traversal in --out
      const badBackupOut = spawnSync(process.execPath, ['scripts/backup.mjs', '--out', '../escape-backups'], {
        cwd: tempAppDir,
        encoding: 'utf8',
        timeout: 15000,
      });
      expect(badBackupOut.status).not.toBe(0);

      // Default invocation (matches npm run backup -> writes to backups/store-<timestamp>.sqlite + .sha256)
      const backupRun = spawnSync(process.execPath, ['scripts/backup.mjs'], {
        cwd: tempAppDir,
        encoding: 'utf8',
        timeout: 15000,
      });
      expect(backupRun.status, `backup.mjs failed:\n${backupRun.stderr}`).toBe(0);

      const backupsDir = path.join(tempAppDir, 'backups');
      const backupEntries = fs.readdirSync(backupsDir);
      const sqliteFile = backupEntries.find((f) => /^store-.+\.sqlite$/.test(f));
      expect(sqliteFile).toBeTruthy();
      const checksumFile = `${sqliteFile}.sha256`;
      expect(backupEntries).toContain(checksumFile);

      const backupFullPath = path.join(backupsDir, sqliteFile!);
      const checksumFullPath = path.join(backupsDir, checksumFile);
      const expectedSha = crypto.createHash('sha256').update(fs.readFileSync(backupFullPath)).digest('hex');
      const checksumContent = fs.readFileSync(checksumFullPath, 'utf8').trim();
      expect(checksumContent.toLowerCase()).toContain(expectedSha);

      // 3. Verify live server is neither locked nor corrupted after live backup: create a post-backup order
      const readyAfterBackup = await fetch(`${booted1.baseUrl}/api/health/ready`);
      expect(readyAfterBackup.status).toBe(200);

      const postBackupOrderRes = await fetch(`${booted1.baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Post Backup Buyer',
          customerEmail: 'after@example.com',
          shippingAddress: '303 Ephemeral St',
          paymentMethod: 'Credit Card',
          items: [{ productId: 'cl_1', quantity: 1 }],
        }),
      });
      const postBackupOrderData = (await postBackupOrderRes.json()) as { ok: boolean; order: { id: string } };
      expect(postBackupOrderData.ok).toBe(true);

      await stopServer(serverProc);
      serverProc = null;

      // 4. Mutate/delete data directly in live DB (delete all orders)
      const liveDbPath = path.join(tempAppDir, 'server', 'app-data.sqlite');
      let db = new DatabaseSync(liveDbPath);
      db.prepare("DELETE FROM records WHERE collection_id = 'orders'").run();
      const wipedOrders = db.prepare("SELECT COUNT(*) AS c FROM records WHERE collection_id = 'orders'").get() as {
        c: number;
      };
      db.close();
      expect(wipedOrders.c).toBe(0);

      // 5. Verify restore.mjs fails closed on path traversal (.. segments, outside path, and symlink escape)
      const outsideSqlite = path.join(outsideDir, 'store-outside.sqlite');
      fs.copyFileSync(backupFullPath, outsideSqlite);
      fs.writeFileSync(`${outsideSqlite}.sha256`, `${expectedSha}  store-outside.sqlite\n`, 'utf8');

      const traversalRel = spawnSync(
        process.execPath,
        ['scripts/restore.mjs', '--from', '../outside.sqlite'],
        { cwd: tempAppDir, encoding: 'utf8', timeout: 15000 },
      );
      expect(traversalRel.status).not.toBe(0);

      const traversalAbs = spawnSync(
        process.execPath,
        ['scripts/restore.mjs', '--from', outsideSqlite],
        { cwd: tempAppDir, encoding: 'utf8', timeout: 15000 },
      );
      expect(traversalAbs.status).not.toBe(0);

      const symlinkBackup = path.join(backupsDir, 'store-symlink.sqlite');
      fs.symlinkSync(outsideSqlite, symlinkBackup);
      fs.writeFileSync(`${symlinkBackup}.sha256`, `${expectedSha}  store-symlink.sqlite\n`, 'utf8');
      const traversalSymlink = spawnSync(
        process.execPath,
        ['scripts/restore.mjs', '--from', 'backups/store-symlink.sqlite'],
        { cwd: tempAppDir, encoding: 'utf8', timeout: 15000 },
      );
      expect(traversalSymlink.status).not.toBe(0);

      // 6. Verify restore.mjs fails closed on corrupted backup bytes and tampered checksum
      const tamperedBackup = path.join(backupsDir, 'store-tampered.sqlite');
      fs.copyFileSync(backupFullPath, tamperedBackup);
      fs.writeFileSync(`${tamperedBackup}.sha256`, `${expectedSha}  store-tampered.sqlite\n`, 'utf8');
      const rawBytes = fs.readFileSync(tamperedBackup);
      rawBytes[rawBytes.length - 1] ^= 0xff;
      fs.writeFileSync(tamperedBackup, rawBytes);

      const corruptedRestore = spawnSync(
        process.execPath,
        ['scripts/restore.mjs', '--from', 'backups/store-tampered.sqlite'],
        { cwd: tempAppDir, encoding: 'utf8', timeout: 15000 },
      );
      expect(corruptedRestore.status).not.toBe(0);
      expect(corruptedRestore.stderr).toMatch(/checksum/i);

      const badHashBackup = path.join(backupsDir, 'store-badhash.sqlite');
      fs.copyFileSync(backupFullPath, badHashBackup);
      fs.writeFileSync(`${badHashBackup}.sha256`, `${'0'.repeat(64)}  store-badhash.sqlite\n`, 'utf8');
      const badHashRestore = spawnSync(
        process.execPath,
        ['scripts/restore.mjs', '--from', 'backups/store-badhash.sqlite'],
        { cwd: tempAppDir, encoding: 'utf8', timeout: 15000 },
      );
      expect(badHashRestore.status).not.toBe(0);
      expect(badHashRestore.stderr).toMatch(/checksum/i);

      const noHashBackup = path.join(backupsDir, 'store-nohash.sqlite');
      fs.copyFileSync(backupFullPath, noHashBackup);
      const noHashRestore = spawnSync(
        process.execPath,
        ['scripts/restore.mjs', '--from', 'backups/store-nohash.sqlite'],
        { cwd: tempAppDir, encoding: 'utf8', timeout: 15000 },
      );
      expect(noHashRestore.status).not.toBe(0);
      expect(noHashRestore.stderr).toMatch(/checksum/i);

      // Live DB must still be untouched (0 orders) after all rejected restore attempts
      db = new DatabaseSync(liveDbPath);
      const stillWiped = db.prepare("SELECT COUNT(*) AS c FROM records WHERE collection_id = 'orders'").get() as {
        c: number;
      };
      db.close();
      expect(stillWiped.c).toBe(0);

      // 7. Run valid restore via scripts/restore.mjs --from backups/<file>
      const validRestore = spawnSync(
        process.execPath,
        ['scripts/restore.mjs', '--from', path.join('backups', sqliteFile!)],
        { cwd: tempAppDir, encoding: 'utf8', timeout: 15000 },
      );
      expect(validRestore.status, `restore.mjs failed:\n${validRestore.stderr}`).toBe(0);

      // Previous DB must be backed up to .pre-restore.bak
      const preRestoreBakPath = `${liveDbPath}.pre-restore.bak`;
      expect(fs.existsSync(preRestoreBakPath)).toBe(true);
      const preRestoreDb = new DatabaseSync(preRestoreBakPath, { readOnly: true });
      const preRestoreOrders = preRestoreDb
        .prepare("SELECT COUNT(*) AS c FROM records WHERE collection_id = 'orders'")
        .get() as { c: number };
      preRestoreDb.close();
      expect(preRestoreOrders.c).toBe(0);

      // 8. Reboot server and confirm original orders and stock are restored, post-backup order is absent
      const port2 = await getFreePort();
      const booted2 = await bootServer(port2);
      serverProc = booted2.proc;
      expect(booted2.ready).toBe(true);

      const loginRes2 = await fetch(`${booted2.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@store.com', password: 'Admin1234!' }),
      });
      const loginData2 = (await loginRes2.json()) as { ok: boolean; token: string };
      expect(loginData2.ok).toBe(true);

      const ordersAfterRes = await fetch(`${booted2.baseUrl}/api/admin/orders`, {
        headers: { Authorization: `Bearer ${loginData2.token}` },
      });
      const ordersAfterData = (await ordersAfterRes.json()) as {
        orders: Array<{ id: string; status: string; total: number }>;
      };
      const restoredOrder1 = ordersAfterData.orders.find((o) => o.id === order1Data.order.id);
      const restoredOrder2 = ordersAfterData.orders.find((o) => o.id === order2Data.order.id);
      const ephemeralOrder = ordersAfterData.orders.find((o) => o.id === postBackupOrderData.order.id);

      expect(restoredOrder1).toBeTruthy();
      expect(restoredOrder1?.status).toBe('Shipped');
      expect(restoredOrder1?.total).toBe(order1Data.order.total);
      expect(restoredOrder2).toBeTruthy();
      expect(restoredOrder2?.total).toBe(order2Data.order.total);
      expect(ephemeralOrder).toBeUndefined();

      const restoredProd = (await (await fetch(`${booted2.baseUrl}/api/products/cl_1`)).json()) as {
        product: { stock: number };
      };
      expect(restoredProd.product.stock).toBe(9);
    } finally {
      if (serverProc && serverProc.exitCode === null) {
        serverProc.kill();
      }
      await new Promise((r) => setTimeout(r, 150));
      fs.rmSync(tempAppDir, { recursive: true, force: true });
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  }, 30000);
});

const FALLBACK_STUB_SIGNATURE = '({ node }) => <div className="border rounded p-3 text-xs">{String(node.templateId)}</div>';

const STUDIO_ONLY_PROPS: Record<string, Set<string>> = {
  'layout.modal': new Set(['alwaysShowInDesign']),
  'ui.empty_state': new Set(['icon']),
  'business.summary_card': new Set(['icon']),
};

function extractPropKeys(source: string, prefix: 'node.props.' | 'instance.props.'): string[] {
  const escaped = prefix.replace(/\./g, '\\.');
  const re = new RegExp(`${escaped}([A-Za-z_][A-Za-z0-9_]*)`, 'g');
  const keys = new Set<string>();
  for (const match of source.matchAll(re)) {
    keys.add(match[1]);
  }
  return Array.from(keys).sort();
}

function buildAllTemplatesProject(templateIds: string[], name = 'All Templates Parity App'): Project {
  const base = createEmptyProject({ id: 'parity-all-templates', name });
  const components: Record<string, ComponentInstance> = {};
  const rootComponentIds: string[] = [];

  templateIds.forEach((templateId, idx) => {
    const compId = `comp_${idx}_${templateId.replace(/[^a-z0-9]/gi, '_')}`;
    rootComponentIds.push(compId);
    components[compId] = {
      id: compId,
      templateId,
      templateVersion: '1.0.0',
      parentId: null,
      childIds: [],
      props: defaultRegistry.getDefaultProps(templateId),
      style: {},
      events: [],
    };
  });

  const storeSample = createProjectFromCompleteTemplate('project.clothing_store', 'Store Seed');
  const expenseSample = createProjectFromCompleteTemplate('project.expense_manager', 'Expense Seed');
  const mergedCollections = new Map(storeSample.collections.map((c) => [c.id, c]));
  for (const col of expenseSample.collections) {
    if (!mergedCollections.has(col.id)) mergedCollections.set(col.id, col);
  }

  return ProjectSchema.parse({
    ...base,
    collections: Array.from(mergedCollections.values()),
    pages: [
      {
        id: 'page_1',
        name: 'Dashboard',
        slug: 'dashboard',
        icon: 'LayoutDashboard',
        rootComponentIds,
        components,
      },
      {
        id: 'page_2',
        name: 'Storefront',
        slug: 'storefront',
        icon: 'Store',
        rootComponentIds: [],
        components: {},
      },
    ],
  });
}

describe('packages/generator — Studio-vs-Generator 100-template parity audit', () => {
  const nonCompleteTemplates = defaultRegistry
    .listAll()
    .filter((def) => def.manifest.category !== 'CompleteProject');

  it('has explicit generator emitters for every registered non-CompleteProject template and zero orphan emitters', () => {
    expect(defaultRegistry.listManifests().length).toBeGreaterThanOrEqual(100);
    expect(nonCompleteTemplates.length).toBe(85);

    const registeredNonCompleteIds = new Set(nonCompleteTemplates.map((d) => d.manifest.id));
    const missingEmitters: string[] = [];

    for (const def of nonCompleteTemplates) {
      const id = def.manifest.id;
      const snippet =
        COMPONENT_SNIPPETS[id] ??
        DOMAIN_SNIPPETS[id] ??
        (id.startsWith('action.') ? getActionSnippet(id) : undefined);
      if (!snippet) {
        missingEmitters.push(id);
      }
    }
    expect(missingEmitters, `Templates missing generator emitters: ${missingEmitters.join(', ')}`).toEqual([]);

    const orphanEmitters = [
      ...Object.keys(COMPONENT_SNIPPETS),
      ...Object.keys(DOMAIN_SNIPPETS),
    ].filter((id) => !registeredNonCompleteIds.has(id));
    expect(orphanEmitters, `Orphan generator emitters not in defaultRegistry: ${orphanEmitters.join(', ')}`).toEqual([]);
  });

  it('maintains prop name parity between Studio template manifests/renders and Generator emitters', () => {
    const unknownEmitterProps: string[] = [];
    const missingEmitterProps: string[] = [];

    for (const def of nonCompleteTemplates) {
      const id = def.manifest.id;
      if (id.startsWith('action.')) continue; // Action emitters forward entire node.props to executeActionStep

      const snippet = COMPONENT_SNIPPETS[id] ?? DOMAIN_SNIPPETS[id];
      expect(snippet, `Missing emitter snippet for ${id}`).toBeTruthy();

      const manifestProps = new Set(Object.keys(def.manifest.properties));
      const emitterPropKeys = extractPropKeys(snippet!, 'node.props.');
      for (const propKey of emitterPropKeys) {
        if (!manifestProps.has(propKey)) {
          unknownEmitterProps.push(`${id}.${propKey}`);
        }
      }

      const studioOnly = STUDIO_ONLY_PROPS[id] ?? new Set<string>();
      const studioRenderPropKeys = extractPropKeys(def.render.toString(), 'instance.props.');
      const emitterPropSet = new Set(emitterPropKeys);
      for (const propKey of studioRenderPropKeys) {
        if (studioOnly.has(propKey)) continue;
        if (!emitterPropSet.has(propKey)) {
          missingEmitterProps.push(`${id}.${propKey}`);
        }
      }
    }

    expect(
      unknownEmitterProps,
      `Emitter snippets reference props not declared in manifest: ${unknownEmitterProps.join(', ')}`,
    ).toEqual([]);
    expect(
      missingEmitterProps,
      `Studio props dropped by Generator emitters: ${missingEmitterProps.join(', ')}`,
    ).toEqual([]);
  });

  it('resolves every template category cleanly in generateAppFiles() without fallback stubs', () => {
    const categories = Array.from(new Set(nonCompleteTemplates.map((d) => d.manifest.category)));
    expect(categories.sort()).toEqual([
      'Action',
      'Auth',
      'Business',
      'Data',
      'Device',
      'Ecommerce',
      'Layout',
      'UI',
      'Visualization',
    ]);

    for (const category of categories) {
      const ids = nonCompleteTemplates
        .filter((d) => d.manifest.category === category)
        .map((d) => d.manifest.id)
        .sort();
      const project = buildAllTemplatesProject(ids, `Parity ${category} App`);
      const generated = generateAppFiles(project);

      expect(generated.usedTemplates).toEqual(ids);
      const usedTemplatesSource = generated.files['src/components/UsedTemplates.tsx'];
      expect(usedTemplatesSource).toBeTruthy();
      expect(usedTemplatesSource, `Fallback stub emitted for category ${category}`).not.toContain(
        FALLBACK_STUB_SIGNATURE,
      );
      for (const id of ids) {
        expect(usedTemplatesSource).toContain(JSON.stringify(id));
      }
    }
  });

  it('generates and compiles all 85 non-CompleteProject templates together with tsc --noEmit and vite build', () => {
    const allIds = nonCompleteTemplates.map((d) => d.manifest.id).sort();
    const project = buildAllTemplatesProject(allIds, 'All 85 Templates Parity Build');
    const generated = generateAppFiles(project);

    expect(generated.usedTemplates).toEqual(allIds);
    expect(generated.files['src/components/UsedTemplates.tsx']).not.toContain(FALLBACK_STUB_SIGNATURE);

    const tempAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-gen-parity85-'));
    try {
      for (const [rel, content] of Object.entries(generated.files)) {
        const dest = path.join(tempAppDir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, content, 'utf8');
      }
      const rootNodeModules = path.resolve(process.cwd(), 'node_modules');
      fs.symlinkSync(rootNodeModules, path.join(tempAppDir, 'node_modules'), 'junction');

      try {
        execSync('npx tsc --noEmit', { cwd: tempAppDir, stdio: 'pipe' });
      } catch (err: any) {
        throw new Error(`tsc failed for all-85 templates:\n${err.stdout?.toString() || ''}\n${err.stderr?.toString() || ''}`);
      }
      try {
        execSync('npx vite build', { cwd: tempAppDir, stdio: 'pipe' });
      } catch (err: any) {
        throw new Error(`vite build failed for all-85 templates:\n${err.stdout?.toString() || ''}\n${err.stderr?.toString() || ''}`);
      }

      expect(fs.existsSync(path.join(tempAppDir, 'dist', 'index.html'))).toBe(true);
      const distAssets = fs.readdirSync(path.join(tempAppDir, 'dist', 'assets'));
      expect(distAssets.some((f) => f.endsWith('.js'))).toBe(true);
      expect(distAssets.some((f) => f.endsWith('.css'))).toBe(true);
    } finally {
      fs.rmSync(tempAppDir, { recursive: true, force: true });
    }
  }, 30000);
});

describe('T32 — Exported support ticket lifecycle, rate limiting & admin reply workflow', () => {
  it('validates support ticket state transitions and sanitizes XSS payloads in supportContracts', () => {
    // Primary lifecycle chain: open -> in_progress -> resolved -> closed
    expect(canTransitionTicketStatus('open', 'in_progress')).toBe(true);
    expect(canTransitionTicketStatus('in_progress', 'resolved')).toBe(true);
    expect(canTransitionTicketStatus('resolved', 'closed')).toBe(true);
    expect(canTransitionTicketStatus('open', 'waiting_customer')).toBe(true);
    expect(canTransitionTicketStatus('waiting_customer', 'open')).toBe(true);
    expect(canTransitionTicketStatus('resolved', 'open')).toBe(true);

    // Invalid backwards, self, and terminal transitions
    expect(canTransitionTicketStatus('in_progress', 'open')).toBe(false);
    expect(canTransitionTicketStatus('resolved', 'in_progress')).toBe(false);
    expect(canTransitionTicketStatus('resolved', 'waiting_customer')).toBe(false);
    expect(canTransitionTicketStatus('open', 'open')).toBe(false);
    for (const target of ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed']) {
      const res = validateTicketTransition('closed', target);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.status).toBe(409);
        expect(res.code).toBe(INVALID_TICKET_TRANSITION_CODE);
        expect(res.allowed).toEqual([]);
      }
    }

    const unknownRes = validateTicketTransition('open', 'bogus_status');
    expect(unknownRes.ok).toBe(false);
    if (!unknownRes.ok) {
      expect(unknownRes.status).toBe(400);
      expect(unknownRes.code).toBe('INVALID_TICKET_STATUS');
    }

    expect(ALLOWED_TICKET_TRANSITIONS.closed).toEqual([]);
    expect(SUPPORT_LIMITS.minSubjectLength).toBe(3);
    expect(SUPPORT_LIMITS.maxSubjectLength).toBe(140);
    expect(SUPPORT_LIMITS.minMessageLength).toBe(2);
    expect(SUPPORT_LIMITS.maxMessageLength).toBe(2000);

    // XSS sanitization cases
    expect(sanitizeSupportText('<script>alert("xss")</script>Hỏi đơn hàng')).toBe('Hỏi đơn hàng');
    expect(sanitizeSupportText('<scr<script>ipt>alert(1)</scr</script>ipt>Xin chào')).toBe('Xin chào');
    expect(sanitizeSupportText('<img src=x onerror=alert(1)>Cần hỗ trợ')).toBe('Cần hỗ trợ');
    expect(sanitizeSupportText('<svg/onload=alert(1)>')).toBe('');
    expect(sanitizeSupportText('<style>body{display:none}</style>Nội dung')).toBe('Nội dung');
    expect(sanitizeSupportText('ja\x00vascript:alert(1) data:text/html,boom')).not.toMatch(/javascript:|data:text\/html/i);
    expect(sanitizeSupportText('2 < 5 & 5 > 3')).toBe('2 &lt; 5 & 5 &gt; 3');
  });

  it('enforces ticket status transitions, admin auth (401/403), input bounds, XSS sanitization, PII protection, rate limits, and reply persistence', async () => {
    const project = createProjectFromCompleteTemplate('project.clothing_store', 'Support Lifecycle Store');
    const files = generateFullStackBundle(project);
    expect(files['server/support.mjs']).toBeTruthy();

    const tempAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-gen-t32-'));
    let serverProc: ReturnType<typeof spawn> | null = null;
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
        '<!doctype html><html><body><div id="root">Support Store</div></body></html>',
        'utf8',
      );
      const rootNodeModules = path.resolve(process.cwd(), 'node_modules');
      fs.symlinkSync(rootNodeModules, path.join(tempAppDir, 'node_modules'), 'junction');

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
      for (let attempt = 0; attempt < 50; attempt += 1) {
        if (serverProc.exitCode !== null) break;
        try {
          const r = await fetch(`${baseUrl}/api/health/ready`);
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

      // 1. Public guest ticket creation: never exposes email/phone PII and sanitizes XSS
      const guestCreateRes = await fetch(`${baseUrl}/api/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: '<svg onload=alert(1)>Guest Customer',
          customerEmail: 'guest.pii@example.com',
          customerPhone: '+84901234567',
          phone: '0901234567',
          category: 'shipping',
          orderRef: '<b>ORD-9001</b>',
          subject: '<script>alert("xss")</script>Hỏi tình trạng đơn hàng',
          message: '<img src=x onerror=alert(1)>Đơn hàng cần kiểm tra tiến độ',
        }),
      });
      expect(guestCreateRes.status).toBe(201);
      const guestRaw = await guestCreateRes.text();
      expect(guestRaw).not.toContain('guest.pii@example.com');
      expect(guestRaw).not.toContain('+84901234567');
      expect(guestRaw).not.toContain('0901234567');
      expect(guestRaw).not.toContain('customerEmail');
      expect(guestRaw).not.toContain('customerPhone');
      expect(guestRaw).not.toContain('<script');
      const guestJson = JSON.parse(guestRaw) as any;
      expect(guestJson.ok).toBe(true);
      expect(guestJson.ticket.status).toBe('open');
      expect(guestJson.ticket.subject).toBe('Hỏi tình trạng đơn hàng');
      expect(guestJson.ticket.orderRef).toBe('ORD-9001');

      // Public policies endpoint also never leaks customer PII
      const pubPoliciesRaw = await (await fetch(`${baseUrl}/api/policies`)).text();
      expect(pubPoliciesRaw).not.toContain('guest.pii@example.com');
      expect(pubPoliciesRaw).not.toContain('0901234567');

      // 2. Input length bounds & pure-XSS rejection
      const shortSubjectRes = await fetch(`${baseUrl}/api/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Valid User',
          customerEmail: 'bounds@example.com',
          category: 'order',
          subject: 'ab',
          message: 'Valid message body',
        }),
      });
      expect(shortSubjectRes.status).toBe(400);

      const xssOnlySubjectRes = await fetch(`${baseUrl}/api/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Valid User',
          customerEmail: 'bounds@example.com',
          category: 'order',
          subject: '<script>alert(1)</script>',
          message: 'Valid message body',
        }),
      });
      expect(xssOnlySubjectRes.status).toBe(400);

      const longSubjectRes = await fetch(`${baseUrl}/api/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Valid User',
          customerEmail: 'bounds@example.com',
          category: 'order',
          subject: 'S'.repeat(141),
          message: 'Valid message body',
        }),
      });
      expect(longSubjectRes.status).toBe(400);

      const longMessageRes = await fetch(`${baseUrl}/api/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Valid User',
          customerEmail: 'bounds@example.com',
          category: 'order',
          subject: 'Valid subject',
          message: 'M'.repeat(2001),
        }),
      });
      expect(longMessageRes.status).toBe(400);

      const xssOnlyMessageRes = await fetch(`${baseUrl}/api/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Valid User',
          customerEmail: 'bounds@example.com',
          category: 'order',
          subject: 'Valid subject',
          message: '<svg onload=alert(1)>',
        }),
      });
      expect(xssOnlyMessageRes.status).toBe(400);

      // 3. Register customer and create authenticated ticket
      const regCust = (await (
        await fetch(`${baseUrl}/api/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Linh Customer', email: 'linh.t32@example.com', password: 'Password123!' }),
        })
      ).json()) as any;
      expect(regCust.ok).toBe(true);
      const custToken = regCust.token as string;

      const custTicketRes = await fetch(`${baseUrl}/api/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${custToken}` },
        body: JSON.stringify({
          category: 'returns',
          orderRef: 'ORD-T32',
          subject: '<scr<script>ipt>alert(1)</scr</script>ipt>Đổi sản phẩm bị lỗi',
          message: 'Vui lòng hỗ trợ đổi size <img src=x onerror=alert(1)> javascript:alert(2)',
        }),
      });
      expect(custTicketRes.status).toBe(201);
      const custTicketData = (await custTicketRes.json()) as any;
      const ticketId = custTicketData.ticket.id as string;
      expect(custTicketData.ticket.status).toBe('open');
      expect(custTicketData.ticket.subject).toBe('Đổi sản phẩm bị lỗi');
      expect(custTicketData.message.body).not.toContain('<img');
      expect(custTicketData.message.body).not.toContain('onerror');
      expect(custTicketData.message.body).not.toContain('javascript:');
      expect(custTicketData.message.body).toContain('Vui lòng hỗ trợ đổi size');

      // 4. Unauthorized admin access rejection (401 unauthenticated, 403 non-admin customer)
      expect((await fetch(`${baseUrl}/api/admin/support/tickets`)).status).toBe(401);
      expect((await fetch(`${baseUrl}/api/admin/support/tickets/${ticketId}`)).status).toBe(401);
      expect(
        (
          await fetch(`${baseUrl}/api/admin/support/tickets/${ticketId}/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ body: 'Unauth reply' }),
          })
        ).status,
      ).toBe(401);
      expect(
        (
          await fetch(`${baseUrl}/api/admin/support/tickets/${ticketId}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'in_progress' }),
          })
        ).status,
      ).toBe(401);

      expect(
        (
          await fetch(`${baseUrl}/api/admin/support/tickets`, {
            headers: { Authorization: `Bearer ${custToken}` },
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await fetch(`${baseUrl}/api/admin/support/tickets/${ticketId}`, {
            headers: { Authorization: `Bearer ${custToken}` },
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await fetch(`${baseUrl}/api/admin/support/tickets/${ticketId}/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${custToken}` },
            body: JSON.stringify({ body: 'Customer trying admin reply' }),
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await fetch(`${baseUrl}/api/admin/support/tickets/${ticketId}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${custToken}` },
            body: JSON.stringify({ status: 'in_progress' }),
          })
        ).status,
      ).toBe(403);

      // 5. Admin login, list all tickets, enforce valid lifecycle transitions & admin reply workflow
      const adminLogin = (await (
        await fetch(`${baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'admin@store.com', password: 'Admin1234!' }),
        })
      ).json()) as any;
      expect(adminLogin.ok).toBe(true);
      const adminToken = adminLogin.token as string;

      const adminListRes = await fetch(`${baseUrl}/api/admin/support/tickets`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(adminListRes.status).toBe(200);
      const adminListData = (await adminListRes.json()) as any;
      expect(adminListData.tickets.length).toBeGreaterThanOrEqual(2);
      expect(adminListData.tickets.some((t: any) => t.id === ticketId)).toBe(true);

      // open -> in_progress (valid)
      const toInProgress = await fetch(`${baseUrl}/api/admin/support/tickets/${ticketId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'in_progress' }),
      });
      expect(toInProgress.status).toBe(200);
      expect(((await toInProgress.json()) as any).ticket.status).toBe('in_progress');

      // in_progress -> open (invalid backwards transition -> 409)
      const backToOpen = await fetch(`${baseUrl}/api/admin/support/tickets/${ticketId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'open' }),
      });
      expect(backToOpen.status).toBe(409);
      const backToOpenData = (await backToOpen.json()) as any;
      expect(backToOpenData.code).toBe('INVALID_TICKET_TRANSITION');
      expect(backToOpenData.from).toBe('in_progress');
      expect(backToOpenData.to).toBe('open');
      expect(Array.isArray(backToOpenData.allowed)).toBe(true);

      // in_progress -> in_progress (redundant self-transition -> 409)
      const selfTransition = await fetch(`${baseUrl}/api/admin/support/tickets/${ticketId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'in_progress' }),
      });
      expect(selfTransition.status).toBe(409);

      // Admin reply + transition in_progress -> resolved with XSS sanitization
      const adminReplyRes = await fetch(`${baseUrl}/api/admin/support/tickets/${ticketId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          body: '<iframe src="javascript:alert(1)"></iframe>Đã xác nhận đổi size và gửi hàng mới.',
          status: 'resolved',
          isInternal: false,
        }),
      });
      expect(adminReplyRes.status).toBe(201);
      const adminReplyData = (await adminReplyRes.json()) as any;
      expect(adminReplyData.ok).toBe(true);
      expect(adminReplyData.ticket.status).toBe('resolved');
      expect(adminReplyData.message.body).toBe('Đã xác nhận đổi size và gửi hàng mới.');
      expect(adminReplyData.message.body).not.toContain('<iframe');
      expect(adminReplyData.message.body).not.toContain('javascript:');

      // resolved -> in_progress via status PATCH or reply status is rejected (409)
      const resolvedToInProgress = await fetch(`${baseUrl}/api/admin/support/tickets/${ticketId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'in_progress' }),
      });
      expect(resolvedToInProgress.status).toBe(409);
      expect(((await resolvedToInProgress.json()) as any).code).toBe('INVALID_TICKET_TRANSITION');

      const badReplyTransition = await fetch(`${baseUrl}/api/admin/support/tickets/${ticketId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ body: 'Should not save on bad transition', status: 'waiting_customer' }),
      });
      expect(badReplyTransition.status).toBe(409);

      // Defense-in-depth: even if raw XSS is written directly to SQLite, API output sanitizes it
      const dbPath = path.join(tempAppDir, 'server', 'app-data.sqlite');
      const db = new DatabaseSync(dbPath);
      db.prepare(
        "INSERT INTO support_messages (id, ticket_id, sender_role, sender_name, body, is_internal, created_at) VALUES (?, ?, 'admin', 'Support', '<script>steal()</script>Stored row text', 0, ?)",
      ).run('msg_raw_xss_probe', ticketId, new Date().toISOString());
      db.close();

      const custDetailRes = await fetch(`${baseUrl}/api/support/tickets/${ticketId}`, {
        headers: { Authorization: `Bearer ${custToken}` },
      });
      expect(custDetailRes.status).toBe(200);
      const custDetailRaw = await custDetailRes.text();
      expect(custDetailRaw).not.toContain('<script>');
      expect(custDetailRaw).not.toContain('steal()');
      expect(custDetailRaw).not.toContain('admin@store.com');
      const custDetail = JSON.parse(custDetailRaw) as any;
      expect(custDetail.ticket.status).toBe('resolved');
      expect(custDetail.messages.some((m: any) => m.body === 'Đã xác nhận đổi size và gửi hàng mới.')).toBe(true);
      expect(custDetail.messages.some((m: any) => m.body === 'Stored row text')).toBe(true);

      // resolved -> closed (valid terminal transition)
      const toClosed = await fetch(`${baseUrl}/api/admin/support/tickets/${ticketId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'closed' }),
      });
      expect(toClosed.status).toBe(200);
      expect(((await toClosed.json()) as any).ticket.status).toBe('closed');

      // closed -> any status is rejected with 409 (terminal state)
      const reopenClosed = await fetch(`${baseUrl}/api/admin/support/tickets/${ticketId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'open' }),
      });
      expect(reopenClosed.status).toBe(409);
      const reopenClosedData = (await reopenClosed.json()) as any;
      expect(reopenClosedData.code).toBe('INVALID_TICKET_TRANSITION');
      expect(reopenClosedData.allowed).toEqual([]);

      // Public admin reply on closed ticket rejected with 409
      const adminReplyClosed = await fetch(`${baseUrl}/api/admin/support/tickets/${ticketId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ body: 'Public reply after close', isInternal: false }),
      });
      expect(adminReplyClosed.status).toBe(409);

      // Customer reply on closed ticket rejected with 409
      const custReplyClosed = await fetch(`${baseUrl}/api/support/tickets/${ticketId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${custToken}` },
        body: JSON.stringify({ body: 'Customer reply after close' }),
      });
      expect(custReplyClosed.status).toBe(409);

      // 6. Rate limiting: 5 writes allowed per minute, 6th rejected with 429
      const regRate = (await (
        await fetch(`${baseUrl}/api/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Rate User', email: 'rate.t32@example.com', password: 'Password123!' }),
        })
      ).json()) as any;
      const rateToken = regRate.token as string;
      for (let i = 1; i <= 5; i += 1) {
        const r = await fetch(`${baseUrl}/api/support/tickets`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${rateToken}` },
          body: JSON.stringify({
            category: 'other',
            subject: `Rate test ticket #${i}`,
            message: `Checking rate limit attempt ${i}.`,
          }),
        });
        expect(r.status).toBe(201);
      }
      const rateExceeded = await fetch(`${baseUrl}/api/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${rateToken}` },
        body: JSON.stringify({
          category: 'other',
          subject: 'Rate test ticket #6',
          message: 'Must be rate limited.',
        }),
      });
      expect(rateExceeded.status).toBe(429);
      const rateExceededData = (await rateExceeded.json()) as any;
      expect(rateExceededData.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    } finally {
      if (serverProc && serverProc.exitCode === null) {
        serverProc.kill();
      }
      await new Promise((r) => setTimeout(r, 150));
      fs.rmSync(tempAppDir, { recursive: true, force: true });
    }
  }, 30000);
});

describe('T33 — Store SEO emitter XML escaping, canonical URLs & JSON-LD validation', () => {
  async function loadGeneratedSeoModule(project: Project) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-gen-t33-seo-'));
    const file = path.join(dir, 'seo.mjs');
    fs.writeFileSync(file, generateStoreSeoModule(project), 'utf8');
    try {
      return await import(`${pathToFileURL(file).href}?v=${Date.now()}-${Math.random()}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  it('escapes all XML entities in sitemap.xml <loc> entries, handles Unicode/Vietnamese slugs, and normalizes trailing slashes & origins', async () => {
    const prevSiteUrl = process.env.SITE_URL;
    delete process.env.SITE_URL;
    const project = createProjectFromCompleteTemplate('project.clothing_store', 'Việt Store & Co');
    const seoMod = await loadGeneratedSeoModule(project);
    const app = Fastify({ logger: false });

    try {
      // Direct helper verification for all 5 XML predefined entities & control character stripping
      expect(seoMod.escapeXml(`https://shop.vn/?a=1&b=<tag>&c="q"&d='s'\u0000\u001f`)).toBe(
        'https://shop.vn/?a=1&amp;b=&lt;tag&gt;&amp;c=&quot;q&quot;&amp;d=&apos;s&apos;',
      );
      expect(seoMod.getSiteOrigin('  HTTPS://Shop.Example.VN:443///  ')).toBe('https://shop.example.vn');
      expect(seoMod.getSiteOrigin('http://localhost:4000///')).toBe('http://localhost:4000');
      expect(seoMod.getSiteOrigin('javascript:alert(1)')).toBe('');
      expect(seoMod.getSiteOrigin('https://user:pass@shop.example.vn/')).toBe('');
      expect(seoMod.getSiteOrigin('https://shop.example.vn/?q=1')).toBe('');
      expect(seoMod.getSiteOrigin('https://shop.example.vn/#frag')).toBe('');
      expect(seoMod.getSiteOrigin('https://shop.example.vn/subpath')).toBe('');

      const products = [
        { id: 'áo-dài-truyền-thống-việt-nam', name: 'Áo Dài Truyền Thống', price: 950000, stock: 5 },
        { id: `combo-a&b<c>d"e'f`, name: 'Special Combo', price: 120000, stock: 3 },
        { id: '   ', name: 'Blank ID should be skipped', price: 10, stock: 1 },
        null,
      ];

      seoMod.registerStoreSeo(app, {
        siteUrl: '  HTTPS://Shop.Example.VN:443///  ',
        listProducts: () => products,
        getProduct: (id: string) => products.find((p) => p && p.id === id) ?? null,
        project: { name: project.name, description: project.description || '', theme: project.theme },
      });

      const robotsRes = await app.inject({ method: 'GET', url: '/robots.txt' });
      expect(robotsRes.statusCode).toBe(200);
      expect(robotsRes.headers['content-type']).toContain('text/plain');
      expect(robotsRes.body).toContain('User-agent: *');
      expect(robotsRes.body).toContain('Disallow: /admin');
      expect(robotsRes.body).toContain('Disallow: /api/');
      expect(robotsRes.body).toContain('Sitemap: https://shop.example.vn/sitemap.xml');
      expect(robotsRes.body).not.toContain('///sitemap.xml');

      const sitemapRes = await app.inject({ method: 'GET', url: '/sitemap.xml' });
      expect(sitemapRes.statusCode).toBe(200);
      expect(sitemapRes.headers['content-type']).toContain('application/xml');
      expect(sitemapRes.body).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(sitemapRes.body).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');

      const locMatches = [...sitemapRes.body.matchAll(/<loc>([\s\S]*?)<\/loc>/g)].map((m) => m[1]);
      // Root + 2 valid products (blank id and null skipped)
      expect(locMatches).toEqual([
        'https://shop.example.vn/',
        'https://shop.example.vn/products/%C3%A1o-d%C3%A0i-truy%E1%BB%81n-th%E1%BB%91ng-vi%E1%BB%87t-nam',
        'https://shop.example.vn/products/combo-a%26b%3Cc%3Ed%22e&apos;f',
      ]);

      // Invariant: zero unescaped XML special characters inside any <loc> entry
      for (const loc of locMatches) {
        expect(loc).not.toMatch(/[<>'"]/);
        expect(loc.replace(/&(?:amp|lt|gt|quot|apos);/g, '')).not.toContain('&');
      }
    } finally {
      await app.close();
      if (prevSiteUrl === undefined) delete process.env.SITE_URL;
      else process.env.SITE_URL = prevSiteUrl;
    }
  });

  it('safely escapes </script>, HTML tags, and $ replacement tokens in Product and BreadcrumbList JSON-LD and canonical meta tags', async () => {
    const prevSiteUrl = process.env.SITE_URL;
    delete process.env.SITE_URL;
    const maliciousStoreName = `Áo Dài & Co </script><script>alert("store")</script> $& $'`;
    const project = createProjectFromCompleteTemplate('project.clothing_store', maliciousStoreName);
    project.theme.currency = 'VND';
    project.theme.locale = 'vi-VN';

    const seoMod = await loadGeneratedSeoModule(project);
    const app = Fastify({ logger: false });

    const maliciousProduct = {
      id: `áo-dài-&-"đặc-biệt"'<1>`,
      name: `Áo Dài Lụa & Ren </script><script>alert(1)</script> "$&" $' <img src=x onerror=alert(1)>`,
      description: `Chất liệu <tơ tằm> & "lụa" 'cao cấp' </script><svg onload=alert(2)> $& $\``,
      sku: 'SKU-</script><script>x()</script>',
      price: 1250000,
      stock: 8,
      imageUrl: '/images/ao-dai.jpg?size=l&ref=</script>',
    };

    try {
      seoMod.registerStoreSeo(app, {
        siteUrl: 'https://shop.example.vn///',
        listProducts: () => [maliciousProduct],
        getProduct: (id: string) => (id === maliciousProduct.id ? maliciousProduct : null),
        renderIndexHtml: () =>
          '<!doctype html><html lang="vi"><head><title>Default</title></head><body><div id="root"></div></body></html>',
        project: { name: project.name, description: project.description || '', theme: project.theme },
      });

      const res = await app.inject({
        method: 'GET',
        url: `/products/${encodeURIComponent(maliciousProduct.id)}`,
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      const html = res.body;

      // Zero unescaped script/HTML injection vectors anywhere in the page
      expect(html).not.toContain('<script>alert(');
      expect(html).not.toContain('<img src=x onerror=');
      expect(html).not.toContain('<svg onload=');

      // Canonical URL normalized cleanly and HTML-escaped
      const expectedCanonical = `https://shop.example.vn/products/${encodeURIComponent(maliciousProduct.id)}`;
      expect(html).toContain(`<link rel="canonical" href="${seoMod.escapeHtml(expectedCanonical)}" />`);

      // Title and meta description properly escaped without $&/$' corruption
      const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
      expect(titleMatch).toBeTruthy();
      expect(titleMatch![1]).toBe(seoMod.escapeHtml(`${maliciousProduct.name} | ${maliciousStoreName}`));

      const descMatch = html.match(/<meta name="description" content="([^"]*)" \/>/i);
      expect(descMatch).toBeTruthy();
      expect(descMatch![1]).toBe(seoMod.escapeHtml(maliciousProduct.description));

      // Exactly two <script> tags: Product JSON-LD and BreadcrumbList JSON-LD
      const allScriptOpenTags = html.match(/<script\b/gi) ?? [];
      expect(allScriptOpenTags).toHaveLength(2);

      const jsonLdBlocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map(
        (m) => m[1],
      );
      expect(jsonLdBlocks).toHaveLength(2);

      // Both JSON-LD payloads must escape < to \u003c and contain zero raw < or > or </script
      for (const rawJson of jsonLdBlocks) {
        expect(rawJson).not.toContain('<');
        expect(rawJson).not.toContain('>');
        expect(rawJson.toLowerCase()).not.toContain('</script');
        expect(rawJson).toContain('\\u003c/script');
      }

      const parsedBlocks = jsonLdBlocks.map((raw) => JSON.parse(raw));
      const productLd = parsedBlocks.find((d) => d['@type'] === 'Product');
      const breadcrumbLd = parsedBlocks.find((d) => d['@type'] === 'BreadcrumbList');

      expect(productLd).toBeTruthy();
      expect(productLd['@context']).toMatch(/^https:\/\/schema\.org\/?$/);
      expect(productLd.name).toBe(maliciousProduct.name);
      expect(productLd.description).toBe(maliciousProduct.description);
      expect(productLd.sku).toBe(maliciousProduct.sku);
      expect(productLd.offers).toEqual({
        '@type': 'Offer',
        url: expectedCanonical,
        priceCurrency: 'VND',
        price: 1250000,
        availability: 'https://schema.org/InStock',
      });
      expect(productLd.image).toEqual([`https://shop.example.vn${maliciousProduct.imageUrl}`]);

      expect(breadcrumbLd).toBeTruthy();
      expect(breadcrumbLd['@context']).toMatch(/^https:\/\/schema\.org\/?$/);
      expect(breadcrumbLd.itemListElement).toEqual([
        { '@type': 'ListItem', position: 1, name: maliciousStoreName, item: 'https://shop.example.vn/' },
        { '@type': 'ListItem', position: 2, name: maliciousProduct.name, item: expectedCanonical },
      ]);
    } finally {
      await app.close();
      if (prevSiteUrl === undefined) delete process.env.SITE_URL;
      else process.env.SITE_URL = prevSiteUrl;
    }
  });

  it('handles missing or invalid base URL fallback cleanly and preserves robots.txt disallow rules', async () => {
    const prevSiteUrl = process.env.SITE_URL;
    process.env.SITE_URL = '   ';
    const project = createProjectFromCompleteTemplate('project.clothing_store', 'Fallback Store');
    const seoMod = await loadGeneratedSeoModule(project);
    const app = Fastify({ logger: false });

    const product = {
      id: 'san-pham-1',
      name: 'Sản Phẩm Cơ Bản',
      description: 'Mô tả sản phẩm',
      price: 'not-a-number',
      stock: 0,
      imageUrl: 'javascript:alert(1)',
    };

    try {
      seoMod.registerStoreSeo(app, {
        siteUrl: 'javascript:alert(1)',
        listProducts: () => [product],
        getProduct: (id: string) => (id === product.id ? product : null),
        project: { name: project.name, description: project.description || '', theme: project.theme },
      });

      // robots.txt keeps disallow rules for /admin and /api/, and omits Sitemap when base URL is missing/invalid
      const robotsRes = await app.inject({ method: 'GET', url: '/robots.txt' });
      expect(robotsRes.statusCode).toBe(200);
      expect(robotsRes.body).toContain('User-agent: *');
      expect(robotsRes.body).toContain('Allow: /');
      expect(robotsRes.body).toContain('Disallow: /api/');
      expect(robotsRes.body).toContain('Disallow: /admin');
      expect(robotsRes.body).toContain('Disallow: /account');
      expect(robotsRes.body).toContain('Disallow: /cart');
      expect(robotsRes.body).not.toContain('Sitemap:');

      // sitemap.xml returns 404 when no valid origin is configured
      const sitemapRes = await app.inject({ method: 'GET', url: '/sitemap.xml' });
      expect(sitemapRes.statusCode).toBe(404);

      // Product page falls back to relative canonical URL, excludes unsafe image URL, coerces NaN price to 0, omits BreadcrumbList
      const prodRes = await app.inject({ method: 'GET', url: '/products/san-pham-1' });
      expect(prodRes.statusCode).toBe(200);
      expect(prodRes.body).toContain('<link rel="canonical" href="/products/san-pham-1" />');
      expect(prodRes.body).not.toContain('javascript:alert(1)');

      const jsonLdBlocks = [...prodRes.body.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map(
        (m) => JSON.parse(m[1]),
      );
      expect(jsonLdBlocks).toHaveLength(1);
      expect(jsonLdBlocks[0]['@type']).toBe('Product');
      expect(jsonLdBlocks[0].offers.url).toBe('/products/san-pham-1');
      expect(jsonLdBlocks[0].offers.price).toBe(0);
      expect(jsonLdBlocks[0].offers.availability).toBe('https://schema.org/OutOfStock');
      expect(jsonLdBlocks[0].image).toBeUndefined();
    } finally {
      await app.close();
      if (prevSiteUrl === undefined) delete process.env.SITE_URL;
      else process.env.SITE_URL = prevSiteUrl;
    }
  });
});
