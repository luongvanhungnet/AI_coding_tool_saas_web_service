import { execFileSync, execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createProjectFromCompleteTemplate } from '@templateforge/templates';
import { generateAppFiles, generateFullStackBundle } from '../src/index.js';

function writeTempProject(files: Record<string, string>, prefix: string): string {
  const tempAppDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  for (const [rel, content] of Object.entries(files)) {
    const dest = path.join(tempAppDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, 'utf8');
  }
  const rootNodeModules = path.resolve(process.cwd(), 'node_modules');
  fs.symlinkSync(rootNodeModules, path.join(tempAppDir, 'node_modules'), 'junction');
  return tempAppDir;
}

async function getFreePort(): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function startServerAndWait(tempAppDir: string): Promise<{
  baseUrl: string;
  proc: ReturnType<typeof spawn>;
}> {
  const port = await getFreePort();
  const proc = spawn(process.execPath, ['server/index.mjs'], {
    cwd: tempAppDir,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: 'pipe',
  });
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
      // wait for server startup
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  expect(ready).toBe(true);
  return { baseUrl, proc };
}

describe('packages/generator — ecommerce policies & customer service slice', () => {
  it('gates policy and support modules strictly on ecommerce storefront projects', () => {
    const expenseProject = createProjectFromCompleteTemplate('project.expense_manager', 'Expense App');
    const expenseStatic = generateAppFiles(expenseProject);
    const expenseFullStack = generateFullStackBundle(expenseProject);

    expect(expenseStatic.files['src/data/storePolicies.ts']).toBeUndefined();
    expect(expenseStatic.files['src/components/SupportCenter.tsx']).toBeUndefined();
    expect(expenseFullStack['server/support.mjs']).toBeUndefined();
    expect(expenseFullStack['server/policies.json']).toBeUndefined();
    expect(expenseFullStack['backend/database/migrations/002_support.sql']).toBeUndefined();
    expect(expenseFullStack['server/index.mjs']).not.toContain('./support.mjs');

    const storeProject = createProjectFromCompleteTemplate('project.ecommerce_store', 'Cua Hang Mau');
    const storeStatic = generateAppFiles(storeProject);
    const storeFullStack = generateFullStackBundle(storeProject);

    expect(storeStatic.files['src/data/storePolicies.ts']).toBeTruthy();
    expect(storeStatic.files['src/components/SupportCenter.tsx']).toBeTruthy();
    expect(storeFullStack['server/support.mjs']).toBeTruthy();
    expect(storeFullStack['server/policies.json']).toBeTruthy();
    expect(storeFullStack['backend/database/migrations/002_support.sql']).toBeTruthy();
  });

  it('builds static ecommerce export and visibly renders all initial Vietnamese policies with clickable entry point', () => {
    const project = createProjectFromCompleteTemplate('project.ecommerce_store', 'Nha Sach Bac');
    const { files } = generateAppFiles(project);

    const tempAppDir = writeTempProject(files, 'tf-gen-support-static-');
    try {
      execSync('npx tsc --noEmit', { cwd: tempAppDir, stdio: 'pipe' });
      execSync('npx vite build', { cwd: tempAppDir, stdio: 'pipe' });
      execSync('npx vite build --ssr src/App.tsx --outDir dist-ssr', { cwd: tempAppDir, stdio: 'pipe' });

      const ssrScript = [
        "import fs from 'node:fs';",
        "import React from 'react';",
        "import { renderToStaticMarkup } from 'react-dom/server';",
        "import { QueryClient, QueryClientProvider } from '@tanstack/react-query';",
        "const entry = fs.existsSync('./dist-ssr/App.mjs') ? './dist-ssr/App.mjs' : './dist-ssr/App.js';",
        "const mod = await import(entry);",
        "const App = mod.default;",
        "const html = renderToStaticMarkup(React.createElement(QueryClientProvider, { client: new QueryClient() }, React.createElement(App)));",
        "process.stdout.write(html);",
      ].join('\n');

      const renderedHtml = execFileSync(process.execPath, ['--input-type=module', '-e', ssrScript], {
        cwd: tempAppDir,
        encoding: 'utf8',
      });

      expect(renderedHtml).toContain('data-testid="support-center-toggle"');
      expect(renderedHtml).toContain('Hỗ trợ &amp; Chính sách');
      expect(renderedHtml).toContain('Chính sách giao hàng');
      expect(renderedHtml).toContain('Chính sách đổi trả');
      expect(renderedHtml).toContain('Chính sách thanh toán');
      expect(renderedHtml).toContain('Chính sách bảo mật');
      expect(renderedHtml).toContain('Điều khoản sử dụng');
      expect(renderedHtml).toContain('Liên hệ &amp; Cam kết');
      expect(renderedHtml).toContain('Nha Sach Bac');
      expect(renderedHtml).toContain('mẫu tham khảo');
      expect(renderedHtml).not.toContain('chứng nhận tuân thủ pháp luật');
    } finally {
      fs.rmSync(tempAppDir, { recursive: true, force: true });
    }
  }, 60000);

  it('enforces policy config, ownership isolation, internal note privacy, bounds, rate limits, and SQLite persistence', async () => {
    const project = createProjectFromCompleteTemplate('project.ecommerce_store', 'Atelier Support');
    const files = generateFullStackBundle(project);
    const tempAppDir = writeTempProject(files, 'tf-gen-support-api-');
    let serverProc: ReturnType<typeof spawn> | null = null;

    try {
      execSync('npx tsc --noEmit', { cwd: tempAppDir, stdio: 'pipe' });
      execSync('npx vite build', { cwd: tempAppDir, stdio: 'pipe' });

      const started = await startServerAndWait(tempAppDir);
      serverProc = started.proc;
      let baseUrl = started.baseUrl;

      // 1. Public policies endpoints & live editable server/policies.json
      const polRes = await fetch(`${baseUrl}/api/policies`);
      expect(polRes.status).toBe(200);
      const polData = (await polRes.json()) as any;
      expect(polData.ok).toBe(true);
      expect(polData.isSampleTemplate).toBe(true);
      expect(polData.merchant.storeName).toBe('Atelier Support');
      expect(polData.policies.map((p: any) => p.slug)).toEqual([
        'shipping',
        'returns',
        'payment',
        'privacy',
        'terms',
        'contact',
      ]);

      const shipRes = await fetch(`${baseUrl}/api/policies/shipping`);
      expect(shipRes.status).toBe(200);
      const missingPolRes = await fetch(`${baseUrl}/api/policies/nonexistent`);
      expect(missingPolRes.status).toBe(404);

      const policiesFilePath = path.join(tempAppDir, 'server', 'policies.json');
      const editedPolicies = JSON.parse(fs.readFileSync(policiesFilePath, 'utf8'));
      editedPolicies.merchant.hotline = '0909 123 456';
      fs.writeFileSync(policiesFilePath, JSON.stringify(editedPolicies, null, 2), 'utf8');

      const reloadedPolData = (await (await fetch(`${baseUrl}/api/policies`)).json()) as any;
      expect(reloadedPolData.merchant.hotline).toBe('0909 123 456');

      // 2. Auth boundaries on customer/admin support endpoints
      expect((await fetch(`${baseUrl}/api/support/tickets`)).status).toBe(401);
      expect((await fetch(`${baseUrl}/api/admin/support/tickets`)).status).toBe(401);

      // 3. Guest ticket creation + bounded field validation
      const guestCreate = await fetch(`${baseUrl}/api/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Khach Vang Lai',
          customerEmail: 'guest@example.com',
          category: 'shipping',
          subject: 'Hỏi tiến độ giao hàng',
          message: 'Đơn của tôi dự kiến khi nào giao?',
        }),
      });
      expect(guestCreate.status).toBe(201);
      const guestData = (await guestCreate.json()) as any;
      expect(guestData.ok).toBe(true);
      expect(guestData.ticket.ticketCode).toMatch(/^SUP-/);

      const longSubjectRes = await fetch(`${baseUrl}/api/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Guest Bounds',
          customerEmail: 'bounds@example.com',
          category: 'shipping',
          subject: 'a'.repeat(200),
          message: 'Nội dung hợp lệ',
        }),
      });
      expect(longSubjectRes.status).toBe(400);

      const longMsgRes = await fetch(`${baseUrl}/api/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Guest Bounds',
          customerEmail: 'bounds@example.com',
          category: 'shipping',
          subject: 'Tiêu đề hợp lệ',
          message: 'm'.repeat(2500),
        }),
      });
      expect(longMsgRes.status).toBe(400);

      const badCatRes = await fetch(`${baseUrl}/api/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Guest Bounds',
          customerEmail: 'bounds@example.com',
          category: 'invalid_cat',
          subject: 'Tiêu đề hợp lệ',
          message: 'Nội dung hợp lệ',
        }),
      });
      expect(badCatRes.status).toBe(400);

      // 4. Register Customer A and Customer B and verify ownership isolation
      const regA = (await (
        await fetch(`${baseUrl}/api/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Alice CS', email: 'alice.cs@example.com', password: 'Password123' }),
        })
      ).json()) as any;
      expect(regA.ok).toBe(true);
      const tokenA = regA.token as string;

      const regB = (await (
        await fetch(`${baseUrl}/api/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Bob CS', email: 'bob.cs@example.com', password: 'Password123' }),
        })
      ).json()) as any;
      expect(regB.ok).toBe(true);
      const tokenB = regB.token as string;

      const createARes = await fetch(`${baseUrl}/api/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({
          customerEmail: 'spoof@example.com',
          status: 'closed',
          category: 'returns',
          orderRef: 'ORD-A100',
          subject: 'Yêu cầu hỗ trợ đổi size sản phẩm',
          message: 'Mình muốn đổi sang size L vì mặc hơi chật.',
        }),
      });
      expect(createARes.status).toBe(201);
      const ticketAData = (await createARes.json()) as any;
      const ticketAId = ticketAData.ticket.id as string;
      expect(ticketAData.ticket.status).toBe('open');
      expect(ticketAData.ticket.customerEmail).toBe('alice.cs@example.com');

      const listARes = (await (
        await fetch(`${baseUrl}/api/support/tickets`, {
          headers: { Authorization: `Bearer ${tokenA}` },
        })
      ).json()) as any;
      expect(listARes.tickets).toHaveLength(1);
      expect(listARes.tickets[0].id).toBe(ticketAId);

      const listBRes = (await (
        await fetch(`${baseUrl}/api/support/tickets`, {
          headers: { Authorization: `Bearer ${tokenB}` },
        })
      ).json()) as any;
      expect(listBRes.tickets).toEqual([]);

      expect(
        (
          await fetch(`${baseUrl}/api/support/tickets/${ticketAId}`, {
            headers: { Authorization: `Bearer ${tokenB}` },
          })
        ).status,
      ).toBe(404);

      expect(
        (
          await fetch(`${baseUrl}/api/support/tickets/${ticketAId}/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
            body: JSON.stringify({ body: 'Tin nhắn trái phép' }),
          })
        ).status,
      ).toBe(404);

      expect(
        (
          await fetch(`${baseUrl}/api/admin/support/tickets`, {
            headers: { Authorization: `Bearer ${tokenA}` },
          })
        ).status,
      ).toBe(403);

      expect(
        (
          await fetch(`${baseUrl}/api/admin/support/tickets/${ticketAId}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
            body: JSON.stringify({ status: 'closed' }),
          })
        ).status,
      ).toBe(403);

      const genericTicketRecords = baseUrl + '/api/collections/support_tickets/records';
      expect((await fetch(genericTicketRecords)).status).toBe(401);

      // 5. Admin inbox, internal note non-leak, public reply, customer reply, status updates
      const adminLogin = (await (
        await fetch(`${baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'admin@store.com', password: 'Admin1234!' }),
        })
      ).json()) as any;
      expect(adminLogin.ok).toBe(true);
      const adminToken = adminLogin.token as string;
      const genericRecords = await fetch(genericTicketRecords, { headers: { Authorization: 'Bearer ' + adminToken } });
      expect(genericRecords.status).toBe(200);
      expect(await genericRecords.json()).toEqual({ records: [] });

      const adminInbox = (await (
        await fetch(`${baseUrl}/api/admin/support/tickets`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).json()) as any;
      expect(adminInbox.tickets.length).toBeGreaterThanOrEqual(2);

      const internalNoteRes = await fetch(`${baseUrl}/api/admin/support/tickets/${ticketAId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ body: 'SECRET-INTERNAL-NOTE-42', isInternal: true }),
      });
      expect(internalNoteRes.status).toBe(201);

      const adminReplyRes = await fetch(`${baseUrl}/api/admin/support/tickets/${ticketAId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ body: 'Cửa hàng đã tiếp nhận và đang kiểm tra.', isInternal: false }),
      });
      expect(adminReplyRes.status).toBe(201);
      const adminReplyData = (await adminReplyRes.json()) as any;
      expect(adminReplyData.ticket.status).toBe('waiting_customer');

      const adminDetail = (await (
        await fetch(`${baseUrl}/api/admin/support/tickets/${ticketAId}`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).json()) as any;
      expect(adminDetail.messages).toHaveLength(3);
      expect(adminDetail.messages.some((m: any) => m.body === 'SECRET-INTERNAL-NOTE-42' && m.isInternal === true)).toBe(true);

      const customerDetailRes = await fetch(`${baseUrl}/api/support/tickets/${ticketAId}`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      const customerDetailRaw = await customerDetailRes.text();
      expect(customerDetailRaw).not.toContain('SECRET-INTERNAL-NOTE-42');
      expect(customerDetailRaw).not.toContain('admin@store.com');
      const customerDetail = JSON.parse(customerDetailRaw) as any;
      expect(customerDetail.messages).toHaveLength(2);

      const customerReplyRes = await fetch(`${baseUrl}/api/support/tickets/${ticketAId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ body: 'Cảm ơn shop, mình gửi thêm thông tin.', isInternal: true }),
      });
      expect(customerReplyRes.status).toBe(201);
      const customerReplyData = (await customerReplyRes.json()) as any;
      expect(customerReplyData.message.isInternal).toBe(false);
      expect(customerReplyData.message.senderRole).toBe('customer');
      expect(customerReplyData.ticket.status).toBe('open');

      const badStatusRes = await fetch(`${baseUrl}/api/admin/support/tickets/${ticketAId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'not_real' }),
      });
      expect(badStatusRes.status).toBe(400);

      const closeRes = await fetch(`${baseUrl}/api/admin/support/tickets/${ticketAId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'closed' }),
      });
      expect(closeRes.status).toBe(200);
      const closeData = (await closeRes.json()) as any;
      expect(closeData.ticket.status).toBe('closed');

      const replyClosedRes = await fetch(`${baseUrl}/api/support/tickets/${ticketAId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ body: 'Tin nhắn sau khi đóng' }),
      });
      expect(replyClosedRes.status).toBe(409);

      // 6. Rate limiting (5 writes allowed per minute, 6th returns 429)
      const regC = (await (
        await fetch(`${baseUrl}/api/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Rate Limit User', email: 'rate.limit@example.com', password: 'Password123' }),
        })
      ).json()) as any;
      const tokenC = regC.token as string;
      for (let idx = 1; idx <= 5; idx += 1) {
        const res = await fetch(`${baseUrl}/api/support/tickets`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenC}` },
          body: JSON.stringify({
            category: 'other',
            subject: `Yêu cầu kiểm tra số ${idx}`,
            message: `Nội dung kiểm tra giới hạn tần suất lần ${idx}.`,
          }),
        });
        expect(res.status).toBe(201);
      }
      const rateBlockedRes = await fetch(`${baseUrl}/api/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenC}` },
        body: JSON.stringify({
          category: 'other',
          subject: 'Yêu cầu thứ 6 bị giới hạn',
          message: 'Nội dung này phải bị giới hạn tốc độ.',
        }),
      });
      expect(rateBlockedRes.status).toBe(429);

      // 7. SQLite persistence across server restart
      serverProc.kill();
      await new Promise((r) => setTimeout(r, 200));
      serverProc = null;

      const restarted = await startServerAndWait(tempAppDir);
      serverProc = restarted.proc;
      baseUrl = restarted.baseUrl;

      const persistedDetail = (await (
        await fetch(`${baseUrl}/api/support/tickets/${ticketAId}`, {
          headers: { Authorization: `Bearer ${tokenA}` },
        })
      ).json()) as any;
      expect(persistedDetail.ok).toBe(true);
      expect(persistedDetail.ticket.status).toBe('closed');
      expect(persistedDetail.messages).toHaveLength(3);
    } finally {
      if (serverProc) {
        serverProc.kill();
      }
      await new Promise((r) => setTimeout(r, 150));
      fs.rmSync(tempAppDir, { recursive: true, force: true });
    }
  }, 60000);
});
