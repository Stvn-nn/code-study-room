import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: './test-results',
  forbidOnly: true, retries: 0, workers: 3, fullyParallel: true,
  timeout: 45_000, expect: { timeout: 10_000 },
  reporter: [['list']],
  // Every test file starts its own server on a free port through tests/e2e/harness.js.
  use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
});
