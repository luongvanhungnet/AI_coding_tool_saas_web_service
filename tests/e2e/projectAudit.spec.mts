import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { MAX_AI_PROMPT_LENGTH, ProjectAuditResultSchema, type Project } from '@templateforge/core';
import { createProjectFromCompleteTemplate } from '@templateforge/templates';
import { createServer } from '../../apps/server/src/app.js';

test('shows three failed repair attempts and leaves the Studio project intact', async ({ page }) => {
  await page.route('**/api/ai/audit', async route => {
    const input = route.request().postDataJSON();
    expect(input).toMatchObject({ goal: 'Show a verified banner', scenario: 'web', expectedText: 'Ready to sell' });
    const verification = { status: 'failed', checks: ['Generated Vite production build passed.'], error: 'Expected text was missing.' };
    await route.fulfill({ json: {
      status: 'failed',
      inventory: { pages: [{ name: 'Dashboard', templates: ['layout.header'] }], collections: ['Expenses'], features: [] },
      baseline: verification,
      attempts: [1, 2, 3].map(number => ({ number, assessment: 'Proposed a banner', missing: [], changes: [], verification })),
      error: 'The project could not be verified after 3 attempts.',
    } });
  });

  await page.route('**/api/ai/config', route => route.fulfill({ status: 503 }));
  await page.route('**/api/ai/history', route => route.fulfill({ status: 503 }));
  await page.goto('/');
  await page.getByTestId('ai-toggle-btn').click();
  await page.getByText('Project audit', { exact: true }).click();
  await page.getByLabel('Project goal').fill('Show a verified banner');
  await page.getByLabel('Expected text on the opening page').fill('Ready to sell');
  await page.getByRole('button', { name: 'Check & repair' }).click();

  const report = page.getByTestId('project-audit-report');
  await expect(report).toContainText('The project could not be verified after 3 attempts.');
  await expect(report).toContainText('Attempt 3 of 3');
  await expect(report).toContainText('Expected text was missing.');
  await expect(report.getByRole('button', { name: 'Apply tested changes' })).toHaveCount(0);
  await expect(page.getByTestId('design-canvas-frame')).not.toContainText('Ready to sell');
});

test('tests a DeepSeek repair on a real COD order in the generated store', async () => {
  const project = createProjectFromCompleteTemplate('project.clothing_store');
  const expectedText = 'Ready for COD orders';
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tf-audit-e2e-'));
  const { app } = await createServer({
    dataDir,
    envApiKey: 'sk-audit-test-key',
    fetchImpl: async (_url, init) => {
      const request = JSON.parse(String(init?.body));
      expect(request.messages[1].content).toContain('Checking expected text on the opening page');
      return Response.json({ choices: [{ message: { content: JSON.stringify({
        summary: 'Updated the storefront headline',
        commands: [{ operation: 'UPDATE_PROPERTY', componentId: 'ec_hero', property: 'headline', value: expectedText }],
      }) } }] });
    },
  });

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/ai/audit',
      payload: { project, goal: 'Accept COD orders and show a storefront headline', scenario: 'cod', expectedText },
    });

    expect(response.statusCode).toBe(200);
    const result = ProjectAuditResultSchema.parse(response.json());
    expect(result, JSON.stringify(result.attempts)).toMatchObject({
      status: 'verified',
      baseline: { status: 'failed' },
      attempts: [{ verification: { status: 'passed', checks: expect.arrayContaining([
        'Generated Vite production build passed.',
        'Standalone app rendered in Chromium.',
        'The expected text appeared on the opening page.',
        'COD order persisted and stock decreased by one.',
      ]) } }],
    });
  } finally {
    await app.close();
    await fs.rm(dataDir, { force: true, recursive: true });
  }
});

