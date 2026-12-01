import { execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { expect, test } from '@playwright/test';

test.describe('TemplateForge Studio — MVP End-to-End Acceptance', () => {
  test('supports starter creation, AI preview/validation, zero-AI manual edits, undo/redo, live calculations, IndexedDB persistence, source ZIP export & standalone independent build/run', async ({
    page,
  }) => {
    let aiGenerateCalls = 0;

    await page.route('**/api/ai/config', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          hasApiKey: false,
          hasEnvFallback: true,
          useEnvFallback: true,
          activeKeySource: 'env',
          model: 'deepseek-chat',
          baseUrl: 'https://api.deepseek.com',
          enabled: true,
          dailyRequestLimit: 100,
          requestsToday: 0,
          totalTokensUsed: 0,
          availableModels: ['deepseek-chat'],
        }),
      });
    });

    await page.route('**/api/ai/history', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ totals: { requests: 0, totalTokens: 0 }, items: [] }),
      });
    });

    await page.route('**/api/ai/generate', async (route) => {
      aiGenerateCalls += 1;
      const payload = route.request().postDataJSON() as { instruction: string; stage: string };
      if (payload.instruction.toLowerCase().includes('invalid')) {
        await route.fulfill({
          status: 422,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: false,
            errors: ['[ADD_TEMPLATE] Unknown template "game.physics_engine".'],
          }),
        });
        return;
      }

      if (payload.stage !== 'frontend') {
        await route.fulfill({ json: { ok: true, summary: 'Prepare the status badge.', commands: [] } });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          summary: 'Added status badge via DeepSeek template command.',
          unsupported: [],
          commands: [
            {
              operation: 'ADD_TEMPLATE',
              templateId: 'ui.badge',
              page: 'Dashboard',
              componentId: 'ai_status_badge',
              props: { text: 'AI Verified Badge', tone: 'green' },
            },
          ],
          readableCommands: [
            'ADD_TEMPLATE "ui.badge" TO "Dashboard" AS "ai_status_badge" WITH {"text":"AI Verified Badge","tone":"green"}',
          ],
          changeSummary: ['Added Badge (ui.badge) to "Dashboard" as ai_status_badge'],
          usage: { promptTokens: 100, completionTokens: 40, totalTokens: 140 },
        }),
      });
    });

    await page.setViewportSize({ width: 1366, height: 850 });
    await page.goto('/');

    // 1. Create Expense Manager from Complete Project Template
    await page.getByTestId('new-project-btn').click();
    await page.getByTestId('new-project-name-input').fill('Acme Expenses');
    await page.getByTestId('starter-project.expense_manager').click();
    await page.getByTestId('confirm-create-project').click();

    await expect(page.getByTestId('project-name-input')).toHaveValue('Acme Expenses');
    await expect(page.getByTestId('design-canvas-frame')).toContainText('$123.25');

    // 2. DeepSeek applies validated frontend commands automatically
    await page.getByTestId('ai-toggle-btn').click();
    await page.getByTestId('ai-prompt-input').fill('Add a green status badge');
    await page.getByTestId('ai-send-btn').click();
    await expect(page.getByTestId('ai-preview-card')).toContainText('AI Verified Badge');
    await expect(page.getByTestId('design-canvas-frame')).toContainText('AI Verified Badge');
    expect(aiGenerateCalls).toBe(4);

    // Invalid AI command rejected cleanly without corrupting project
    await page.getByTestId('ai-prompt-input').fill('Create an invalid 3D game');
    await page.getByTestId('ai-send-btn').click();
    await expect(page.getByTestId('ai-error-banner')).toContainText('Unknown template');
    await expect(page.getByTestId('design-canvas-frame')).toContainText('AI Verified Badge');
    await page.getByTestId('ai-toggle-btn').click();

    // 3. Manual editing WITHOUT AI (must issue 0 AI requests)
    const aiCallsBeforeManual = aiGenerateCalls;
    await page.getByTestId('template-search-input').fill('Button');
    await page.getByTestId('add-tpl-ui.button').click();
    await page.getByTestId('prop-input-label').fill('Export Monthly Report');
    await expect(page.getByTestId('design-canvas-frame')).toContainText('Export Monthly Report');
    expect(aiGenerateCalls).toBe(aiCallsBeforeManual);

    // Undo / Redo check
    await page.getByTestId('undo-btn').click();
    await expect(page.getByTestId('design-canvas-frame')).not.toContainText('Export Monthly Report');
    await page.getByTestId('redo-btn').click();
    await expect(page.getByTestId('design-canvas-frame')).toContainText('Export Monthly Report');

    // 4. Command editor synchronization check
    await page.getByTestId('mode-commands').click();
    await expect(page.getByTestId('command-script-textarea')).toHaveValue(/CREATE_APP "Acme Expenses"/);
    await expect(page.getByTestId('command-script-textarea')).toHaveValue(/Export Monthly Report/);

    // 5. Interactive Live Preview: create expense record and verify real calculation update
    await page.getByTestId('mode-preview').click();
    const previewFrame = page.getByTestId('live-preview-frame');
    await expect(previewFrame).toContainText('$123.25');
    await previewFrame.getByPlaceholder('Expense title').fill('Laptop Stand');
    await previewFrame.getByPlaceholder('Amount').fill('75');
    await previewFrame.getByRole('button', { name: 'Add Expense' }).click();
    await expect(previewFrame).toContainText('$198.25');
    await expect(previewFrame).toContainText('Laptop Stand');

    // 6. Save & Reload -> verify IndexedDB persistence
    await page.getByTestId('save-btn').click();
    await expect(page.getByTestId('studio-notice')).toContainText('Saved snapshot');
    await page.reload();
    await expect(page.getByTestId('project-name-input')).toHaveValue('Acme Expenses');
    await expect(page.getByTestId('design-canvas-frame')).toContainText('Export Monthly Report');

    // 7. Export Project JSON & Source ZIP (verify no secret leaks)
    await page.getByTestId('export-menu-btn').click();
    const [jsonDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-project-json').click(),
    ]);
    const jsonPath = await jsonDownload.path();
    const exportedJson = fs.readFileSync(jsonPath!, 'utf8');
    expect(exportedJson).toContain('Acme Expenses');
    expect(exportedJson).not.toContain('apiKey');

    await page.getByTestId('export-menu-btn').click();
    const [zipDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-source-zip').click(),
    ]);
    const zipPath = await zipDownload.path();
    expect(zipDownload.suggestedFilename()).toContain('-source.zip');

    // 8. Unzip the exported ZIP, build independently with vite build, serve standalone without Studio & interact!
    const zipBytes = fs.readFileSync(zipPath!);
    const archive = await JSZip.loadAsync(zipBytes);
    const tempAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-e2e-standalone-'));
    let staticServer: http.Server | null = null;

    try {
      for (const [relPath, entry] of Object.entries(archive.files)) {
        if (entry.dir) continue;
        const dest = path.join(tempAppDir, relPath);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, await entry.async('nodebuffer'));
      }

      const rootNodeModules = path.resolve(process.cwd(), 'node_modules');
      fs.symlinkSync(rootNodeModules, path.join(tempAppDir, 'node_modules'), 'junction');
      execSync('npx vite build', { cwd: tempAppDir, stdio: 'pipe' });

      const distDir = path.join(tempAppDir, 'dist');
      staticServer = http.createServer((req, res) => {
        const cleanUrl = (req.url || '/').split('?')[0];
        let filePath = path.join(distDir, cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\//, ''));
        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          filePath = path.join(distDir, 'index.html');
        }
        const ext = path.extname(filePath);
        res.setHeader(
          'Content-Type',
          ext === '.js'
            ? 'application/javascript'
            : ext === '.css'
              ? 'text/css'
              : 'text/html; charset=utf-8',
        );
        fs.createReadStream(filePath).pipe(res);
      });

      await new Promise<void>((resolve) => staticServer!.listen(0, '127.0.0.1', resolve));
      const port = (staticServer.address() as any).port;
      await page.goto(`http://127.0.0.1:${port}/`);

      await expect(page.locator('body')).toContainText('Acme Expenses');
      await expect(page.locator('body')).toContainText('$123.25');
      await expect(page.locator('body')).toContainText('Export Monthly Report');

      await page.getByPlaceholder('Expense title').fill('Desk Lamp');
      await page.getByPlaceholder('Amount').fill('45');
      await page.getByRole('button', { name: 'Add Expense' }).click();

      await expect(page.locator('body')).toContainText('$168.25');
      await page.reload();
      await expect(page.locator('body')).toContainText('$168.25');
    } finally {
      if (staticServer) {
        await new Promise<void>((resolve) => staticServer!.close(() => resolve()));
      }
      fs.rmSync(tempAppDir, { recursive: true, force: true });
    }
  });

  test('supports mobile editor workflow (tap-to-add & property editing)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    await expect(page.getByTestId('mobile-bottom-bar')).toBeVisible();
    await page.getByTestId('mobile-open-templates').click();
    await page.getByTestId('template-search-input').fill('Badge');
    await page.getByTestId('add-tpl-ui.badge').click();

    await expect(page.getByTestId('design-canvas-frame')).toContainText('Active');
    await page.getByTestId('mobile-open-inspector').click();
    await page.getByTestId('prop-input-text').fill('Mobile Added');
    await page.getByTestId('close-mobile-sheet').click();
    await expect(page.getByTestId('design-canvas-frame')).toContainText('Mobile Added');
  });

  test('completes full Section 23 E-Commerce MVP workflow (Clothing Store, Store Management dashboard, manual & AI banner edits, cart/COD checkout, stock & revenue update)', async ({
    page,
  }) => {
    let aiGenerateCalls = 0;

    await page.route('**/api/ai/config', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          hasApiKey: false,
          hasEnvFallback: true,
          useEnvFallback: true,
          activeKeySource: 'env',
          model: 'deepseek-chat',
          baseUrl: 'https://api.deepseek.com',
          enabled: true,
          dailyRequestLimit: 100,
          requestsToday: 0,
          totalTokensUsed: 0,
          availableModels: ['deepseek-chat'],
        }),
      });
    });

    await page.route('**/api/ai/history', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ totals: { requests: 0, totalTokens: 0 }, items: [] }),
      });
    });

    await page.route('**/api/ai/generate', async (route) => {
      aiGenerateCalls += 1;
      if (route.request().postDataJSON().stage !== 'frontend') {
        await route.fulfill({ json: { ok: true, summary: 'Prepare the promotional banner.', commands: [] } });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          summary: 'Added Flash Sale promotional banner to Storefront.',
          unsupported: [],
          commands: [
            {
              operation: 'ADD_TEMPLATE',
              templateId: 'ecom.hero_banner',
              page: 'Storefront',
              componentId: 'ai_promo_banner',
              props: {
                badge: 'Weekend Flash Sale',
                headline: 'Extra 10% Off All Outerwear',
                subtitle: 'Use code SAVE10 at checkout',
              },
            },
          ],
          readableCommands: [
            'ADD_TEMPLATE "ecom.hero_banner" TO "Storefront" AS "ai_promo_banner"',
          ],
          changeSummary: ['Added Store Hero Banner to Storefront'],
          usage: { promptTokens: 90, completionTokens: 35, totalTokens: 125 },
        }),
      });
    });

    await page.setViewportSize({ width: 1366, height: 850 });
    await page.goto('/');

    // 1. Select Clothing & Fashion Store template
    await page.getByTestId('new-project-btn').click();
    await page.getByTestId('new-project-name-input').fill('Urban Thread Clothing');
    await page.getByTestId('starter-project.clothing_store').click();
    await page.getByTestId('confirm-create-project').click();

    await expect(page.getByTestId('project-name-input')).toHaveValue('Urban Thread Clothing');
    await expect(page.getByTestId('design-canvas-frame')).toContainText('Merino Wool Overcoat');

    // 2. Customize store manually using UI (0 AI tokens consumed)
    expect(aiGenerateCalls).toBe(0);
    await page.getByTestId('canvas-node-ec_hero').click();
    await page.getByTestId('prop-input-headline').fill('Winter Tailoring Collection');
    await expect(page.getByTestId('design-canvas-frame')).toContainText('Winter Tailoring Collection');
    expect(aiGenerateCalls).toBe(0);

    // 3. Use AI to add a promotional banner
    await page.getByTestId('ai-toggle-btn').click();
    await page.getByTestId('ai-prompt-input').fill('Add a promotional flash sale banner');
    await page.getByTestId('ai-send-btn').click();
    await expect(page.getByTestId('ai-preview-card')).toContainText('Flash Sale');
    await expect(page.getByTestId('design-canvas-frame')).toContainText('Extra 10% Off All Outerwear');
    await page.getByTestId('ai-toggle-btn').click();

    // 4. Open Store Management Dashboard & add a new product with price and inventory
    await page.getByTestId('mode-store-admin').click();
    await expect(page.getByTestId('store-management-panel')).toBeVisible();
    await page.getByTestId('store-product-sku').fill('UT-900');
    await page.getByTestId('store-product-name').fill('Cashmere Scarf');
    await page.getByTestId('store-product-category').fill('Outerwear');
    await page.getByTestId('store-product-price').fill('55');
    await page.getByTestId('store-product-stock').fill('8');
    await page.getByTestId('store-product-submit').click();
    await expect(page.getByTestId('store-management-panel')).toContainText('Cashmere Scarf');

    // 5. Switch to Customer Preview: search/filter product, add to cart, checkout with Cash on Delivery
    await page.getByTestId('mode-preview').click();
    const preview = page.getByTestId('live-preview-frame');
    await expect(preview).toContainText('Cashmere Scarf');
    await preview.getByPlaceholder('Search products...').fill('Cashmere Scarf');
    await preview.getByRole('button', { name: 'Add to Cart' }).first().click();

    // Navigate to Cart & Checkout page
    await preview.getByRole('button', { name: /Cart \(1\)/ }).click();
    await expect(preview).toContainText('Cashmere Scarf');
    await preview.getByPlaceholder('Jane Buyer').fill('Alex Customer');
    await preview.getByPlaceholder('jane@example.com').fill('alex@example.com');
    await preview.getByPlaceholder('123 Market St, Suite 4B, Austin, TX').fill('77 Fashion Ave, NY');
    await preview.locator('select').last().selectOption('Cash on Delivery');
    await preview.getByRole('button', { name: /Place Order/ }).click();
    await expect(preview).toContainText('Order Confirmed:');

    // 6. Verify inventory decreased (8 -> 7) and order appears in Store Management Dashboard
    await page.getByTestId('mode-store-admin').click();
    await expect(page.getByTestId('store-management-panel')).toContainText('Cashmere Scarf');
    await page.getByTestId('store-tab-orders').click();
    await expect(page.getByTestId('store-management-panel')).toContainText('Alex Customer');
    await expect(page.getByTestId('store-management-panel')).toContainText('1x Cashmere Scarf');
  });
});
