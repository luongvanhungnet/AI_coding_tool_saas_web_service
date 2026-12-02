import { execSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createProjectFromCompleteTemplate } from '@templateforge/templates';
import { generateFullStackBundle } from '../src/index.js';

const VNPAY_SECRET = 'sandbox-vnpay-secret-key-2026-abcdef';
const VNPAY_TMN = 'DEMO210';
const VNPAY_GATEWAY = 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';

function createVndStoreProject(name = 'Saigon Thread') {
  const project = createProjectFromCompleteTemplate('project.clothing_store', name);
  project.theme.currency = 'VND';
  project.theme.locale = 'vi-VN';
  const productsCol = project.collections.find((c) => c.id === 'products');
  if (productsCol) {
    productsCol.seedData = productsCol.seedData.map((row) => {
      if (row.id === 'cl_1') return { ...row, price: 250000, stock: 5 };
      if (row.id === 'cl_2') return { ...row, price: 150000, stock: 2 };
      return { ...row, price: 300000, stock: 4 };
    });
  }
  const couponsCol = project.collections.find((c) => c.id === 'coupons');
  if (couponsCol) {
    couponsCol.seedData = [
      { id: 'cpn_1', code: 'SAVE10', type: 'percent', value: 10, minOrder: 100000, active: true },
    ];
  }
  return project;
}

function signVnpayFixture(params: Record<string, string>, secret: string): string {
  const keys = Object.keys(params)
    .filter(
      (k) =>
        k.startsWith('vnp_') &&
        k !== 'vnp_SecureHash' &&
        k !== 'vnp_SecureHashType' &&
        params[k] !== undefined &&
        params[k] !== null &&
        params[k] !== '',
    )
    .sort();
  const signData = keys
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k]).replace(/%20/g, '+')}`)
    .join('&');
  return crypto.createHmac('sha512', secret).update(Buffer.from(signData, 'utf8')).digest('hex');
}

function buildSignedQuery(params: Record<string, string>, secret: string): string {
  const keys = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== '')
    .sort();
  const secureHash = signVnpayFixture(params, secret);
  const body = keys
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k]).replace(/%20/g, '+')}`)
    .join('&');
  return `${body}&vnp_SecureHash=${secureHash}`;
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const p = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(p));
    });
    srv.on('error', reject);
  });
}

async function startGeneratedServer(
  files: Record<string, string>,
  envOverrides: Record<string, string | undefined>,
  localEnvContent?: string,
) {
  const tempAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-vnpay-'));
  for (const [rel, content] of Object.entries(files)) {
    const dest = path.join(tempAppDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, 'utf8');
  }
  if (localEnvContent !== undefined) {
    fs.writeFileSync(path.join(tempAppDir, '.env'), localEnvContent, 'utf8');
  }
  const rootNodeModules = path.resolve(process.cwd(), 'node_modules');
  fs.symlinkSync(rootNodeModules, path.join(tempAppDir, 'node_modules'), 'junction');

  const port = await getFreePort();
  const childEnv: Record<string, string | undefined> = { ...process.env };
  delete childEnv.VNPAY_TMN_CODE;
  delete childEnv.VNPAY_HASH_SECRET;
  delete childEnv.VNP_HASH_SECRET;
  delete childEnv.VNPAY_PAYMENT_URL;
  delete childEnv.VNPAY_RETURN_URL;
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) delete childEnv[k];
    else childEnv[k] = v;
  }
  childEnv.PORT = String(port);
  childEnv.HOST = '127.0.0.1';

  const serverProc = spawn(process.execPath, ['server/index.mjs'], {
    cwd: tempAppDir,
    env: childEnv as NodeJS.ProcessEnv,
    stdio: 'pipe',
  });

  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  serverProc.stdout?.on('data', (chunk) => stdoutChunks.push(chunk.toString('utf8')));
  serverProc.stderr?.on('data', (chunk) => stderrChunks.push(chunk.toString('utf8')));

  const baseUrl = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const r = await fetch(`${baseUrl}/api/health`);
      if (r.ok) {
        ready = true;
        break;
      }
    } catch {
      // retry until server listens
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!ready) {
    serverProc.kill();
    fs.rmSync(tempAppDir, { recursive: true, force: true });
    throw new Error('Generated server failed to become healthy on ' + baseUrl);
  }

  return {
    baseUrl,
    port,
    tempAppDir,
    getLogs: () => `${stdoutChunks.join('')}\n${stderrChunks.join('')}`,
    stop: async () => {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 1000);
        serverProc.once('close', () => {
          clearTimeout(timer);
          resolve();
        });
        serverProc.kill();
      });
      await new Promise((r) => setTimeout(r, 100));
      fs.rmSync(tempAppDir, { recursive: true, force: true });
    },
  };
}

