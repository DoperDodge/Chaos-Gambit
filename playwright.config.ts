import { defineConfig } from '@playwright/test';

/**
 * e2e + screenshots (§10.1 / §12). Chromium only in this container (see docs/DECISIONS.md);
 * add a `webkit` project on a machine that has WebKit installed.
 * `npm run e2e` starts the dev stack (server :3000 + Vite :5173) unless one is running.
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 2,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    trace: 'off',
    screenshot: 'off',
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'npm run dev',
        url: 'http://localhost:5173',
        reuseExistingServer: true,
        timeout: 120_000,
      },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
