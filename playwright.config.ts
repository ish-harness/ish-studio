import { defineConfig } from '@playwright/test';

const PORT = 4173;
const BASE_URL = process.env.E2E_BASE_URL || `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'desktop',
      testMatch: /.*\.spec\.ts/,
      use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'tablet',
      testMatch: /responsive\.spec\.ts/,
      use: { browserName: 'chromium', viewport: { width: 834, height: 1194 } },
    },
    {
      name: 'mobile',
      testMatch: /responsive\.spec\.ts/,
      use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
  ],
  webServer: [
    {
      command: 'node tools/mock-server.mjs',
      url: 'http://127.0.0.1:8080/api/status',
      reuseExistingServer: true,
      timeout: 30_000,
    },
    {
      command: `npm run build && npx vite preview --host 127.0.0.1 --port ${PORT}`,
      url: `${BASE_URL}/traces`,
      reuseExistingServer: true,
      timeout: 180_000,
      env: { ISH_SERVER_URL: 'http://127.0.0.1:8080' },
    },
  ],
});
