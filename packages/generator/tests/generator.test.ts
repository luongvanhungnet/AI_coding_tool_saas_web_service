import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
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
});
