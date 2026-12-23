// Capture Studio screenshots for review. Requires the mock API + preview server:
//   node tools/mock-server.mjs &
//   npm run build && npx vite preview --host 0.0.0.0 --port 3000 &
//   node tools/screenshots.mjs
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const OUT = 'screenshots/v2';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();

async function newPage(viewport, { key = 'demo-key', theme = 'light' } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await context.addInitScript(
    ({ key, theme }) => {
      try {
        if (key) sessionStorage.setItem('ish.apiKey', key);
        localStorage.setItem('ish.theme', theme);
      } catch {}
    },
    { key, theme },
  );
  const page = await context.newPage();
  page.on('pageerror', (err) => console.log('  [pageerror]', err.message.slice(0, 200)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log('  [console]', msg.text().slice(0, 200));
  });
  return page;
}

const shot = async (page, name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('saved', name);
};

const goto = async (page, path, wait = 1000) => {
  await page.goto(`${BASE}/#${path}`, { waitUntil: 'networkidle', timeout: 30000 }).catch((err) => console.log('  goto issue', path, err.message.slice(0, 80)));
  await page.waitForTimeout(wait);
};

async function seed(page) {
  await goto(page, '/traces', 900);
  await page.keyboard.press('Control+K');
  await page.waitForTimeout(350);
  await page.keyboard.type('Load starter content');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
}

/* 0. Connect screen (no key) */
{
  const page = await newPage({ width: 1440, height: 900 }, { key: '' });
  await goto(page, '/traces', 600);
  await shot(page, 'connect');
  await page.context().close();
}

/* Desktop light */
const page = await newPage({ width: 1440, height: 900 });
await seed(page);

await goto(page, '/traces', 1200);
await shot(page, 'traces');

// Trace inspector drawer
try {
  const firstRow = page.locator('table tbody tr').first();
  await firstRow.click();
  await page.waitForTimeout(1200);
  await shot(page, 'trace-inspector');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
} catch (err) {
  console.log('trace inspector issue', err.message.slice(0, 120));
}

await goto(page, '/analytics', 1400);
await shot(page, 'analytics');

await goto(page, '/dashboards?dashboard=dash_support_ops&range=7d', 1600);
await shot(page, 'dashboards');

await goto(page, '/playground', 800);
try {
  await page.getByPlaceholder('Ask anything, or describe the task you want the agent to handle…').fill('Summarize the run telemetry available in this local Studio.');
  await page.getByRole('button', { name: /Run agent/ }).click();
  await page.waitForTimeout(3500);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  await shot(page, 'playground');
} catch (err) {
  console.log('playground issue', err.message.slice(0, 160));
  await shot(page, 'playground');
}

await goto(page, '/prompts?prompt=prompt_support_reply', 1000);
try {
  await page.getByRole('tab', { name: /History/ }).click();
  await page.waitForTimeout(400);
  const commitButton = page.locator('button', { hasText: 'Require a concrete next step' }).first();
  if (await commitButton.count()) await commitButton.click();
  await page.waitForTimeout(500);
  await shot(page, 'prompts-history');
} catch (err) {
  console.log('prompts issue', err.message.slice(0, 160));
}
await goto(page, '/prompts?prompt=prompt_support_reply', 800);
await shot(page, 'prompts');

await goto(page, '/datasets?dataset=ds_support_qa', 1000);
await shot(page, 'datasets');

await goto(page, '/evaluators', 1000);
await shot(page, 'evaluators');

await goto(page, '/experiments?experiment=exp_candidate', 1200);
await shot(page, 'experiment-detail');

await goto(page, '/experiments?tab=compare&compare=exp_baseline,exp_candidate', 1500);
await shot(page, 'experiment-compare');

await goto(page, '/queues?queue=q_support_qa', 1000);
await shot(page, 'queues');
try {
  await page.getByRole('button', { name: /Start review/ }).click();
  await page.waitForTimeout(1400);
  await shot(page, 'queue-reviewer');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
} catch (err) {
  console.log('queue reviewer issue', err.message.slice(0, 160));
}

await goto(page, '/insights', 1000);
try {
  await page.getByRole('button', { name: /Analyze traces/ }).first().click();
  await page.waitForTimeout(3000);
  await shot(page, 'insights');
} catch (err) {
  console.log('insights issue', err.message.slice(0, 160));
  await shot(page, 'insights');
}

await goto(page, '/alerts', 1200);
await shot(page, 'alerts');

await goto(page, '/automations', 1000);
await shot(page, 'automations');

await goto(page, '/sessions', 1000);
try {
  await page.locator('main button').filter({ hasText: 'messages' }).first().click();
  await page.waitForTimeout(900);
} catch {}
await shot(page, 'sessions');

await goto(page, '/workflows?workflow=wf_order_triage_7c1a', 1100);
await shot(page, 'workflows');

await goto(page, '/approvals?approval=apr_7f3a91', 1100);
await shot(page, 'approvals');

await goto(page, '/side-effects', 1000);
await shot(page, 'side-effects');

await goto(page, '/checkpoints', 1000);
await shot(page, 'checkpoints');

await goto(page, '/blackboard', 1000);
await shot(page, 'blackboard');

await goto(page, '/skills?skill=skill_support_reply', 1000);
await shot(page, 'skills');

await goto(page, '/keys', 1000);
await shot(page, 'keys');

await goto(page, '/audit', 1000);
await shot(page, 'audit');

await goto(page, '/quotas?', 1000);
await shot(page, 'quotas');

await goto(page, '/models', 1000);
await shot(page, 'models');

/* Dark mode */
await goto(page, '/traces', 900);
await page.getByRole('button', { name: 'Toggle color theme' }).click();
await page.waitForTimeout(500);
await page.locator('table tbody tr').first().click();
await page.waitForTimeout(1100);
await shot(page, 'traces-dark');
await page.keyboard.press('Escape');
await goto(page, '/dashboards?dashboard=dash_support_ops&range=7d', 1500);
await shot(page, 'dashboards-dark');
await goto(page, '/playground', 700);
try {
  await page.getByPlaceholder('Ask anything, or describe the task you want the agent to handle…').fill('Hello there');
  await page.getByRole('button', { name: /Run agent/ }).click();
  await page.waitForTimeout(2600);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
} catch {}
await shot(page, 'playground-dark');
await page.context().close();

/* Tablet */
{
  const tablet = await newPage({ width: 834, height: 1194 });
  await seed(tablet);
  await goto(tablet, '/traces', 1000);
  await shot(tablet, 'traces-tablet');
  await goto(tablet, '/dashboards?dashboard=dash_support_ops&range=7d', 1400);
  await shot(tablet, 'dashboards-tablet');
  await goto(tablet, '/playground', 800);
  await shot(tablet, 'playground-tablet');
  await tablet.context().close();
}

/* Mobile */
{
  const mobile = await newPage({ width: 390, height: 844 });
  await seed(mobile);
  await goto(mobile, '/traces', 1000);
  await shot(mobile, 'traces-mobile');
  await goto(mobile, '/dashboards?dashboard=dash_support_ops&range=7d', 1400);
  await shot(mobile, 'dashboards-mobile');
  await goto(mobile, '/playground', 800);
  await shot(mobile, 'playground-mobile');
  await goto(mobile, '/queues?queue=q_support_qa', 900);
  await shot(mobile, 'queues-mobile');
  // Mobile navigation drawer
  await mobile.getByRole('button', { name: 'Open navigation' }).click();
  await mobile.waitForTimeout(400);
  await shot(mobile, 'nav-mobile');
  await mobile.keyboard.press('Escape');
  await mobile.context().close();
}

await browser.close();
console.log('done');
