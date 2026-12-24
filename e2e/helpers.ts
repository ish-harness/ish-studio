import { expect, type Page } from '@playwright/test';

/** Store an API key and a light theme before the app boots. */
export async function signIn(page: Page, key = 'e2e-key'): Promise<void> {
  await page.addInitScript((apiKey) => {
    try {
      if (apiKey) sessionStorage.setItem('ish.apiKey', apiKey);
      else sessionStorage.removeItem('ish.apiKey');
      // Default to the light theme but keep a choice made by the test (for example dark).
      if (!localStorage.getItem('ish.theme')) localStorage.setItem('ish.theme', 'light');
    } catch {
      // storage may be blocked
    }
  }, key);
}

/** Load the starter Studio-owned resources through the command palette. */
export async function loadStarter(page: Page): Promise<void> {
  await page.goto('/#/traces');
  await expect(page.getByRole('heading', { level: 1, name: 'Traces & Threads' })).toBeVisible();
  await page.keyboard.press('Control+k');
  const input = page.getByRole('combobox', { name: 'Search commands' });
  await expect(input).toBeVisible();
  await input.fill('Load starter content');
  await page.getByRole('option', { name: /Load starter content/ }).click();
  await expect(page.getByText('Starter content loaded', { exact: true })).toBeVisible();
}

export async function heading(page: Page, name: string): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}
