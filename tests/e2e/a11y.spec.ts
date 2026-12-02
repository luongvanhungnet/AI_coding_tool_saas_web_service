import { expect, Locator, Page, test } from '@playwright/test';

interface ViewPortSpec {
  name: string;
  width: number;
  height: number;
}

const VIEWPORTS: ViewPortSpec[] = [
  { name: 'Desktop (1440x900)', width: 1440, height: 900 },
  { name: 'Mobile (390x844)', width: 390, height: 844 },
];

async function stubAiRoutes(page: Page) {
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
}

/**
 * Asserts every visible, exposed button and link has a non-empty accessible name.
 *
 * Uses role locators (which exclude `hidden`, `display:none` and `aria-hidden` subtrees)
 * together with Playwright's native `toHaveAccessibleName()`, so names are computed by the
 * browser's accessibility engine and hidden text cannot satisfy the check.
 * Native <button> elements without any text content (icon-only) must also carry an explicit label attribute.
 */
async function expectNoUnnamedControls(page: Page, context: string) {
  for (const role of ['button', 'link'] as const) {
    const controls = page.getByRole(role);
    const count = await controls.count();
    for (let i = 0; i < count; i += 1) {
      const control = controls.nth(i);
      const description = await control.evaluate((el) => el.outerHTML.slice(0, 160));
      await expect(control, `${context}: ${role} without accessible name: ${description}`).toHaveAccessibleName(/\S/, {
        timeout: 2000,
      });

      if (role === 'button') {
        const iconOnlyWithoutLabel = await control.evaluate(
          (el) =>
            el.tagName === 'BUTTON' &&
            !(el.textContent ?? '').trim() &&
            !el.getAttribute('aria-label')?.trim() &&
            !el.getAttribute('aria-labelledby')?.trim(),
        );
        expect(iconOnlyWithoutLabel, `${context}: icon-only button missing explicit aria-label: ${description}`).toBe(false);
      }
    }
  }
}

