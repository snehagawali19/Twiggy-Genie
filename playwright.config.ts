import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/e2e', fullyParallel: false, workers: 1, timeout: 45000,
  use: { baseURL: 'http://127.0.0.1:3101', viewport: { width: 1440, height: 1050 }, headless: true, screenshot: 'only-on-failure', trace: 'retain-on-failure', channel: process.env.PLAYWRIGHT_BROWSER === 'chromium' ? undefined : 'msedge' },
  webServer: { command: 'npm start', url: 'http://127.0.0.1:3101/api/health', reuseExistingServer: false, env: { PORT: '3101', HOST: '127.0.0.1', APP_ORIGIN: 'http://127.0.0.1:3101', DATABASE_PATH: ':memory:', CATALOG_SOURCE: 'demo', AGENT_MODE: 'demo', ORDER_STEP_MS: '2000' } },
});
