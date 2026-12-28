import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end + accessibility suite. Runs against a LOCAL stack only:
 *   E2E_BASE_URL  frontend (default http://127.0.0.1:3100)
 *   E2E_API_URL   backend API (default http://127.0.0.1:8010/api), backed by a throwaway DB
 *   E2E_OUT       where screenshots / reports go (default e2e/.out, git-ignored)
 * All data is synthetic and created through the API by the tests.
 */
const out = process.env.E2E_OUT ?? 'e2e/.out';

export default defineConfig({
  testDir: '.',
  outputDir: `${out}/test-results`,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // `php artisan serve` is single-threaded on Windows, so page loads queue (~15 calls each).
  timeout: 120_000,
  expect: { timeout: 30_000 },
  reporter: [['list'], ['json', { outputFile: `${out}/results.json` }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3100',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } } },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'] },
      testMatch: /layout\.spec\.ts/,
    },
  ],
});
