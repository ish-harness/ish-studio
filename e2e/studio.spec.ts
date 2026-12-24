import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import { heading, loadStarter, signIn } from './helpers';

test.describe('ISH Studio end-to-end', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test('connect screen rejects an empty key and accepts a valid one', async ({ page }) => {
    await signIn(page, '');
    await page.goto('/#/traces');
    await expect(page.getByRole('heading', { name: 'Connect to ish-server' })).toBeVisible();
    const connect = page.getByRole('button', { name: 'Connect' });
    await expect(connect).toBeDisabled();
    await page.getByPlaceholder('ish_...').fill('e2e-key');
    await connect.click();
    await heading(page, 'Traces & Threads');
    await expect(page.getByRole('navigation').first()).toBeVisible();
  });

  test('starter content is loaded from the command palette across pages', async ({ page }) => {
    await loadStarter(page);

    await page.goto('/#/datasets?dataset=ds_support_qa');
    await expect(page.getByText('Support QA golden set').first()).toBeVisible();
    await expect(page.getByText('Why was I charged $19 today?')).toBeVisible();

    await page.goto('/#/prompts?prompt=prompt_support_reply');
    await heading(page, 'Prompts');
    await expect(page.getByText('support-reply', { exact: true }).first()).toBeVisible();

    await page.goto('/#/evaluators');
    await expect(page.getByText('Correctness (LLM judge)')).toBeVisible();
    await expect(page.getByText('Tone guard (code)')).toBeVisible();

    await page.goto('/#/dashboards?dashboard=dash_support_ops');
    await expect(page.getByRole('heading', { name: 'Support operations' })).toBeVisible();
  });

  test('traces: query chips filter rows and the keyboard opens the inspector', async ({ page }) => {
    await page.goto('/#/traces');
    await heading(page, 'Traces & Threads');
    await expect(page.locator('table tbody tr').first()).toBeVisible();

    await page.getByRole('button', { name: 'Errors', exact: true }).click();
    const search = page.getByRole('textbox').first();
    await expect(search).toHaveValue('status:error');
    await expect
      .poll(async () => {
        const texts = await page.locator('table tbody tr').allInnerTexts();
        return texts.length > 0 && texts.every((text) => !/completed/i.test(text) && /(error|failed)/i.test(text));
      })
      .toBe(true);

    await page.goto('/#/traces');
    await expect(page.locator('table tbody tr').first()).toBeVisible();
    await page.keyboard.press('j');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('tab', { name: 'Timeline' })).toBeVisible();
    await dialog.getByRole('tab', { name: 'JSON', exact: true }).click();
    await expect(dialog.getByText('Full trace JSON')).toBeVisible();
    await dialog.getByText('Show full trace object').click();
    await expect(dialog.getByText('trace_id').filter({ visible: true }).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('hash deep links survive a page reload', async ({ page }) => {
    await loadStarter(page);

    await page.goto('/#/prompts?prompt=prompt_support_reply');
    await heading(page, 'Prompts');
    await expect(page.getByText('support-reply', { exact: true }).first()).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await heading(page, 'Prompts');
    await expect(page.getByText('support-reply', { exact: true }).first()).toBeVisible();

    await page.goto('/#/playground');
    await heading(page, 'Playground');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await heading(page, 'Playground');
    await expect(page).toHaveURL(/#\/playground/);
  });

  test('command palette navigates with the keyboard', async ({ page }) => {
    await page.goto('/#/traces');
    await heading(page, 'Traces & Threads');
    await page.keyboard.press('Control+k');
    const input = page.getByRole('combobox', { name: 'Search commands' });
    await input.fill('Annotation Queues');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/queues/);
    await heading(page, 'Annotation Queues');
  });

  test('playground streams a reply and records a trace', async ({ page }) => {
    await page.goto('/#/playground');
    await heading(page, 'Playground');
    const composer = page.getByPlaceholder('Ask anything, or describe the task you want the agent to handle…');
    await composer.fill('Summarize the telemetry in this workspace.');
    await page.getByRole('button', { name: /Run agent/ }).click();
    await expect(page.getByText(/Trace recorded/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Here is the telemetry available in this workspace:').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Inspect trace/ })).toBeVisible();

    await page.goto('/#/traces');
    await expect(page.locator('table tbody tr').first()).toContainText('studio-chat');
  });

  test('prompts: history diff restores an earlier version as a new commit', async ({ page }) => {
    await loadStarter(page);
    await page.goto('/#/prompts?prompt=prompt_support_reply');
    await heading(page, 'Prompts');
    await expect(page.getByText('support-reply', { exact: true }).first()).toBeVisible();
    await page.getByRole('tab', { name: /History/ }).click();
    await expect(page.getByRole('heading', { name: /v3 → current draft/ })).toBeVisible();
    await page.getByRole('button', { name: /Restore v3/ }).click();
    await expect(page.getByText('Restore v3?')).toBeVisible();
    await page.getByRole('button', { name: 'Restore as v4' }).click();
    await expect(page.getByText('Restored v3 as v4')).toBeVisible();
    await expect(page.getByRole('heading', { name: /v4 → current draft/ })).toBeVisible();
  });

  test('datasets: a new example is saved and listed', async ({ page }) => {
    await loadStarter(page);
    await page.goto('/#/datasets?dataset=ds_support_qa');
    await heading(page, 'Datasets');
    await expect(page.getByRole('heading', { name: 'Support QA golden set' })).toBeVisible();
    await page.getByRole('button', { name: 'Add example' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    // Fill the JSON input editor and save.
    const editor = dialog.locator('.cm-content').first();
    await editor.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('{"input": "E2E: can I change my delivery address?"}');
    await dialog.getByRole('button', { name: 'Add example' }).click();
    await expect(page.getByText('Example added', { exact: true })).toBeVisible();
    await expect(page.getByText('E2E: can I change my delivery address?')).toBeVisible();
  });

  test('evaluators: code evaluator test runner returns a result', async ({ page }) => {
    await loadStarter(page);
    await page.goto('/#/evaluators');
    await heading(page, 'Evaluators');
    await page.getByPlaceholder('Search evaluators').fill('Tone guard');
    await expect(page.getByRole('heading', { name: 'Tone guard (code)', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Duplicate' })).toHaveCount(1);
    await page.getByRole('button', { name: 'Edit' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Test runner')).toBeVisible();
    await dialog.getByLabel('Sample output').fill('I am sorry, we have started a replacement for your order.');
    await dialog.getByRole('button', { name: 'Run test' }).click();
    await expect(dialog.getByText('No discouraged phrases found').first()).toBeVisible({ timeout: 10_000 });
    await expect(dialog.getByText('Pass', { exact: true }).first()).toBeVisible();
  });

  test('experiments: compare view filters rows and highlights differences', async ({ page }) => {
    await loadStarter(page);
    await page.goto('/#/experiments?tab=compare&compare=exp_baseline,exp_candidate');
    await expect(page.getByRole('heading', { name: 'Row-by-row comparison' })).toBeVisible();
    await expect(page.getByText('Baseline — support-reply v2').first()).toBeVisible();
    await expect(page.getByText('Candidate — support-reply v3').first()).toBeVisible();

    const improvements = page.getByRole('tab', { name: /Improvements \(2\)/ });
    await improvements.click();
    await expect(page.getByText('2 of 3 rows').first()).toBeVisible();

    await page.getByRole('tab', { name: /Regressions \(0\)/ }).click();
    await expect(page.getByText('0 of 3 rows').first()).toBeVisible();
    await page.getByRole('tab', { name: /All rows \(3\)/ }).click();
    await expect(page.getByRole('switch', { name: 'Highlight output differences' })).toBeChecked();
  });

  test('annotation queues: a review scores, comments and advances', async ({ page }) => {
    await loadStarter(page);
    await page.goto('/#/queues?queue=q_support_qa');
    await heading(page, 'Annotation Queues');
    await page.getByRole('button', { name: 'Start review' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(/Pending item 1 of \d+/)).toBeVisible();
    await expect(dialog.getByText(/0 of 5 completed/)).toBeVisible();

    await dialog.getByRole('button', { name: '4', exact: true }).click();
    await dialog.getByRole('button', { name: 'empathetic', exact: true }).click();
    await dialog.getByRole('button', { name: 'Pass', exact: true }).click();
    await dialog.getByLabel('Score comment').fill('Clear answer with a concrete next step.');
    await dialog.getByRole('button', { name: 'Submit review' }).click();

    // The reviewer advances to the next pending item and the progress counter moves.
    await expect(dialog.getByText(/1 of 5 completed/)).toBeVisible();
    await expect(dialog.getByText(/Pending item \d+ of \d+/)).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Submit review' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('insights: analysis groups traces into clusters', async ({ page }) => {
    await loadStarter(page);
    await page.goto('/#/insights');
    await heading(page, 'Insights');
    await page.getByRole('button', { name: /Analyze traces/ }).first().click();
    await expect(page.getByText(/Insight report created|Report created with local clustering/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Insight report', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Billing and duplicate charges').first()).toBeVisible();
    await expect(page.getByText(/4 clusters/).first()).toBeVisible();
  });

  test('approvals: a reviewer note is required before a decision', async ({ page }) => {
    await page.goto('/#/approvals?approval=apr_2b8e44');
    await heading(page, 'Approvals');
    const approve = page.getByRole('button', { name: 'Approve', exact: true });
    await expect(approve).toBeVisible();
    const isPending = await page.getByText('Add a reviewer note to enable Approve and Reject.').isVisible();
    if (!isPending) {
      test.info().annotations.push({ type: 'note', description: 'No pending approval left on this server instance.' });
      return;
    }
    await expect(approve).toBeDisabled();
    await page.getByLabel('Reviewer note').fill('Checked the request against the refund policy.');
    await expect(approve).toBeEnabled();
    await page.getByLabel('Reviewer note').fill('');
    await expect(approve).toBeDisabled();
  });

  test('automations: toggling a rule persists across reloads', async ({ page }) => {
    await loadStarter(page);
    await page.goto('/#/automations');
    await heading(page, 'Automation Rules');
    const toggle = page.getByRole('switch').first();
    await expect(toggle).toBeVisible();
    const before = await toggle.getAttribute('aria-checked');
    await toggle.click();
    await expect(toggle).not.toHaveAttribute('aria-checked', before ?? 'true');
    const after = await toggle.getAttribute('aria-checked');
    await page.reload();
    await expect(page.getByRole('switch').first()).toHaveAttribute('aria-checked', after ?? 'false');
  });

  test('command palette exports and imports Studio data as JSON', async ({ page }) => {
    await loadStarter(page);

    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search commands' }).fill('Export Studio data');
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('option', { name: /Export Studio data/ }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^ish-studio-export-\d{4}-\d{2}-\d{2}\.json$/);
    const filePath = await download.path();
    expect(filePath).toBeTruthy();
    const exported = JSON.parse(fs.readFileSync(filePath as string, 'utf8'));
    expect(exported.format).toBe('ish-studio-export');
    expect(exported.stores.datasets.length).toBeGreaterThan(0);

    // Add a dataset row to the export and import it back through the file picker.
    const now = Date.now();
    exported.stores.datasets.push({
      id: 'ds_e2e_import',
      name: 'Imported E2E set',
      description: 'Round-trip import from a Studio export',
      kind: 'kv',
      splits: ['test'],
      createdAt: now,
      updatedAt: now,
    });
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search commands' }).fill('Import Studio data');
    const chooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('option', { name: /Import Studio data/ }).click();
    const chooser = await chooserPromise;
    await chooser.setFiles({
      name: 'ish-studio-export.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(exported)),
    });
    await expect(page.getByText(/Imported \d+ items?/)).toBeVisible();

    await page.goto('/#/datasets?dataset=ds_e2e_import');
    await expect(page.getByRole('heading', { name: 'Imported E2E set' })).toBeVisible();
  });

  test('theme preference toggles to dark and persists', async ({ page }) => {
    await page.goto('/#/traces');
    await heading(page, 'Traces & Threads');
    await page.getByRole('button', { name: 'Toggle color theme' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.getByRole('button', { name: 'Toggle color theme' }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
  });

  test('signing out returns to the connect screen', async ({ page }) => {
    await page.goto('/#/analytics');
    await heading(page, 'Analytics');
    await page.getByRole('banner').getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { name: 'Connect to ish-server' })).toBeVisible();
  });
});
