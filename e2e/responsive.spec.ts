import { expect, test } from '@playwright/test';
import { heading, loadStarter, signIn } from './helpers';

const ROUTES: [path: string, title: string][] = [
  ['/traces', 'Traces & Threads'],
  ['/analytics', 'Analytics'],
  ['/dashboards', 'Dashboards'],
  ['/insights', 'Insights'],
  ['/alerts', 'Alerts'],
  ['/datasets', 'Datasets'],
  ['/experiments', 'Experiments'],
  ['/evaluators', 'Evaluators'],
  ['/queues', 'Annotation Queues'],
  ['/prompts', 'Prompts'],
  ['/playground', 'Playground'],
  ['/models', 'Model Configs'],
  ['/sessions', 'Sessions'],
  ['/workflows', 'Workflows'],
  ['/approvals', 'Approvals'],
  ['/side-effects', 'Side Effects'],
  ['/checkpoints', 'Checkpoints'],
  ['/blackboard', 'Blackboard'],
  ['/skills', 'Skills'],
  ['/automations', 'Automation Rules'],
  ['/keys', 'API Keys'],
  ['/audit', 'Audit Logs'],
  ['/quotas', 'Quotas & Masking'],
];

test.describe('Responsive layout', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test('every route renders without horizontal overflow or console errors', async ({ page }, testInfo) => {
    const problems: string[] = [];
    page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') problems.push(`console: ${msg.text()}`);
    });

    await loadStarter(page);

    for (const [path, title] of ROUTES) {
      problems.length = 0;
      await page.goto(`/#${path}`, { waitUntil: 'domcontentloaded' });
      await heading(page, title);
      await page.waitForTimeout(250);

      const overflow = await page.evaluate(() => ({
        doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        body: document.body.scrollWidth - document.body.clientWidth,
      }));
      const width = testInfo.project.use.viewport?.width ?? 0;
      const details = `${path} at ${width}px: doc overflow ${overflow.doc}px, body overflow ${overflow.body}px`;
      expect(overflow.doc, details).toBeLessThanOrEqual(1);
      expect(overflow.body, details).toBeLessThanOrEqual(1);
      expect(problems, `${path} reported errors: ${problems.join(' | ')}`).toEqual([]);
    }
  });

  test('navigation adapts to the viewport', async ({ page }, testInfo) => {
    const isMobile = testInfo.project.name === 'mobile';
    await page.goto('/#/traces');
    await heading(page, 'Traces & Threads');

    if (isMobile) {
      await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible();
      await page.getByRole('button', { name: 'Open navigation' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.getByRole('link', { name: /Annotation Queues/ }).click();
      await expect(page).toHaveURL(/#\/queues/);
      await heading(page, 'Annotation Queues');
    } else {
      const nav = page.getByRole('navigation').first();
      await expect(nav).toBeVisible();
      await nav.getByRole('link', { name: /Annotation Queues/ }).click();
      await expect(page).toHaveURL(/#\/queues/);
      await heading(page, 'Annotation Queues');
    }
  });

  test('trace results use cards on mobile and the table on larger screens', async ({ page }, testInfo) => {
    await page.goto('/#/traces');
    await heading(page, 'Traces & Threads');
    if (testInfo.project.name === 'mobile') {
      await expect(page.locator('main table')).toBeHidden();
      await expect(page.locator('main button').filter({ hasText: 'tokens' }).first()).toBeVisible();
    } else {
      await expect(page.locator('main table')).toBeVisible();
      await expect(page.locator('main button').filter({ hasText: 'tokens' }).first()).toBeHidden();
    }
  });

  test('command palette opens from the keyboard', async ({ page }) => {
    await page.goto('/#/traces');
    await heading(page, 'Traces & Threads');
    await page.keyboard.press('Control+k');
    const input = page.getByRole('combobox', { name: 'Search commands' });
    await expect(input).toBeVisible();
    await input.fill('Dashboards');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/dashboards/);
    await heading(page, 'Dashboards');
  });

  test('theme toggle works and persists', async ({ page }) => {
    await page.goto('/#/traces');
    await heading(page, 'Traces & Threads');
    await page.getByRole('button', { name: 'Toggle color theme' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);
  });
});
