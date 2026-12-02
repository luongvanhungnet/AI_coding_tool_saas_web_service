import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { demoMediaFiles, isSafeRelativePath, type Project } from '@templateforge/core';
import { generateAppFiles } from '@templateforge/generator';
import type { AuditVerifier } from './handler.js';

const exec = promisify(execFile);
const require = createRequire(import.meta.url);
// Chromium treats loopback as a secure context for browser APIs such as Web Crypto.
const previewOrigin = 'http://127.0.0.1:4189';
const mimeTypes: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.ttf': 'font/ttf',
};

async function checkCod(page: Page, project: Project) {
  const seed = project.collections.find(collection => collection.id === 'products')?.seedData;
  const product = seed?.find(row => typeof row.name === 'string' && Number(row.stock ?? row.quantity) > 0);
  if (!product) throw new Error('COD needs a named product with stock in the products seed data.');
  const customer = 'TemplateForge Test Buyer';
  const email = 'audit-buyer@example.test';
  const ordersPage = project.pages.find(candidate =>
    Object.values(candidate.components).some(component => component.templateId === 'ecom.order_history'));
  if (!ordersPage) throw new Error('COD needs a page with the order history template.');

  await page.getByPlaceholder('Search products...', { exact: true }).first().fill(String(product.name));
  await page.getByRole('button', { name: 'Add to Cart', exact: true }).first().click();
  await page.getByRole('button', { name: 'Cart (1)', exact: true }).first().click();
  await page.getByPlaceholder('Full Name', { exact: true }).fill(customer);
  await page.getByPlaceholder('Email', { exact: true }).fill(email);
  await page.getByPlaceholder('Shipping Address', { exact: true }).fill('1 Test Street');
  await page.getByLabel('Payment Method', { exact: true }).selectOption('Cash on Delivery');
  await page.getByRole('button', { name: /^Place Order/ }).click();
  await page.getByText(/^Order Confirmed:/).waitFor({ state: 'visible' });
  await page.getByRole('navigation').getByRole('button', { name: ordersPage.name, exact: true }).first().click();
  await page.getByText(new RegExp(customer)).first().waitFor({ state: 'visible' });

  const stored = await page.evaluate(id =>
    localStorage.getItem('tf_app_' + id + '_data'), project.id);
  const data = stored ? JSON.parse(stored) as Record<string, Record<string, unknown>[]> : {};
  const order = data.orders?.find(row => row.customerEmail === email && row.paymentMethod === 'Cash on Delivery');
  const remaining = data.products?.find(row => row.id === product.id);
  if (!order || order.status !== 'Pending' || !String(order.itemsSummary).includes(String(product.name))) {
    throw new Error('Checkout did not persist a pending COD order for the selected product.');
  }
  if (Number(remaining?.stock ?? remaining?.quantity) !== Number(product.stock ?? product.quantity) - 1) {
    throw new Error('Checkout did not deduct one unit from the selected product.');
  }
}

export const verifyProject: AuditVerifier = async (project, input) => {
  const checks: string[] = [];
  let workspace: string | undefined;
  let browser: Browser | undefined;
  let context: BrowserContext | undefined;
  let step = 'Preparing the test environment';
  try {
    const tsc = require.resolve('typescript/bin/tsc');
    const vite = require.resolve('vite/package.json');
    const dependencies = path.dirname(path.dirname(vite));
    if (!existsSync(chromium.executablePath())) {
      return { status: 'unavailable', checks, error: 'Install Chromium with npx playwright install chromium.' };
    }
    browser = await chromium.launch({ timeout: 15000 });
    workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'templateforge-audit-'));
    await fs.symlink(dependencies, path.join(workspace, 'node_modules'), 'junction');

    step = 'Generating the standalone web project';
    const files = generateAppFiles(project).files;
    for (const [relPath, content] of Object.entries(files)) {
      if (!isSafeRelativePath(relPath)) throw new Error('Invalid generated file path.');
      const file = path.join(workspace, relPath);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, content);
    }

    for (const media of demoMediaFiles(project)) {
      const target = path.join(workspace, 'public/demo-media', media);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.copyFile(fileURLToPath(new URL('../../../studio/public/demo-media/' + media, import.meta.url)), target);
    }

    step = 'Type checking the generated project';
    await exec(process.execPath, [tsc, '--noEmit'], { cwd: workspace, timeout: 45000 });
    checks.push('Generated TypeScript type check passed.');

    step = 'Building the production bundle';
    const build = path.join(path.dirname(vite), 'bin', 'vite.js');
    await exec(process.execPath, [build, 'build'], { cwd: workspace, timeout: 45000 });
    checks.push('Generated Vite production build passed.');

    step = 'Opening the production bundle in Chromium';
    context = await browser.newContext({ serviceWorkers: 'block' });
    const dist = path.join(workspace, 'dist');
    const base = new URL(project.webPublishConfig.basePath || './', previewOrigin + '/');
    if (base.origin !== previewOrigin) throw new Error('The preview requires a local web base path.');
    const basePath = base.pathname.endsWith('/') ? base.pathname : base.pathname + '/';
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== previewOrigin) {
        await route.abort();
        return;
      }
      const file = url.pathname.startsWith(basePath)
        ? decodeURIComponent(url.pathname.slice(basePath.length)) || 'index.html'
        : '';
      if (file && isSafeRelativePath(file)) {
        try {
          await route.fulfill({
            body: await fs.readFile(path.join(dist, file)),
            contentType: mimeTypes[path.extname(file)] ?? 'application/octet-stream',
          });
          return;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            await route.abort();
            return;
          }
        }
      }
      await route.fulfill({ status: 404, body: 'File unavailable in standalone preview.' });
    });

    const page = await context.newPage();
    page.setDefaultTimeout(4000);
    const runtimeErrors: string[] = [];
    page.on('pageerror', error => runtimeErrors.push(error.message));
    const response = await page.goto(previewOrigin + basePath, { timeout: 10000 });
    if (!response?.ok()) throw new Error('The HTML entry point could not be loaded.');
    await page.locator('#root > div').waitFor({ state: 'visible' });
    if (runtimeErrors.length) throw new Error(runtimeErrors[0]);
    checks.push('Standalone app rendered in Chromium.');

    if (input.expectedText) {
      step = 'Checking expected text on the opening page';
      await page.getByText(input.expectedText, { exact: true }).first().waitFor({ state: 'visible' });
      checks.push('The expected text appeared on the opening page.');
    }

    if (input.scenario === 'cod') {
      step = 'Running the COD checkout workflow';
      await checkCod(page, project);
      checks.push('COD order persisted and stock decreased by one.');
    }

    if (runtimeErrors.length) throw new Error(runtimeErrors[0]);
    return { status: 'passed', checks };
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string; message?: string };
    const detail = failure.stderr?.trim() || failure.stdout?.trim() || failure.message || 'Unknown failure.';
    return {
      status: step === 'Preparing the test environment' ? 'unavailable' : 'failed',
      checks,
      error: step + ': ' + (workspace ? detail.split(workspace).join('[test workspace]') : detail).slice(0, 900),
    };
  } finally {
    await context?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
    if (workspace) await fs.rm(workspace, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
};