describe('VNPay 2.1.0 sandbox-ready checkout', () => {
  it('enforces strict enablement, loads local .env without secret leakage, rejects unsupported methods, and preserves COD', async () => {
    const vndFiles = generateFullStackBundle(createVndStoreProject());
    expect(vndFiles['server/vnpay.mjs']).toBeTruthy();
    expect(vndFiles['.env']).toBeUndefined();
    expect(vndFiles['.env.example']).toContain('VNPAY_TMN_CODE=');
    expect(vndFiles['.env.example']).toContain('VNPAY_HASH_SECRET=');
    expect(vndFiles['.env.example']).toContain('VNPAY_PAYMENT_URL=');
    expect(vndFiles['.env.example']).toContain('VNPAY_RETURN_URL=');

    // 1. Non-VND (USD) store WITH valid VNPay env vars must keep VNPay strictly disabled
    const usdProject = createProjectFromCompleteTemplate('project.clothing_store', 'USD Store');
    const usdFiles = generateFullStackBundle(usdProject);
    const usdSrv = await startGeneratedServer(usdFiles, {
      VNPAY_TMN_CODE: VNPAY_TMN,
      VNPAY_HASH_SECRET: VNPAY_SECRET,
      VNPAY_PAYMENT_URL: VNPAY_GATEWAY,
      VNPAY_RETURN_URL: 'http://127.0.0.1:4000/api/payments/vnpay/return',
    });
    try {
      const cfg = (await (await fetch(`${usdSrv.baseUrl}/api/payments/config`)).json()) as any;
      expect(cfg.vnpayEnabled).toBe(false);
      expect(cfg.currency).toBe('USD');
      expect(JSON.stringify(cfg)).not.toContain(VNPAY_SECRET);
      expect(JSON.stringify(cfg)).not.toContain(VNPAY_TMN);

      const boot = (await (await fetch(`${usdSrv.baseUrl}/api/bootstrap`)).json()) as any;
      expect(boot.paymentConfig?.vnpayEnabled).toBe(false);
      expect(JSON.stringify(boot)).not.toContain(VNPAY_SECRET);

      const rejectUsdVnpay = await fetch(`${usdSrv.baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Lan Nguyen',
          customerEmail: 'lan@example.com',
          shippingAddress: '12 Nguyen Hue, HCMC',
          paymentMethod: 'VNPay',
          items: [{ productId: 'cl_1', quantity: 1 }],
        }),
      });
      expect(rejectUsdVnpay.status).toBe(400);
    } finally {
      await usdSrv.stop();
    }

    // 2. VND store WITHOUT env vars: VNPay disabled, arbitrary method rejected, COD works
    const vndNoEnvSrv = await startGeneratedServer(vndFiles, {});
    try {
      const cfg = (await (await fetch(`${vndNoEnvSrv.baseUrl}/api/payments/config`)).json()) as any;
      expect(cfg.vnpayEnabled).toBe(false);
      expect(cfg.currency).toBe('VND');

      const rejectVnpay = await fetch(`${vndNoEnvSrv.baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Minh Tran',
          customerEmail: 'minh@example.com',
          shippingAddress: '88 Le Loi, HCMC',
          paymentMethod: 'VNPay',
          items: [{ productId: 'cl_1', quantity: 1 }],
        }),
      });
      expect(rejectVnpay.status).toBe(400);

      const rejectArbitrary = await fetch(`${vndNoEnvSrv.baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Minh Tran',
          customerEmail: 'minh@example.com',
          shippingAddress: '88 Le Loi, HCMC',
          paymentMethod: 'CryptoCoin',
          items: [{ productId: 'cl_1', quantity: 1 }],
        }),
      });
      expect(rejectArbitrary.status).toBe(400);

      const codRes = await fetch(`${vndNoEnvSrv.baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Minh Tran',
          customerEmail: 'minh@example.com',
          shippingAddress: '88 Le Loi, HCMC',
          paymentMethod: 'Cash on Delivery',
          items: [{ productId: 'cl_1', quantity: 1 }],
        }),
      });
      expect(codRes.status).toBe(200);
      const codData = (await codRes.json()) as any;
      expect(codData.ok).toBe(true);
      expect(codData.order.status).toBe('Pending');
      expect(codData.paymentUrl).toBeUndefined();

      const afterProd = (await (await fetch(`${vndNoEnvSrv.baseUrl}/api/products/cl_1`)).json()) as any;
      expect(afterProd.product.stock).toBe(4);
    } finally {
      await vndNoEnvSrv.stop();
    }

    // 3. VND store WITH local .env file on disk loads config cleanly without exposing secrets
    const localEnv = [
      `VNPAY_TMN_CODE=${VNPAY_TMN}`,
      `VNPAY_HASH_SECRET=${VNPAY_SECRET}`,
      `VNPAY_PAYMENT_URL=${VNPAY_GATEWAY}`,
      'VNPAY_RETURN_URL=http://127.0.0.1:4000/api/payments/vnpay/return',
    ].join('\n');
    const vndDotEnvSrv = await startGeneratedServer(vndFiles, {}, localEnv);
    try {
      const cfg = (await (await fetch(`${vndDotEnvSrv.baseUrl}/api/payments/config`)).json()) as any;
      expect(cfg.vnpayEnabled).toBe(true);
      expect(cfg.methods.some((m: any) => m.id === 'vnpay')).toBe(true);
      expect(JSON.stringify(cfg)).not.toContain(VNPAY_SECRET);
      expect(JSON.stringify(cfg)).not.toContain(VNPAY_TMN);
    } finally {
      await vndDotEnvSrv.stop();
    }
  }, 45000);

  it('handles VNPay 2.1.0 signing, Return-before-IPN ordering, invalid IPNs, ambiguous pending, Paid IPN, and duplicate IPNs', async () => {
    const vndFiles = generateFullStackBundle(createVndStoreProject());
    const portHint = await getFreePort();
    const srv = await startGeneratedServer(vndFiles, {
      VNPAY_TMN_CODE: VNPAY_TMN,
      VNPAY_HASH_SECRET: VNPAY_SECRET,
      VNPAY_PAYMENT_URL: VNPAY_GATEWAY,
      VNPAY_RETURN_URL: `http://127.0.0.1:${portHint}/api/payments/vnpay/return`,
    });

    try {
      // 1. Checkout with spoofed price=1 -> server computes 2*250000 = 500000 + 0 shipping + 8% tax (40000) = 540000 VND
      const checkoutBody = {
        customerName: 'Thu Pham',
        customerEmail: 'thu.pham@example.com',
        shippingAddress: '200 Hai Ba Trung, District 1',
        paymentMethod: 'VNPay',
        idempotencyKey: 'vnp-idem-001',
        items: [{ productId: 'cl_1', quantity: 2, price: 1 }],
      };
      const chk1Res = await fetch(`${srv.baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(checkoutBody),
      });
      expect(chk1Res.status).toBe(200);
      const chk1 = (await chk1Res.json()) as any;
      expect(chk1.ok).toBe(true);
      expect(chk1.order.status).toBe('Pending');
      expect(chk1.order.total).toBe(540000);
      expect(chk1.payment.status).toBe('Pending');
      expect(chk1.payment.amountVnd).toBe(540000);
      expect(chk1.payment.amountVnp).toBe(54000000);
      expect(typeof chk1.paymentUrl).toBe('string');

      // Validate generated VNPay 2.1.0 hosted payment URL and independent HMAC-SHA512 signature
      const parsedUrl = new URL(chk1.paymentUrl);
      expect(`${parsedUrl.origin}${parsedUrl.pathname}`).toBe(VNPAY_GATEWAY);
      expect(parsedUrl.searchParams.get('vnp_Version')).toBe('2.1.0');
      expect(parsedUrl.searchParams.get('vnp_Command')).toBe('pay');
      expect(parsedUrl.searchParams.get('vnp_TmnCode')).toBe(VNPAY_TMN);
      expect(parsedUrl.searchParams.get('vnp_CurrCode')).toBe('VND');
      expect(parsedUrl.searchParams.get('vnp_Amount')).toBe('54000000');
      expect(parsedUrl.searchParams.get('vnp_TxnRef')).toBe(chk1.payment.txnRef);
      expect(parsedUrl.searchParams.get('vnp_OrderInfo')).toContain(chk1.order.orderNumber);
      const createDate = parsedUrl.searchParams.get('vnp_CreateDate') || '';
      const expireDate = parsedUrl.searchParams.get('vnp_ExpireDate') || '';
      expect(createDate).toMatch(/^\d{14}$/);
      expect(expireDate).toMatch(/^\d{14}$/);
      expect(Number(expireDate)).toBeGreaterThan(Number(createDate));

      const rawUrlParams: Record<string, string> = {};
      for (const [k, v] of parsedUrl.searchParams.entries()) {
        rawUrlParams[k] = v;
      }
      expect(parsedUrl.searchParams.get('vnp_SecureHash')).toBe(
        signVnpayFixture(rawUrlParams, VNPAY_SECRET),
      );

      // Idempotent duplicate checkout returns same order and paymentUrl without deducting stock again
      const chkDup = (await (
        await fetch(`${srv.baseUrl}/api/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(checkoutBody),
        })
      ).json()) as any;
      expect(chkDup.duplicate).toBe(true);
      expect(chkDup.order.id).toBe(chk1.order.id);
      expect(chkDup.paymentUrl).toBeTruthy();

      const afterCheckoutProd = (await (await fetch(`${srv.baseUrl}/api/products/cl_1`)).json()) as any;
      expect(afterCheckoutProd.product.stock).toBe(3);

      // 2. Unauthenticated caller cannot mark order paid
      const unauthPatch = await fetch(`${srv.baseUrl}/api/orders/${chk1.order.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Paid' }),
      });
      expect(unauthPatch.status).toBe(401);

      const txnRef = String(chk1.payment.txnRef);

      // 3. Return BEFORE IPN: display-only, verified, zero mutation, zero PII
      const returnBeforeQuery = buildSignedQuery(
        {
          vnp_TmnCode: VNPAY_TMN,
          vnp_Amount: '54000000',
          vnp_BankCode: 'NCB',
          vnp_OrderInfo: `Payment for order ${chk1.order.orderNumber}`,
          vnp_PayDate: '20261129013000',
          vnp_ResponseCode: '00',
          vnp_TransactionNo: '14239988',
          vnp_TransactionStatus: '00',
          vnp_TxnRef: txnRef,
        },
        VNPAY_SECRET,
      );
      const retBeforeRes = await fetch(`${srv.baseUrl}/api/payments/vnpay/return?${returnBeforeQuery}`, {
        headers: { Accept: 'application/json' },
      });
      expect(retBeforeRes.status).toBe(200);
      const retBefore = (await retBeforeRes.json()) as any;
      expect(retBefore.verified).toBe(true);
      expect(retBefore.mutated).toBe(false);
      expect(retBefore.status).toBe('Pending');
      expect(JSON.stringify(retBefore)).not.toContain('thu.pham@example.com');
      expect(JSON.stringify(retBefore)).not.toContain('Thu Pham');
      expect(JSON.stringify(retBefore)).not.toContain('200 Hai Ba Trung');

      const statusBeforeIpn = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/status/${encodeURIComponent(txnRef)}`)
      ).json()) as any;
      expect(statusBeforeIpn.payment.status).toBe('Pending');
      expect(JSON.stringify(statusBeforeIpn)).not.toContain('thu.pham@example.com');

      // 4. IPN rejects tampered checksum (97)
      const badSigQuery = returnBeforeQuery.replace(/vnp_SecureHash=([0-9a-f]+)/i, (_, h) => {
        const flipped = (h[0] === 'a' ? 'b' : 'a') + h.slice(1);
        return `vnp_SecureHash=${flipped}`;
      });
      const badSigRes = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/ipn?${badSigQuery}`)
      ).json()) as any;
      expect(badSigRes.RspCode).toBe('97');

      // 5. IPN rejects wrong merchant (99)
      const wrongMerchantQuery = buildSignedQuery(
        {
          vnp_TmnCode: 'OTHER_TMN',
          vnp_Amount: '54000000',
          vnp_ResponseCode: '00',
          vnp_TransactionNo: '14239988',
          vnp_TransactionStatus: '00',
          vnp_TxnRef: txnRef,
        },
        VNPAY_SECRET,
      );
      const wrongMerchantRes = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/ipn?${wrongMerchantQuery}`)
      ).json()) as any;
      expect(wrongMerchantRes.RspCode).toBe('99');

      // 6. IPN rejects unknown txnRef (01)
      const unknownOrderQuery = buildSignedQuery(
        {
          vnp_TmnCode: VNPAY_TMN,
          vnp_Amount: '54000000',
          vnp_ResponseCode: '00',
          vnp_TransactionNo: '14239988',
          vnp_TransactionStatus: '00',
          vnp_TxnRef: 'ORD-DOES-NOT-EXIST',
        },
        VNPAY_SECRET,
      );
      const unknownOrderRes = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/ipn?${unknownOrderQuery}`)
      ).json()) as any;
      expect(unknownOrderRes.RspCode).toBe('01');

      // 7. IPN rejects invalid amount (04)
      for (const badAmount of ['54000001', '54000000.0']) {
        const badAmtQuery = buildSignedQuery(
          {
            vnp_TmnCode: VNPAY_TMN,
            vnp_Amount: badAmount,
            vnp_ResponseCode: '00',
            vnp_TransactionNo: '14239988',
            vnp_TransactionStatus: '00',
            vnp_TxnRef: txnRef,
          },
          VNPAY_SECRET,
        );
        const badAmtRes = (await (
          await fetch(`${srv.baseUrl}/api/payments/vnpay/ipn?${badAmtQuery}`)
        ).json()) as any;
        expect(badAmtRes.RspCode).toBe('04');
      }

      // 8. Ambiguous pending IPN (07/07) keeps Pending + NeedsReconciliation and does not restore stock
      const ambiguousQuery = buildSignedQuery(
        {
          vnp_TmnCode: VNPAY_TMN,
          vnp_Amount: '54000000',
          vnp_ResponseCode: '07',
          vnp_TransactionNo: '14239980',
          vnp_TransactionStatus: '07',
          vnp_TxnRef: txnRef,
        },
        VNPAY_SECRET,
      );
      const ambRes = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/ipn?${ambiguousQuery}`)
      ).json()) as any;
      expect(ambRes.RspCode).toBe('00');

      const afterAmbStatus = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/status/${encodeURIComponent(txnRef)}`)
      ).json()) as any;
      expect(afterAmbStatus.payment.status).toBe('Pending');
      expect(afterAmbStatus.payment.reconciliationState).toBe('NeedsReconciliation');

      // 9. Valid Paid IPN transitions to Paid, stores provider transaction ref, exposes no PII
      const paidQuery = buildSignedQuery(
        {
          vnp_TmnCode: VNPAY_TMN,
          vnp_Amount: '54000000',
          vnp_BankCode: 'NCB',
          vnp_BankTranNo: 'VNP14239988',
          vnp_CardType: 'ATM',
          vnp_PayDate: '20261129013100',
          vnp_ResponseCode: '00',
          vnp_TransactionNo: '14239988',
          vnp_TransactionStatus: '00',
          vnp_TxnRef: txnRef,
        },
        VNPAY_SECRET,
      );
      const paidIpnRes = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/ipn?${paidQuery}`)
      ).json()) as any;
      expect(paidIpnRes.RspCode).toBe('00');
      expect(JSON.stringify(paidIpnRes)).not.toContain('thu.pham@example.com');

      const afterPaidStatus = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/status/${encodeURIComponent(txnRef)}`)
      ).json()) as any;
      expect(afterPaidStatus.payment.status).toBe('Paid');
      expect(afterPaidStatus.payment.providerTxnNo).toBe('14239988');
      expect(afterPaidStatus.payment.reconciliationState).toBe('Reconciled');

      const retAfterRes = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/return?${returnBeforeQuery}`, {
          headers: { Accept: 'application/json' },
        })
      ).json()) as any;
      expect(retAfterRes.verified).toBe(true);
      expect(retAfterRes.mutated).toBe(false);
      expect(retAfterRes.status).toBe('Paid');

      // 10. Duplicate Paid IPN & monotonic post-terminal Failed IPN both return 02 without mutating Paid order
      const dupPaidRes = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/ipn?${paidQuery}`)
      ).json()) as any;
      expect(dupPaidRes.RspCode).toBe('02');

      const lateFailQuery = buildSignedQuery(
        {
          vnp_TmnCode: VNPAY_TMN,
          vnp_Amount: '54000000',
          vnp_ResponseCode: '24',
          vnp_TransactionNo: '14239999',
          vnp_TransactionStatus: '02',
          vnp_TxnRef: txnRef,
        },
        VNPAY_SECRET,
      );
      const lateFailRes = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/ipn?${lateFailQuery}`)
      ).json()) as any;
      expect(lateFailRes.RspCode).toBe('02');

      const finalStatus = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/status/${encodeURIComponent(txnRef)}`)
      ).json()) as any;
      expect(finalStatus.payment.status).toBe('Paid');

      const finalProd = (await (await fetch(`${srv.baseUrl}/api/products/cl_1`)).json()) as any;
      expect(finalProd.product.stock).toBe(3);
    } finally {
      await srv.stop();
    }
  }, 45000);

  it('restores stock exactly once on terminal failure IPN and prevents concurrent/duplicate-line oversell', async () => {
    const vndFiles = generateFullStackBundle(createVndStoreProject());
    const srv = await startGeneratedServer(vndFiles, {
      VNPAY_TMN_CODE: VNPAY_TMN,
      VNPAY_HASH_SECRET: VNPAY_SECRET,
      VNPAY_PAYMENT_URL: VNPAY_GATEWAY,
      VNPAY_RETURN_URL: 'http://127.0.0.1:4000/api/payments/vnpay/return',
    });

    try {
      // 1. Reserve all 2 units of cl_2 (price 150000 * 2 = 300000 + 8% tax 24000 = 324000 VND)
      const chk = (await (
        await fetch(`${srv.baseUrl}/api/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerName: 'Huy Le',
            customerEmail: 'huy@example.com',
            shippingAddress: '55 Dong Khoi, HCMC',
            paymentMethod: 'VNPay',
            items: [{ productId: 'cl_2', quantity: 2 }],
          }),
        })
      ).json()) as any;
      expect(chk.ok).toBe(true);
      expect(chk.payment.amountVnp).toBe(32400000);

      const soldOutProd = (await (await fetch(`${srv.baseUrl}/api/products/cl_2`)).json()) as any;
      expect(soldOutProd.product.stock).toBe(0);

      // 2. Terminal failure IPN restores stock from 0 -> 2
      const failQuery = buildSignedQuery(
        {
          vnp_TmnCode: VNPAY_TMN,
          vnp_Amount: '32400000',
          vnp_ResponseCode: '24',
          vnp_TransactionNo: '14240001',
          vnp_TransactionStatus: '02',
          vnp_TxnRef: chk.payment.txnRef,
        },
        VNPAY_SECRET,
      );
      const failRes1 = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/ipn?${failQuery}`)
      ).json()) as any;
      expect(failRes1.RspCode).toBe('00');

      const restoredProd = (await (await fetch(`${srv.baseUrl}/api/products/cl_2`)).json()) as any;
      expect(restoredProd.product.stock).toBe(2);

      // 3. Duplicate terminal failure IPN returns 02 and does NOT double-restore stock
      const failRes2 = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/ipn?${failQuery}`)
      ).json()) as any;
      expect(failRes2.RspCode).toBe('02');

      const afterDupProd = (await (await fetch(`${srv.baseUrl}/api/products/cl_2`)).json()) as any;
      expect(afterDupProd.product.stock).toBe(2);

      // 4. Late Paid IPN after terminal Cancelled stays Cancelled (02) and does not touch stock
      const latePaidQuery = buildSignedQuery(
        {
          vnp_TmnCode: VNPAY_TMN,
          vnp_Amount: '32400000',
          vnp_ResponseCode: '00',
          vnp_TransactionNo: '14240002',
          vnp_TransactionStatus: '00',
          vnp_TxnRef: chk.payment.txnRef,
        },
        VNPAY_SECRET,
      );
      const latePaidRes = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/ipn?${latePaidQuery}`)
      ).json()) as any;
      expect(latePaidRes.RspCode).toBe('02');

      // 5. Duplicate line items exceeding stock (2 + 1 > 2) must be rejected with 409
      const dupLineRes = await fetch(`${srv.baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Huy Le',
          customerEmail: 'huy@example.com',
          shippingAddress: '55 Dong Khoi, HCMC',
          paymentMethod: 'VNPay',
          items: [
            { productId: 'cl_2', quantity: 2 },
            { productId: 'cl_2', quantity: 1 },
          ],
        }),
      });
      expect(dupLineRes.status).toBe(409);

      // 6. Concurrent checkouts for last 2 units of cl_2: 3 requests x qty 1 -> 2 succeed, 1 fails with 409
      const concurrent = await Promise.all(
        [1, 2, 3].map((idx) =>
          fetch(`${srv.baseUrl}/api/checkout`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              customerName: `Buyer ${idx}`,
              customerEmail: `buyer${idx}@example.com`,
              shippingAddress: `${idx} Le Thanh Ton`,
              paymentMethod: 'VNPay',
              items: [{ productId: 'cl_2', quantity: 1 }],
            }),
          }),
        ),
      );
      const statuses = concurrent.map((r) => r.status).sort();
      expect(statuses).toEqual([200, 200, 409]);

      const finalProd = (await (await fetch(`${srv.baseUrl}/api/products/cl_2`)).json()) as any;
      expect(finalProd.product.stock).toBe(0);
    } finally {
      await srv.stop();
    }
  }, 45000);

  it('typechecks and builds the generated VND full-stack storefront with VNPay UI wiring', () => {
    const files = generateFullStackBundle(createVndStoreProject());
    const tempAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-vnpay-build-'));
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
  }, 45000);

  it('prevents stock and flash-sale quota double-restoration under simultaneous Promise.all admin cancel + VNPay fail IPN, and rejects conflicting return & terminal-state moves', async () => {
    const vndFiles = generateFullStackBundle(createVndStoreProject());
    const srv = await startGeneratedServer(vndFiles, {
      VNPAY_TMN_CODE: VNPAY_TMN,
      VNPAY_HASH_SECRET: VNPAY_SECRET,
      VNPAY_PAYMENT_URL: VNPAY_GATEWAY,
      VNPAY_RETURN_URL: 'http://127.0.0.1:4000/api/payments/vnpay/return',
    });

    try {
      const loginData = (await (await fetch(`${srv.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@store.com', password: 'Admin1234!' }),
      })).json()) as any;
      expect(loginData.ok).toBe(true);
      const adminToken = loginData.token as string;

      // Create an active flash sale on cl_1 (initial stock 5, quota 4)
      const now = Date.now();
      const saleCreate = (await (await fetch(`${srv.baseUrl}/api/admin/flash-sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          title: 'VNPay Race Sale',
          productId: 'cl_1',
          discountType: 'fixed',
          discountValue: 50000,
          startsAt: new Date(now - 60_000).toISOString(),
          endsAt: new Date(now + 3_600_000).toISOString(),
          quotaTotal: 4,
        }),
      })).json()) as any;
      expect(saleCreate.ok).toBe(true);
      const saleId = saleCreate.sale.id as string;

      // Run 3 independent race rounds to exercise both interleavings reliably
      for (let round = 0; round < 3; round += 1) {
        const chk = (await (await fetch(`${srv.baseUrl}/api/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerName: `Race Buyer ${round}`,
            customerEmail: `race${round}@example.com`,
            shippingAddress: '100 Nguyen Trai, HCMC',
            paymentMethod: 'VNPay',
            items: [{ productId: 'cl_1', quantity: 2, flashSaleId: saleId }],
          }),
        })).json()) as any;
        expect(chk.ok).toBe(true);
        expect(chk.order.status).toBe('Pending');

        // Confirm stock deducted 5 -> 3 and quota used 0 -> 2
        expect(((await (await fetch(`${srv.baseUrl}/api/products/cl_1`)).json()) as any).product.stock).toBe(3);
        expect(((await (await fetch(`${srv.baseUrl}/api/admin/flash-sales/${saleId}`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        })).json()) as any).sale.quotaUsed).toBe(2);

        const failQuery = buildSignedQuery(
          {
            vnp_TmnCode: VNPAY_TMN,
            vnp_Amount: String(chk.payment.amountVnp),
            vnp_ResponseCode: '24',
            vnp_TransactionNo: `1499000${round}`,
            vnp_TransactionStatus: '02',
            vnp_TxnRef: chk.payment.txnRef,
          },
          VNPAY_SECRET,
        );

        // Race simultaneous admin cancel + duplicate VNPay fail IPNs via Promise.all
        const [adminCancelRes, ipnFail1Res, ipnFail2Res] = await Promise.all([
          fetch(`${srv.baseUrl}/api/admin/orders/${chk.order.id}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
            body: JSON.stringify({ status: 'Cancelled' }),
          }).then(async (r) => ({ status: r.status, body: (await r.json()) as any })),
          fetch(`${srv.baseUrl}/api/payments/vnpay/ipn?${failQuery}`).then(async (r) => ({
            status: r.status,
            body: (await r.json()) as any,
          })),
          fetch(`${srv.baseUrl}/api/payments/vnpay/ipn?${failQuery}`).then(async (r) => ({
            status: r.status,
            body: (await r.json()) as any,
          })),
        ]);

        // Exactly ONE winner across admin cancel and the two fail IPNs
        const adminWon = adminCancelRes.status === 200;
        const ipnWins = [ipnFail1Res, ipnFail2Res].filter((r) => r.body.RspCode === '00').length;
        expect((adminWon ? 1 : 0) + ipnWins).toBe(1);
        if (!adminWon) {
          expect(adminCancelRes.status).toBe(409);
          expect(adminCancelRes.body.code).toBe('INVALID_ORDER_TRANSITION');
        }

        // Invariant: product stock is restored to EXACTLY original 5 (never 7 or 9) and flash-sale quota to 0
        const afterProd = (await (await fetch(`${srv.baseUrl}/api/products/cl_1`)).json()) as any;
        expect(afterProd.product.stock).toBe(5);
        const afterSale = (await (await fetch(`${srv.baseUrl}/api/admin/flash-sales/${saleId}`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        })).json()) as any;
        expect(afterSale.sale.quotaUsed).toBe(0);

        // Conflicting signed return URL claiming Paid (00/00) for an already Cancelled order returns 409 INVALID_ORDER_TRANSITION without mutating
        const conflictingReturnQuery = buildSignedQuery(
          {
            vnp_TmnCode: VNPAY_TMN,
            vnp_Amount: String(chk.payment.amountVnp),
            vnp_ResponseCode: '00',
            vnp_TransactionNo: `1499999${round}`,
            vnp_TransactionStatus: '00',
            vnp_TxnRef: chk.payment.txnRef,
          },
          VNPAY_SECRET,
        );
        const conflictReturnRes = await fetch(
          `${srv.baseUrl}/api/payments/vnpay/return?${conflictingReturnQuery}`,
          { headers: { Accept: 'application/json' } },
        );
        expect(conflictReturnRes.status).toBe(409);
        const conflictReturnBody = (await conflictReturnRes.json()) as any;
        expect(conflictReturnBody.code).toBe('INVALID_ORDER_TRANSITION');
        expect(conflictReturnBody.mutated).toBe(false);
      }

      // Verify Paid -> Shipped -> Delivered -> Cancelled is rejected with 409 INVALID_ORDER_TRANSITION and preserves stock
      const paidChk = (await (await fetch(`${srv.baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Delivered Buyer',
          customerEmail: 'delivered@example.com',
          shippingAddress: '10 Dong Khoi, HCMC',
          paymentMethod: 'VNPay',
          items: [{ productId: 'cl_1', quantity: 1 }],
        }),
      })).json()) as any;
      expect(paidChk.ok).toBe(true);

      const paidIpnQuery = buildSignedQuery(
        {
          vnp_TmnCode: VNPAY_TMN,
          vnp_Amount: String(paidChk.payment.amountVnp),
          vnp_ResponseCode: '00',
          vnp_TransactionNo: '14998888',
          vnp_TransactionStatus: '00',
          vnp_TxnRef: paidChk.payment.txnRef,
        },
        VNPAY_SECRET,
      );
      expect(((await (await fetch(`${srv.baseUrl}/api/payments/vnpay/ipn?${paidIpnQuery}`)).json()) as any).RspCode).toBe('00');

      const shipRes = await fetch(`${srv.baseUrl}/api/admin/orders/${paidChk.order.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'Shipped' }),
      });
      expect(shipRes.status).toBe(200);

      const deliverRes = await fetch(`${srv.baseUrl}/api/admin/orders/${paidChk.order.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'Delivered' }),
      });
      expect(deliverRes.status).toBe(200);

      const cancelDelivered = await fetch(`${srv.baseUrl}/api/admin/orders/${paidChk.order.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'Cancelled' }),
      });
      expect(cancelDelivered.status).toBe(409);
      expect(((await cancelDelivered.json()) as any).code).toBe('INVALID_ORDER_TRANSITION');
      expect(((await (await fetch(`${srv.baseUrl}/api/products/cl_1`)).json()) as any).product.stock).toBe(4);

      // Verify expiry sweep expires pending VNPay order, restores stock & quota once, and blocks late Paid IPN
      // Note: paidChk (Delivered) consumed 1 unit of flash-sale quota on cl_1, so quotaUsed starts at 1
      const expChk = (await (await fetch(`${srv.baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Expired Buyer',
          customerEmail: 'expired@example.com',
          shippingAddress: '20 Pasteur, HCMC',
          paymentMethod: 'VNPay',
          items: [{ productId: 'cl_1', quantity: 2, flashSaleId: saleId }],
        }),
      })).json()) as any;
      expect(expChk.ok).toBe(true);
      expect(((await (await fetch(`${srv.baseUrl}/api/products/cl_1`)).json()) as any).product.stock).toBe(2);
      expect(((await (await fetch(`${srv.baseUrl}/api/admin/flash-sales/${saleId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })).json()) as any).sale.quotaUsed).toBe(3);

      const futureIso = new Date(Date.now() + 20 * 60 * 1000).toISOString();
      const [sweep1, sweep2] = await Promise.all([
        fetch(`${srv.baseUrl}/api/admin/orders/expire`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ now: futureIso }),
        }).then((r) => r.json() as Promise<any>),
        fetch(`${srv.baseUrl}/api/admin/orders/expire`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ now: futureIso }),
        }).then((r) => r.json() as Promise<any>),
      ]);
      expect(sweep1.expiredCount + sweep2.expiredCount).toBe(1);
      expect(((await (await fetch(`${srv.baseUrl}/api/products/cl_1`)).json()) as any).product.stock).toBe(4);
      expect(((await (await fetch(`${srv.baseUrl}/api/admin/flash-sales/${saleId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })).json()) as any).sale.quotaUsed).toBe(1);

      // Late Paid IPN after expiry sweep must NOT revive Expired order
      const latePaidAfterExpire = buildSignedQuery(
        {
          vnp_TmnCode: VNPAY_TMN,
          vnp_Amount: String(expChk.payment.amountVnp),
          vnp_ResponseCode: '00',
          vnp_TransactionNo: '14997777',
          vnp_TransactionStatus: '00',
          vnp_TxnRef: expChk.payment.txnRef,
        },
        VNPAY_SECRET,
      );
      const latePaidRes = (await (
        await fetch(`${srv.baseUrl}/api/payments/vnpay/ipn?${latePaidAfterExpire}`)
      ).json()) as any;
      expect(latePaidRes.RspCode).toBe('02');
      expect(((await (await fetch(`${srv.baseUrl}/api/products/cl_1`)).json()) as any).product.stock).toBe(4);
    } finally {
      await srv.stop();
    }
  }, 45000);

  it('enforces constant-time HMAC-SHA512 verification, vnp_Amount checks, IPN replay guards, and VNP_HASH_SECRET hygiene', async () => {
    const vndFiles = generateFullStackBundle(createVndStoreProject());
    const vnpayModuleSource = vndFiles['server/vnpay.mjs'];
    expect(vnpayModuleSource).toContain('crypto.timingSafeEqual');

    // 1. Direct unit tests on generated server/vnpay.mjs helpers (no mocking of crypto or validation)
    const unitDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-vnpay-unit-'));
    let vnpayMod: any;
    try {
      fs.writeFileSync(path.join(unitDir, 'vnpay.mjs'), vnpayModuleSource, 'utf8');
      fs.writeFileSync(
        path.join(unitDir, 'sales.mjs'),
        'export const INVALID_ORDER_TRANSITION_CODE = "INVALID_ORDER_TRANSITION"; export function validateOrderTransition() { return { ok: true }; }\n',
        'utf8',
      );
      const vnpayModUrl = pathToFileURL(path.join(unitDir, 'vnpay.mjs')).href;
      vnpayMod = await import(/* @vite-ignore */ vnpayModUrl);

      const baseParams = {
        vnp_TmnCode: VNPAY_TMN,
        vnp_Amount: '54000000',
        vnp_ResponseCode: '00',
        vnp_TransactionStatus: '00',
        vnp_TxnRef: 'ORD-UNIT-01',
      };
      const validHash = signVnpayFixture(baseParams, VNPAY_SECRET);

      // Valid lowercase and uppercase SHA-512 signatures verify
      expect(vnpayMod.verifyVnpaySignature({ ...baseParams, vnp_SecureHash: validHash }, VNPAY_SECRET)).toBe(true);
      expect(
        vnpayMod.verifyVnpaySignature({ ...baseParams, vnp_SecureHash: validHash.toUpperCase() }, VNPAY_SECRET),
      ).toBe(true);
      expect(
        vnpayMod.verifyVnpaySignature(
          { ...baseParams, vnp_SecureHashType: 'SHA512', vnp_SecureHash: validHash },
          VNPAY_SECRET,
        ),
      ).toBe(true);

      // Rejects tampered hash, wrong secret, algorithm downgrade, duplicate params, and empty signed payload
      const tamperedHash = (validHash[0] === 'a' ? 'b' : 'a') + validHash.slice(1);
      expect(vnpayMod.verifyVnpaySignature({ ...baseParams, vnp_SecureHash: tamperedHash }, VNPAY_SECRET)).toBe(false);
      expect(vnpayMod.verifyVnpaySignature({ ...baseParams, vnp_SecureHash: validHash }, 'wrong-secret-key')).toBe(false);
      expect(
        vnpayMod.verifyVnpaySignature(
          { ...baseParams, vnp_SecureHashType: 'MD5', vnp_SecureHash: validHash },
          VNPAY_SECRET,
        ),
      ).toBe(false);
      expect(
        vnpayMod.verifyVnpaySignature(
          { ...baseParams, vnp_SecureHashType: 'SHA256', vnp_SecureHash: validHash },
          VNPAY_SECRET,
        ),
      ).toBe(false);
      expect(
        vnpayMod.verifyVnpaySignature(
          { ...baseParams, vnp_Amount: ['54000000', '100'], vnp_SecureHash: validHash },
          VNPAY_SECRET,
        ),
      ).toBe(false);
      const emptySignHash = crypto.createHmac('sha512', VNPAY_SECRET).update(Buffer.from('', 'utf8')).digest('hex');
      expect(vnpayMod.verifyVnpaySignature({ vnp_SecureHash: emptySignHash }, VNPAY_SECRET)).toBe(false);

      // Strict vnp_Amount validation against order.totalMinor * 100 and payment.amount_vnp
      expect(vnpayMod.resolveExpectedVnpayAmount({ amount_vnp: 54000000 }, { totalMinor: 540000 })).toBe(54000000);
      expect(vnpayMod.resolveExpectedVnpayAmount({ amount_vnp: 54000000 }, { totalMinor: 539999 })).toBeNull();
      expect(vnpayMod.validateVnpayAmount('54000000', 54000000)).toBe(true);
      for (const invalid of ['540000', '54000001', '054000000', '54000000.0', '-54000000', '0', '5.4e7', '', 'abc']) {
        expect(vnpayMod.validateVnpayAmount(invalid, 54000000)).toBe(false);
      }

      // Supports VNP_HASH_SECRET alias in readVnpayConfig
      const cfgFromAlias = vnpayMod.readVnpayConfig(
        {
          VNPAY_TMN_CODE: VNPAY_TMN,
          VNP_HASH_SECRET: VNPAY_SECRET,
          VNPAY_PAYMENT_URL: VNPAY_GATEWAY,
          VNPAY_RETURN_URL: 'http://127.0.0.1:4000/api/payments/vnpay/return',
        },
        { theme: { currency: 'VND', locale: 'vi-VN' } },
      );
      expect(cfgFromAlias.enabled).toBe(true);
      expect(cfgFromAlias.hashSecret).toBe(VNPAY_SECRET);
    } finally {
      fs.rmSync(unitDir, { recursive: true, force: true });
    }

    // 2. Live-server integration tests using VNP_HASH_SECRET env var
    const aliasSecret = 'vnp-alias-super-secret-value-2026-xyz';
    const srv = await startGeneratedServer(vndFiles, {
      VNPAY_TMN_CODE: VNPAY_TMN,
      VNP_HASH_SECRET: aliasSecret,
      VNPAY_PAYMENT_URL: VNPAY_GATEWAY,
      VNPAY_RETURN_URL: 'http://127.0.0.1:4000/api/payments/vnpay/return',
    });

    const observedResponses: string[] = [];
    const fetchTextAndJson = async (url: string, init?: RequestInit) => {
      const res = await fetch(url, init);
      const text = await res.text();
      observedResponses.push(text);
      return { status: res.status, text, json: JSON.parse(text) as any };
    };

    try {
      // Order A: 1x cl_1 (250000 + 8% tax = 270000 VND -> 27000000 vnp_Amount)
      const chkA = await fetchTextAndJson(`${srv.baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Replay Guard A',
          customerEmail: 'guarda@example.com',
          shippingAddress: '1 Le Loi, HCMC',
          paymentMethod: 'VNPay',
          items: [{ productId: 'cl_1', quantity: 1 }],
        }),
      });
      expect(chkA.status).toBe(200);
      expect(chkA.json.payment.amountVnd).toBe(270000);
      expect(chkA.json.payment.amountVnp).toBe(27000000);
      const txnRefA = String(chkA.json.payment.txnRef);

      // Order B: 1x cl_1 (for cross-order vnp_TransactionNo replay test)
      const chkB = await fetchTextAndJson(`${srv.baseUrl}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Replay Guard B',
          customerEmail: 'guardb@example.com',
          shippingAddress: '2 Le Loi, HCMC',
          paymentMethod: 'VNPay',
          items: [{ productId: 'cl_1', quantity: 1 }],
        }),
      });
      expect(chkB.status).toBe(200);
      const txnRefB = String(chkB.json.payment.txnRef);

      // Tampered hash & algorithm downgrade return RspCode '97'
      const validParamsA = {
        vnp_TmnCode: VNPAY_TMN,
        vnp_Amount: '27000000',
        vnp_CurrCode: 'VND',
        vnp_ResponseCode: '00',
        vnp_TransactionNo: '14880001',
        vnp_TransactionStatus: '00',
        vnp_TxnRef: txnRefA,
      };
      const validQueryA = buildSignedQuery(validParamsA, aliasSecret);
      const tamperedHashQuery = validQueryA.replace(/vnp_SecureHash=([0-9a-f]+)/i, (_, h) => {
        const flipped = (h[0] === '0' ? '1' : '0') + h.slice(1);
        return `vnp_SecureHash=${flipped}`;
      });
      expect((await fetchTextAndJson(`${srv.baseUrl}/api/payments/vnpay/ipn?${tamperedHashQuery}`)).json.RspCode).toBe('97');

      const downgradeQuery = `${validQueryA}&vnp_SecureHashType=MD5`;
      expect((await fetchTextAndJson(`${srv.baseUrl}/api/payments/vnpay/ipn?${downgradeQuery}`)).json.RspCode).toBe('97');

      // Duplicate query parameter attack returns RspCode '97'
      const dupParamQuery = `${validQueryA}&vnp_Amount=100`;
      expect((await fetchTextAndJson(`${srv.baseUrl}/api/payments/vnpay/ipn?${dupParamQuery}`)).json.RspCode).toBe('97');

      // Amount mismatches (missing *100, off-by-one, leading zero, wrong currency) return RspCode '04'
      for (const badAmount of ['270000', '27000001', '027000000', '0']) {
        const badAmtQuery = buildSignedQuery(
          { ...validParamsA, vnp_Amount: badAmount },
          aliasSecret,
        );
        expect((await fetchTextAndJson(`${srv.baseUrl}/api/payments/vnpay/ipn?${badAmtQuery}`)).json.RspCode).toBe('04');
      }
      const badCurrQuery = buildSignedQuery(
        { ...validParamsA, vnp_CurrCode: 'USD' },
        aliasSecret,
      );
      expect((await fetchTextAndJson(`${srv.baseUrl}/api/payments/vnpay/ipn?${badCurrQuery}`)).json.RspCode).toBe('04');

      // Exact replay of ambiguous Pending IPN (07/07) is blocked by replay guard ('02') without blocking later valid Paid IPN
      const ambQueryA = buildSignedQuery(
        {
          vnp_TmnCode: VNPAY_TMN,
          vnp_Amount: '27000000',
          vnp_ResponseCode: '07',
          vnp_TransactionNo: '14880000',
          vnp_TransactionStatus: '07',
          vnp_TxnRef: txnRefA,
        },
        aliasSecret,
      );
      expect((await fetchTextAndJson(`${srv.baseUrl}/api/payments/vnpay/ipn?${ambQueryA}`)).json.RspCode).toBe('00');
      expect((await fetchTextAndJson(`${srv.baseUrl}/api/payments/vnpay/ipn?${ambQueryA}`)).json.RspCode).toBe('02');

      // Concurrent Paid IPN callbacks for Order A: exactly 1 succeeds ('00'), remaining 2 return '02' idempotently
      const concurrentIpn = await Promise.all([
        fetchTextAndJson(`${srv.baseUrl}/api/payments/vnpay/ipn?${validQueryA}`),
        fetchTextAndJson(`${srv.baseUrl}/api/payments/vnpay/ipn?${validQueryA}`),
        fetchTextAndJson(`${srv.baseUrl}/api/payments/vnpay/ipn?${validQueryA}`),
      ]);
      const rspCodes = concurrentIpn.map((r) => r.json.RspCode).sort();
      expect(rspCodes).toEqual(['00', '02', '02']);

      // Sequential replay after confirmation also returns '02'
      expect((await fetchTextAndJson(`${srv.baseUrl}/api/payments/vnpay/ipn?${validQueryA}`)).json.RspCode).toBe('02');

      // Cross-order vnp_TransactionNo replay attack against Pending Order B is blocked with '02'
      const crossOrderReplayQuery = buildSignedQuery(
        {
          vnp_TmnCode: VNPAY_TMN,
          vnp_Amount: '27000000',
          vnp_ResponseCode: '00',
          vnp_TransactionNo: '14880001',
          vnp_TransactionStatus: '00',
          vnp_TxnRef: txnRefB,
        },
        aliasSecret,
      );
      const crossReplayRes = await fetchTextAndJson(
        `${srv.baseUrl}/api/payments/vnpay/ipn?${crossOrderReplayQuery}`,
      );
      expect(crossReplayRes.json.RspCode).toBe('02');

      // Order B must still be Pending and can settle with its own unique vnp_TransactionNo
      const statusBBefore = await fetchTextAndJson(`${srv.baseUrl}/api/payments/vnpay/status/${encodeURIComponent(txnRefB)}`);
      expect(statusBBefore.json.payment.status).toBe('Pending');

      const legitQueryB = buildSignedQuery(
        {
          vnp_TmnCode: VNPAY_TMN,
          vnp_Amount: '27000000',
          vnp_ResponseCode: '00',
          vnp_TransactionNo: '14880002',
          vnp_TransactionStatus: '00',
          vnp_TxnRef: txnRefB,
        },
        aliasSecret,
      );
      expect((await fetchTextAndJson(`${srv.baseUrl}/api/payments/vnpay/ipn?${legitQueryB}`)).json.RspCode).toBe('00');
      const statusBAfter = await fetchTextAndJson(`${srv.baseUrl}/api/payments/vnpay/status/${encodeURIComponent(txnRefB)}`);
      expect(statusBAfter.json.payment.status).toBe('Paid');

      // Invariant: VNP_HASH_SECRET is never echoed in any HTTP response or logged to stdout/stderr
      for (const body of observedResponses) {
        expect(body).not.toContain(aliasSecret);
      }
      const logs = srv.getLogs();
      expect(logs).not.toContain(aliasSecret);
    } finally {
      await srv.stop();
    }
  }, 45000);
});
