import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createProjectFromCompleteTemplate } from '@templateforge/templates';
import { generateFullStackBundle } from '../src/index.js';

describe('packages/generator — flash sales module, checkout transaction, and UI bundle', () => {
  it('validates CRUD, [startsAt, endsAt) window transitions, deterministic offer selection, and quota restore in standalone server/sales.mjs', async () => {
    const project = createProjectFromCompleteTemplate('project.clothing_store', 'Standalone Sales Test');
    const files = generateFullStackBundle(project);
    expect(files['server/sales.mjs']).toBeTruthy();

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-sales-mod-'));
    const db = new DatabaseSync(':memory:');
    try {
      const salesPath = path.join(tempDir, 'sales.mjs');
      fs.writeFileSync(salesPath, files['server/sales.mjs'], 'utf8');
      const mod = await import(pathToFileURL(salesPath).href);

      let nowMs = Date.parse('2026-11-10T10:00:00.000Z');
      const products = new Map<string, Record<string, any>>([
        ['p_stock', { id: 'p_stock', name: 'Wool Coat', price: 100, stock: 10 }],
        ['p_qty', { id: 'p_qty', name: 'Legacy Scarf', price: 50, quantity: 5 }],
      ]);

      const service = mod.createSalesService({
        db,
        getProduct: (id: string) => products.get(String(id)) ?? null,
        listProducts: () => Array.from(products.values()),
        now: () => nowMs,
      });

      // Validation errors
      expect(service.createSale({ title: '', productId: 'p_stock', discountType: 'percent', discountValue: 10, startsAt: '2026-11-10T11:00:00.000Z', endsAt: '2026-11-10T12:00:00.000Z', quotaTotal: 5 }).ok).toBe(false);
      expect(service.createSale({ title: 'Missing Prod', productId: 'unknown', discountType: 'percent', discountValue: 10, startsAt: '2026-11-10T11:00:00.000Z', endsAt: '2026-11-10T12:00:00.000Z', quotaTotal: 5 }).status).toBe(404);
      expect(service.createSale({ title: 'Bad Type', productId: 'p_stock', discountType: 'bogo', discountValue: 10, startsAt: '2026-11-10T11:00:00.000Z', endsAt: '2026-11-10T12:00:00.000Z', quotaTotal: 5 }).ok).toBe(false);
      expect(service.createSale({ title: 'Bad Pct', productId: 'p_stock', discountType: 'percent', discountValue: 110, startsAt: '2026-11-10T11:00:00.000Z', endsAt: '2026-11-10T12:00:00.000Z', quotaTotal: 5 }).ok).toBe(false);
      expect(service.createSale({ title: 'Bad Fixed', productId: 'p_stock', discountType: 'fixed', discountValue: 150, startsAt: '2026-11-10T11:00:00.000Z', endsAt: '2026-11-10T12:00:00.000Z', quotaTotal: 5 }).ok).toBe(false);
      expect(service.createSale({ title: 'Bad FixedPrice', productId: 'p_stock', discountType: 'fixed_price', discountValue: 120, startsAt: '2026-11-10T11:00:00.000Z', endsAt: '2026-11-10T12:00:00.000Z', quotaTotal: 5 }).ok).toBe(false);
      expect(service.createSale({ title: 'Bad Window', productId: 'p_stock', discountType: 'percent', discountValue: 10, startsAt: '2026-11-10T12:00:00.000Z', endsAt: '2026-11-10T12:00:00.000Z', quotaTotal: 5 }).ok).toBe(false);
      expect(service.createSale({ title: 'Float Quota', productId: 'p_stock', discountType: 'percent', discountValue: 10, startsAt: '2026-11-10T11:00:00.000Z', endsAt: '2026-11-10T12:00:00.000Z', quotaTotal: 2.5 }).ok).toBe(false);
      expect(service.createSale({ title: 'Bad MaxPerOrder', productId: 'p_stock', discountType: 'percent', discountValue: 10, startsAt: '2026-11-10T11:00:00.000Z', endsAt: '2026-11-10T12:00:00.000Z', quotaTotal: 3, maxPerOrder: 4 }).ok).toBe(false);

      const startIso = '2026-11-10T11:00:00.000Z';
      const endIso = '2026-11-10T12:00:00.000Z';
      const created = service.createSale({
        title: 'Noon Coat Drop',
        productId: 'p_stock',
        discountType: 'fixed_price',
        discountValue: 70,
        startsAt: startIso,
        endsAt: endIso,
        quotaTotal: 4,
        maxPerOrder: 2,
      }, 'admin@store.com');
      expect(created.ok).toBe(true);
      expect(created.status).toBe(201);
      const saleId = created.sale.id;

      // Also create a worse overlapping active campaign on p_stock to test deterministic single active offer
      const worse = service.createSale({
        title: 'Smaller Drop',
        productId: 'p_stock',
        discountType: 'percent',
        discountValue: 10,
        startsAt: startIso,
        endsAt: '2026-11-10T13:00:00.000Z',
        quotaTotal: 10,
      }, 'admin@store.com');
      expect(worse.ok).toBe(true);

      // Before startsAt: upcoming only
      nowMs = Date.parse(startIso) - 1;
      const beforeOffers = service.getPublicOffers(nowMs);
      expect(beforeOffers.active).toHaveLength(0);
      expect(beforeOffers.upcoming.some((o: any) => o.id === saleId)).toBe(true);
      expect(service.resolveOfferForCheckout('p_stock', 10000, 1, { nowMs }).offer).toBeNull();
      expect(service.resolveOfferForCheckout('p_stock', 10000, 1, { requestedSaleId: saleId, nowMs }).ok).toBe(false);

      // Exactly at startsAt: active, single deterministic offer for p_stock
      nowMs = Date.parse(startIso);
      const activeOffers = service.getPublicOffers(nowMs);
      expect(activeOffers.active).toHaveLength(1);
      expect(activeOffers.active[0].id).toBe(saleId);
      expect(activeOffers.active[0].effectiveUnitPrice).toBe(70);
      expect(activeOffers.upcoming.some((o: any) => o.id === saleId)).toBe(false);

      const resolved = service.resolveOfferForCheckout('p_stock', 10000, 2, { nowMs, productName: 'Wool Coat' });
      expect(resolved.ok).toBe(true);
      expect(resolved.unitPriceMinor).toBe(7000);

      // Consume quota inside tx, enforce quotaTotal >= quotaUsed on PATCH, and verify restoreOrderQuotaInTx
      const cons = service.consumeQuotaInTx({ orderId: 'ord_pending_1', saleId, productId: 'p_stock', quantity: 2, allocationStatus: 'pending', nowMs });
      expect(cons.ok).toBe(true);
      expect(service.getSaleById(saleId).quotaUsed).toBe(2);

      // Cannot lower quotaTotal below quotaUsed or overwrite quotaUsed directly
      expect(service.updateSale(saleId, { quotaTotal: 1 }, 'admin@store.com').ok).toBe(false);
      expect(service.updateSale(saleId, { quotaUsed: 0 }, 'admin@store.com').sale.quotaUsed).toBe(2);

      // Restore pending quota (payment gateway hook) is idempotent
      const r1 = service.restoreOrderQuotaInTx('ord_pending_1', nowMs);
      expect(r1.restoredCount).toBe(1);
      expect(r1.restoredUnits).toBe(2);
      expect(service.getSaleById(saleId).quotaUsed).toBe(0);
      const r2 = service.restoreOrderQuotaInTx('ord_pending_1', nowMs);
      expect(r2.restoredCount).toBe(0);
      expect(service.getSaleById(saleId).quotaUsed).toBe(0);

      // Exactly at endsAt: expired for saleId, worse (ending at 13:00) becomes active
      nowMs = Date.parse(endIso);
      const atEndOffers = service.getPublicOffers(nowMs);
      expect(atEndOffers.active.map((o: any) => o.id)).toEqual([worse.sale.id]);
      expect(service.resolveOfferForCheckout('p_stock', 10000, 1, { requestedSaleId: saleId, nowMs }).status).toBe(409);

      // After both expire: regular catalog price applies
      nowMs = Date.parse('2026-11-10T13:00:00.000Z');
      expect(service.getPublicOffers(nowMs).active).toHaveLength(0);
      const regular = service.resolveOfferForCheckout('p_qty', 5000, 1, { nowMs });
      expect(regular.ok).toBe(true);
      expect(regular.unitPriceMinor).toBe(5000);
      expect(regular.offer).toBeNull();
    } finally {
      db.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('builds generated frontend with StorefrontSales and runs HTTP flash-sale checkout, concurrency, idempotency, and legacy catalog checks', async () => {
    const project = createProjectFromCompleteTemplate('project.clothing_store', 'FlashSale Store');
    const files = generateFullStackBundle(project);

    expect(files['server/sales.mjs']).toBeTruthy();
    expect(files['src/components/StorefrontSales.tsx']).toBeTruthy();
    expect(files['src/pages/PageRenderer.tsx']).toContain('StorefrontSalesPanel');

    const tempAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-sales-http-'));
    let serverProc: ReturnType<typeof spawn> | null = null;
    try {
      for (const [rel, content] of Object.entries(files)) {
        const dest = path.join(tempAppDir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, content, 'utf8');
      }
      const rootNodeModules = path.resolve(process.cwd(), 'node_modules');
      fs.symlinkSync(rootNodeModules, path.join(tempAppDir, 'node_modules'), 'junction');

      try {
        execSync('npx tsc --noEmit', { cwd: tempAppDir, stdio: 'pipe' });
      } catch (err: any) {
        throw new Error(`tsc failed:\n${err.stdout?.toString() || ''}\n${err.stderr?.toString() || ''}`);
      }
      execSync('npx vite build', { cwd: tempAppDir, stdio: 'pipe' });
      expect(fs.existsSync(path.join(tempAppDir, 'dist', 'index.html'))).toBe(true);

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
          if (r.ok) { ready = true; break; }
        } catch {
          // wait
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(ready).toBe(true);

      // 1. Admin auth enforcement (401 unauthenticated, 403 non-admin)
      const unauth = await fetch(`${baseUrl}/api/admin/flash-sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'No Auth' }),
      });
      expect(unauth.status).toBe(401);

      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Buyer', email: 'buyer@example.com', password: 'Password123' }),
      });
      const regData = (await regRes.json()) as any;
      expect(regData.ok).toBe(true);

      const nonAdmin = await fetch(`${baseUrl}/api/admin/flash-sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regData.token}` },
        body: JSON.stringify({ title: 'Customer Attempt' }),
      });
      expect(nonAdmin.status).toBe(403);

      // 2. Admin login and campaign CRUD
      const adminLogin = await (await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@store.com', password: 'Admin1234!' }),
      })).json() as any;
      expect(adminLogin.ok).toBe(true);
      const adminToken = adminLogin.token as string;

      const now = Date.now();
      const createSale = async (payload: Record<string, unknown>) => {
        const res = await fetch(`${baseUrl}/api/admin/flash-sales`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify(payload),
        });
        return { status: res.status, data: (await res.json()) as any };
      };

      // Active deal on cl_1 ($189 -> $100, quota 3, maxPerOrder 2)
      const activeRes = await createSale({
        title: 'Coat Flash Drop',
        productId: 'cl_1',
        discountType: 'fixed_price',
        discountValue: 100,
        startsAt: new Date(now - 60_000).toISOString(),
        endsAt: new Date(now + 3_600_000).toISOString(),
        quotaTotal: 3,
        maxPerOrder: 2,
      });
      expect(activeRes.status).toBe(201);
      const activeSaleId = activeRes.data.sale.id as string;

      // Overlapping worse deal on cl_1 (10% off = $170.10) — deterministic ordering must pick $100
      const worseRes = await createSale({
        title: 'Coat Secondary Promo',
        productId: 'cl_1',
        discountType: 'percent',
        discountValue: 10,
        startsAt: new Date(now - 60_000).toISOString(),
        endsAt: new Date(now + 7_200_000).toISOString(),
        quotaTotal: 5,
      });
      expect(worseRes.status).toBe(201);

      // Upcoming deal on cl_2
      const upcomingRes = await createSale({
        title: 'Shirt Upcoming Drop',
        productId: 'cl_2',
        discountType: 'percent',
        discountValue: 25,
        startsAt: new Date(now + 3_600_000).toISOString(),
        endsAt: new Date(now + 7_200_000).toISOString(),
        quotaTotal: 5,
      });
      expect(upcomingRes.status).toBe(201);

      // Expired deal on cl_3
      const expiredRes = await createSale({
        title: 'Denim Expired Drop',
        productId: 'cl_3',
        discountType: 'fixed',
        discountValue: 40,
        startsAt: new Date(now - 7_200_000).toISOString(),
        endsAt: new Date(now - 3_600_000).toISOString(),
        quotaTotal: 5,
      });
      expect(expiredRes.status).toBe(201);

      // 3. Public offers endpoint returns serverTime, single active offer per item, and upcoming offers
      const publicData = (await (await fetch(`${baseUrl}/api/flash-sales`)).json()) as any;
      expect(publicData.ok).toBe(true);
      expect(Number.isFinite(Date.parse(publicData.serverTime))).toBe(true);
      expect(publicData.active.filter((o: any) => o.productId === 'cl_1')).toHaveLength(1);
      expect(publicData.active[0].id).toBe(activeSaleId);
      expect(publicData.active[0].effectiveUnitPrice).toBe(100);
      expect(publicData.upcoming.some((o: any) => o.productId === 'cl_2')).toBe(true);
      expect(publicData.active.some((o: any) => o.productId === 'cl_3')).toBe(false);
      expect(publicData.upcoming.some((o: any) => o.productId === 'cl_3')).toBe(false);

      // 4. Duplicate line aggregation checks maxPerOrder (2+1 = 3 > 2)
      const dupMaxRes = await fetch(`${baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Sam',
          customerEmail: 'sam@example.com',
          shippingAddress: '10 Oak St',
          paymentMethod: 'Cash on Delivery',
          items: [
            { productId: 'cl_1', quantity: 2, price: 0.01 },
            { productId: 'cl_1', quantity: 1, price: 0.01 },
          ],
        }),
      });
      expect(dupMaxRes.status).toBe(409);

      // Lift maxPerOrder via PATCH and verify duplicate lines > quotaTotal (2+2 = 4 > 3) also fails
      const patchRes = await fetch(`${baseUrl}/api/admin/flash-sales/${activeSaleId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ maxPerOrder: null }),
      });
      expect(patchRes.ok).toBe(true);

      const dupQuotaRes = await fetch(`${baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Sam',
          customerEmail: 'sam@example.com',
          shippingAddress: '10 Oak St',
          paymentMethod: 'Cash on Delivery',
          items: [
            { productId: 'cl_1', quantity: 2, price: 0.01 },
            { productId: 'cl_1', quantity: 2, price: 0.01 },
          ],
        }),
      });
      expect(dupQuotaRes.status).toBe(409);

      // 5. COD checkout with spoofed client price uses server flash-sale price ($100) and stays Pending
      const codBody = {
        customerName: 'Cod Buyer',
        customerEmail: 'cod@example.com',
        shippingAddress: '42 Pine Rd',
        paymentMethod: 'Cash on Delivery',
        idempotencyKey: 'fs-cod-1',
        items: [{ productId: 'cl_1', quantity: 1, price: 0.01 }],
      };
      const codRes = await fetch(`${baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(codBody),
      });
      const codData = (await codRes.json()) as any;
      expect(codRes.ok).toBe(true);
      expect(codData.order.status).toBe('Pending');
      expect(codData.order.subtotal).toBe(100);

      // 6. Parallel idempotent retries with the same idempotencyKey never spend extra quota or stock
      const idempRetries = await Promise.all(
        Array.from({ length: 4 }, () =>
          fetch(`${baseUrl}/api/checkout`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(codBody),
          }).then((r) => r.json()),
        ),
      );
      for (const r of idempRetries as any[]) {
        expect(r.ok).toBe(true);
        expect(r.order.id).toBe(codData.order.id);
      }
      const afterIdempSale = (await (await fetch(`${baseUrl}/api/admin/flash-sales/${activeSaleId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })).json()) as any;
      expect(afterIdempSale.sale.quotaUsed).toBe(1);

      // 7. Concurrent flash-sale orders (2 quota left out of 3): 5 parallel buyers -> exactly 2 succeed, 3 get 409
      const concurrent = await Promise.all(
        Array.from({ length: 5 }, (_, idx) =>
          fetch(`${baseUrl}/api/checkout`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              customerName: `Buyer ${idx}`,
              customerEmail: `buyer${idx}@example.com`,
              shippingAddress: '99 Race St',
              paymentMethod: 'Cash on Delivery',
              idempotencyKey: `fs-race-${idx}`,
              items: [{ productId: 'cl_1', quantity: 1, flashSaleId: activeSaleId, price: 0.01 }],
            }),
          }).then(async (r) => ({ status: r.status, body: (await r.json()) as any })),
        ),
      );
      const successes = concurrent.filter((c) => c.status === 200 && c.body.ok);
      const conflicts = concurrent.filter((c) => c.status === 409);
      expect(successes).toHaveLength(2);
      expect(conflicts).toHaveLength(3);
      for (const s of successes) {
        expect(s.body.order.subtotal).toBe(100);
      }

      const finalSale = (await (await fetch(`${baseUrl}/api/admin/flash-sales/${activeSaleId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })).json()) as any;
      expect(finalSale.sale.quotaUsed).toBe(3);

      const finalProd = (await (await fetch(`${baseUrl}/api/products/cl_1`)).json()) as any;
      expect(finalProd.product.stock).toBe(9); // 12 - 1 (COD) - 2 (concurrent)

      // 8. Expired / upcoming items and legacy quantity-only catalog products check out cleanly at regular price
      const legacyProdRes = await fetch(`${baseUrl}/api/admin/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ id: 'legacy_q1', name: 'Legacy Item', price: 40, quantity: 4 }),
      });
      expect(legacyProdRes.ok).toBe(true);
      // Remove stock field if present or rely on regular catalog check; test expired cl_3 ($125) + upcoming cl_2 ($68) + legacy_q1 ($40 * 2)
      const regularChk = await fetch(`${baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Regular Buyer',
          customerEmail: 'reg@example.com',
          shippingAddress: '77 Elm Ave',
          paymentMethod: 'Cash on Delivery',
          items: [
            { productId: 'cl_2', quantity: 1, price: 1 },
            { productId: 'cl_3', quantity: 1, price: 1 },
            { productId: 'legacy_q1', quantity: 2, price: 0.01 },
          ],
        }),
      });
      const regularData = (await regularChk.json()) as any;
      expect(regularChk.ok).toBe(true);
      expect(regularData.order.subtotal).toBe(273); // 68 + 125 + 80

      // 9. Admin delete flash sale works
      const delRes = await fetch(`${baseUrl}/api/admin/flash-sales/${worseRes.data.sale.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(delRes.status).toBe(200);
    } finally {
      if (serverProc) {
        serverProc.kill();
      }
      await new Promise((r) => setTimeout(r, 150));
      fs.rmSync(tempAppDir, { recursive: true, force: true });
    }
  }, 45000);
});
