// Live smoke test against a running ish-server 0.2.0 that serves the built Studio UI:
//   ISH_STUDIO_UI_DIR=./dist ISH_ADMIN_API_KEY=<32+ chars> ish-server serve --port 8787 --db /tmp/ish-live.db
//   ISH_ADMIN_API_KEY=<same key> node tools/live-smoke.mjs
// Environment:
//   LIVE_URL            Base URL of ish-server (default http://127.0.0.1:8787)
//   ISH_ADMIN_API_KEY   API key used to sign in (required)
import { chromium } from '@playwright/test';

const BASE = (process.env.LIVE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const KEY = process.env.ISH_ADMIN_API_KEY || '';
if (!KEY) {
  console.error('Set ISH_ADMIN_API_KEY to the key used to start ish-server.');
  process.exit(1);
}

const problems = [];
const failures = [];
const apiSeen = new Map();
let failed = false;

function check(condition, message) {
  if (condition) {
    console.log(`  ok   ${message}`);
  } else {
    failed = true;
    console.log(`  FAIL ${message}`);
  }
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();

page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));
page.on('console', (msg) => {
  if (msg.type() === 'error') problems.push(`console: ${msg.text()}`);
});
page.on('response', (response) => {
  const url = new URL(response.url());
  if (url.pathname.startsWith('/api/')) {
    const key = `${url.pathname}`;
    if (!apiSeen.has(key)) apiSeen.set(key, []);
    apiSeen.get(key).push(response.status());
  }
  if (response.status() >= 400) failures.push(`${response.status()} ${response.request().method()} ${url.pathname}${url.search}`);
});

console.log(`\n1. Open ${BASE}/ and sign in with X-Ish-Key`);
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
check(await page.getByRole('heading', { name: 'Connect to ish-server' }).isVisible().catch(() => false), 'connect screen is shown before sign-in');
await page.getByPlaceholder('ish_...').fill(KEY);
await page.getByRole('button', { name: 'Connect', exact: true }).click();
await page.getByRole('heading', { level: 1, name: 'Traces & Threads' }).waitFor({ timeout: 20000 });
check(true, 'signed in and redirected to the traces page');
check(/#\/traces$/.test(page.url()), `redirect lands on a hash route (${page.url()})`);

const reloadAndCheck = async (hash, headingName) => {
  await page.goto(`${BASE}/${hash}`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { level: 1, name: headingName }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(500);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { level: 1, name: headingName }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(700);
  check(true, `${hash} loads and survives reload`);
};

console.log('\n2. Deep links and reloads');
await reloadAndCheck('#/traces', 'Traces & Threads');
await reloadAndCheck('#/analytics', 'Analytics');
await reloadAndCheck('#/playground', 'Playground');

console.log('\n3. Playground chat uses the live /api/chat/stream endpoint');
try {
  const composer = page.getByPlaceholder('Ask anything, or describe the task you want the agent to handle…');
  await composer.fill('Summarize the telemetry in this workspace.');
  await page.getByRole('button', { name: /Run agent/ }).click();
  await page.getByText(/Trace recorded/).waitFor({ timeout: 30000 });
  check(true, 'playground chat completed and recorded a trace');
} catch (err) {
  check(false, `playground chat did not complete: ${String(err.message || err).split('\n')[0]}`);
}

console.log('\n4. Live API connectivity');
for (const path of ['/api/status', '/api/traces', '/api/analytics']) {
  const res = await page.request.get(`${BASE}${path}`, { headers: { 'X-Ish-Key': KEY } });
  check(res.status() === 200, `GET ${path} -> ${res.status()}`);
}

const wanted = ['/api/status', '/api/traces', '/api/analytics', '/api/chat/stream'];
for (const path of wanted) {
  const seen = apiSeen.get(path) ?? [];
  check(seen.includes(200), `browser called ${path} and received 200 (seen: ${seen.join(', ') || 'none'})`);
}

// Direct chat stream check (SSE) so the endpoint is verified even if the UI run fails.
const streamRes = await page.request.post(`${BASE}/api/chat/stream`, {
  headers: { 'X-Ish-Key': KEY, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
  data: { message: 'ping', stream: true },
});
const streamBody = await streamRes.text().catch(() => '');
check(streamRes.status() === 200 && /data:/.test(streamBody), `POST /api/chat/stream -> ${streamRes.status()} with SSE data`);

console.log('\n5. No failed requests or console errors');
check(failures.length === 0, `no HTTP 4xx/5xx responses${failures.length ? ` (${failures.slice(0, 8).join(' | ')})` : ''}`);
check(problems.length === 0, `no page errors or console errors${problems.length ? ` (${problems.slice(0, 8).join(' | ')})` : ''}`);

await browser.close();
console.log(failed ? '\nLIVE SMOKE FAILED' : '\nLIVE SMOKE PASSED');
process.exit(failed ? 1 : 0);