async function tabUntilFocused(page: Page, target: Locator, maxSteps = 45) {
  await expect(target).toBeVisible();
  for (let i = 0; i < maxSteps; i += 1) {
    const isFocused = await target.evaluate((el) => document.activeElement === el);
    if (isFocused) return;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

async function findInfiniteAnimations(page: Page) {
  return page.evaluate(() => {
    const offenders: Array<{ source: string; detail: string }> = [];

    for (const anim of document.getAnimations()) {
      const timing = anim.effect?.getComputedTiming();
      if (anim.playState === 'running' && timing?.iterations === Infinity) {
        const target = (anim.effect as KeyframeEffect | null)?.target as HTMLElement | null;
        offenders.push({
          source: 'WebAnimations',
          detail: target ? `${target.tagName}.${target.className}` : 'unknown',
        });
      }
    }

    for (const el of Array.from(document.querySelectorAll<HTMLElement>('*'))) {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (
        style.animationName &&
        style.animationName !== 'none' &&
        style.animationIterationCount.split(',').some((c) => c.trim() === 'infinite') &&
        style.animationPlayState !== 'paused'
      ) {
        offenders.push({
          source: 'ComputedStyle',
          detail: `${el.tagName}.${el.className} (${style.animationName})`,
        });
      }
    }

    return offenders;
  });
}

for (const vp of VIEWPORTS) {
  test.describe(`Studio Accessibility & Keyboard Navigation — ${vp.name}`, () => {
    test.beforeEach(async ({ page }) => {
      await stubAiRoutes(page);
      await page.setViewportSize({ width: vp.width, height: vp.height });
    });

    test('has zero <button> or <a> elements with empty accessible names across primary views and dialogs', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(page.getByTestId('design-canvas-frame')).toBeVisible();

      // Check Design view (and select a component so RightInspector controls are audited)
      const firstNode = page.locator('[data-testid^="canvas-node-"]').first();
      if ((await firstNode.count()) > 0) {
        await firstNode.click();
      }
      await expectNoUnnamedControls(page, 'Design view violations');

      // On mobile viewport, also audit mobile slide-up drawers (Templates & Inspector)
      if (vp.width < 768) {
        for (const triggerId of ['mobile-open-templates', 'mobile-open-inspector'] as const) {
          const trigger = page.getByTestId(triggerId);
          await trigger.click();
          const sheetDialog = page.getByRole('dialog');
          await expect(sheetDialog).toBeVisible();
          await expect(sheetDialog).toHaveAttribute('aria-modal', 'true');
          await expectNoUnnamedControls(page, `${triggerId} sheet violations`);
          await page.keyboard.press('Escape');
          await expect(sheetDialog).toBeHidden();
          await expect(trigger).toBeFocused();
        }
      }

      // Check AI Assistant drawer
      await page.getByTestId('ai-toggle-btn').click();
      await expect(page.getByTestId('ai-assistant-panel')).toBeVisible();
      await expectNoUnnamedControls(page, 'AI drawer violations');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('ai-assistant-panel')).toBeHidden();

      // Check New Project modal
      await page.getByTestId('new-project-btn').click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoUnnamedControls(page, 'New Project modal violations');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();

      // Check Settings modal
      await page.getByTestId('settings-btn').click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoUnnamedControls(page, 'Settings modal violations');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();

      // Check Preview, Store Management, Commands, Data, and Publish views
      const tabs: Array<{ testId: string; readySelector: string }> = [
        { testId: 'mode-preview', readySelector: '[data-testid="live-preview-frame"]' },
        { testId: 'mode-store-admin', readySelector: '[data-testid="store-management-panel"]' },
        { testId: 'mode-commands', readySelector: '[data-testid="command-script-textarea"]' },
        { testId: 'mode-data', readySelector: 'text=Collections' },
        { testId: 'mode-publish', readySelector: 'text=Local Build & Hosting Agent' },
      ];

      for (const tab of tabs) {
        await page.getByTestId(tab.testId).click();
        await expect(page.locator(tab.readySelector).first()).toBeVisible();
        await expectNoUnnamedControls(page, `${tab.testId} view violations`,);
      }
    });

    test('supports keyboard-only Tab/Enter/Escape for AI drawer, modals, focus restoration, and primary tab switching', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(page.getByTestId('design-canvas-frame')).toBeVisible();

      // 1. Tab to AI toggle button, press Enter to open dialog, Escape to close & restore focus
      const aiToggle = page.getByTestId('ai-toggle-btn');
      await tabUntilFocused(page, aiToggle);
      await page.keyboard.press('Enter');

      const aiDialog = page.getByRole('dialog', { name: /DeepSeek AI Assistant|AI/i });
      await expect(aiDialog).toBeVisible();
      await expect(aiDialog).toHaveAttribute('aria-modal', 'true');
      await expect(page.getByTestId('ai-assistant-panel')).toBeVisible();

      await page.keyboard.press('Escape');
      await expect(page.getByTestId('ai-assistant-panel')).toBeHidden();
      await expect(aiToggle).toBeFocused();

      // 2. Tab to New Project button, open modal with Enter, assert role=dialog + aria-modal, Escape restores focus
      const newProjectBtn = page.getByTestId('new-project-btn');
      await tabUntilFocused(page, newProjectBtn);
      await page.keyboard.press('Enter');

      const newProjectDialog = page.getByRole('dialog', { name: /Create New Project/i });
      await expect(newProjectDialog).toBeVisible();
      await expect(newProjectDialog).toHaveAttribute('aria-modal', 'true');

      await page.keyboard.press('Escape');
      await expect(newProjectDialog).toBeHidden();
      await expect(newProjectBtn).toBeFocused();

      // 3. Keyboard Tab + Enter switches primary tabs: Design -> Preview -> Commands -> Data -> Publish -> Design
      const tabFlow: Array<{ testId: string; assertVisible: () => Locator }> = [
        { testId: 'mode-preview', assertVisible: () => page.getByTestId('live-preview-frame') },
        { testId: 'mode-commands', assertVisible: () => page.getByTestId('command-script-textarea') },
        { testId: 'mode-data', assertVisible: () => page.getByText('Collections', { exact: true }) },
        {
          testId: 'mode-publish',
          assertVisible: () => page.getByText('Local Build & Hosting Agent'),
        },
        { testId: 'mode-design', assertVisible: () => page.getByTestId('design-canvas-frame') },
      ];

      for (const step of tabFlow) {
        // Reset focus near toolbar start when cycling backwards to Design
        if (step.testId === 'mode-design') {
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await page.locator('header').evaluate((el) => {
            el.setAttribute('tabindex', '-1');
            el.focus();
            el.removeAttribute('tabindex');
          });
        }
        const tabBtn = page.getByTestId(step.testId);
        await tabUntilFocused(page, tabBtn);
        await page.keyboard.press('Enter');
        await expect(step.assertVisible()).toBeVisible();
      }
    });

    test('respects prefers-reduced-motion: reduce with zero blocking infinite animations and intact interactivity', async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/');
      await expect(page.getByTestId('design-canvas-frame')).toBeVisible();

      const reducedMotionMatches = await page.evaluate(
        () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      );
      expect(reducedMotionMatches).toBe(true);

      // Check Design mode has zero running infinite animations
      expect(await findInfiniteAnimations(page), 'Design view infinite animations').toEqual([]);

      // Switch to Live Preview (which includes the live status dot) and verify zero infinite animations
      await page.getByTestId('mode-preview').click();
      const previewFrame = page.getByTestId('live-preview-frame');
      await expect(previewFrame).toBeVisible();
      expect(await findInfiniteAnimations(page), 'Preview view infinite animations').toEqual([]);

      // Verify interactivity remains intact under reduced motion
      await expect(previewFrame).toContainText('$123.25');
      await previewFrame.getByPlaceholder('Expense title').fill('Reduced Motion Coffee');
      await previewFrame.getByPlaceholder('Amount').fill('12');
      await previewFrame.getByRole('button', { name: 'Add Expense' }).click();
      await expect(previewFrame).toContainText('Reduced Motion Coffee');
      await expect(previewFrame).toContainText('$135.25');
    });
  });
}
