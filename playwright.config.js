import { defineConfig, devices } from '@playwright/test';

// Browser tests run against the production-like local server (built pages + API).
export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4173' },
  projects: [
    { name: 'phone', use: { ...devices['iPhone 13'], browserName: 'chromium', viewport: { width: 375, height: 812 } } },
    { name: 'laptop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: 'node server/local.js',
    url: 'http://127.0.0.1:4173/api/v1/health',
    env: { PORT: '4173', TURSO_DATABASE_URL: 'file:.data/browser-test-history.db' },
    reuseExistingServer: false,
  },
});