test('applies the exact tested draft only when the user accepts it', async ({ page }) => {
  await page.route('**/api/ai/audit', async route => {
    const { project } = route.request().postDataJSON() as { project: Project };
    const hero = Object.values(project.pages[0].components).find(
      component => component.templateId === 'ecom.hero_banner',
    );
    if (!hero) throw new Error('The Clothing Store starter is missing its hero.');
    hero.props.headline = 'Verified storefront';
    const verification = { status: 'passed', checks: ['The expected text appeared on the opening page.'] };
    await route.fulfill({ json: {
      status: 'verified',
      inventory: { pages: [], collections: [], features: [] },
      attempts: [{ number: 1, assessment: 'Updated the hero', missing: [], changes: ['Updated homepage headline'], verification }],
      candidate: project,
    } });
  });

  await page.route('**/api/ai/config', route => route.fulfill({ status: 503 }));
  await page.route('**/api/ai/history', route => route.fulfill({ status: 503 }));
  await page.goto('/');
  await page.getByTestId('new-project-btn').click();
  await page.getByTestId('starter-project.clothing_store').click();
  await page.getByTestId('confirm-create-project').click();
  await expect(page.getByTestId('design-canvas-frame')).toContainText('Merino Wool Overcoat');

  await page.getByTestId('ai-toggle-btn').click();
  await page.getByText('Project audit', { exact: true }).click();
  await page.getByLabel('Project goal').fill('Update headline');
  await page.getByLabel('Expected text on the opening page').fill('Verified storefront');
  await page.getByRole('button', { name: 'Check & repair' }).click();

  const canvas = page.getByTestId('design-canvas-frame');
  await expect(page.getByTestId('project-audit-report')).toContainText('Selected checks passed.');
  await expect(canvas).not.toContainText('Verified storefront');
  await page.getByRole('button', { name: 'Apply tested changes' }).click();
  await expect(canvas).toContainText('Verified storefront');
  await expect(page.getByTestId('studio-notice')).toContainText('Applied and saved');
  await page.reload();
  await expect(canvas).toContainText('Verified storefront');
});

for (const mode of ['audit', 'chat'] as const) {
  test(`submits a long project specification from ${mode} without truncation`, async ({ page }) => {
    const goal = [
      '# iPad store project specification',
      ...Array.from({ length: 110 }, (_, index) =>
        'Requirement ' + (index + 1) + ': Show products, select an in-stock SKU, and verify that COD checkout saves the order and updates inventory.'),
      'End of specification.',
    ].join('\n');
    const endpoint = mode === 'audit' ? '/api/ai/audit' : '/api/ai/generate';
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tf-long-instruction-'));
    let forwardedInstruction: string | undefined;
    const { app } = await createServer({
      dataDir,
      envApiKey: 'sk-audit-test-key',
      auditVerifier: async () => ({ status: 'passed', checks: ['Standalone app rendered in Chromium.'] }),
      fetchImpl: async (_url, init) => {
        const request = JSON.parse(String(init?.body));
        forwardedInstruction = JSON.parse(request.messages[1].content).instruction;
        return Response.json({ choices: [{ message: { content: JSON.stringify({
          summary: 'Reviewed the full specification.',
          commands: [],
        }) } }] });
      },
    });

    try {
      await page.route('**/api/ai/config', route => route.fulfill({ status: 503 }));
      await page.route('**/api/ai/history', route => route.fulfill({ status: 503 }));
      await page.route('**' + endpoint, async route => {
        const result = await app.inject({
          method: 'POST',
          url: endpoint,
          payload: route.request().postDataJSON(),
        });
        await route.fulfill({ status: result.statusCode, contentType: 'application/json', body: result.body });
      });
      await page.goto('/');
      await page.getByTestId('ai-toggle-btn').click();
      if (mode === 'audit') await page.getByText('Project audit', { exact: true }).click();

      const editor = mode === 'audit'
        ? page.getByRole('textbox', { name: 'Project goal', exact: true })
        : page.getByTestId('ai-prompt-input');
      const submit = mode === 'audit'
        ? page.getByRole('button', { name: 'Check & repair' })
        : page.getByTestId('ai-send-btn');
      const result = page.getByTestId(mode === 'audit' ? 'project-audit-report' : 'ai-preview-card');

      await expect(editor).toBeVisible();
      await editor.fill(goal);
      expect((await editor.inputValue()) === goal, 'The editor must preserve the entire multiline specification.').toBe(true);
      await submit.click();
      await expect(result).toContainText('Reviewed the full specification.');
      expect(forwardedInstruction).toBe(goal);

      const overLimitGoal = 'x'.repeat(MAX_AI_PROMPT_LENGTH + 1);
      await editor.fill(overLimitGoal);
      expect((await editor.inputValue()).length).toBe(overLimitGoal.length);
      await expect(editor).toHaveAttribute('aria-invalid', 'true');
      await expect(submit).toBeDisabled();
    } finally {
      await app.close();
      await fs.rm(dataDir, { force: true, recursive: true });
    }
  });
}
