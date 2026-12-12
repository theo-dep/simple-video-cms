import { defineConfig, devices } from '@playwright/test';

// Target of the e2e suite: the public tunnelpp tunnel exposing the local dev server.
// - Local (`just e2e`): default below. The globalSetup (tests/e2e/global-setup.js) spawns the debug back on
//   127.0.0.1:8080 and the tunnelpp client with subdomain "video" (same as `just start-tunnel`), then polls
//   until the tunnel answers. TUNNELPP_TOKEN comes from the environment or .env.
// - CI (`e2e test` job in .gitlab-ci/test.yml): sets E2E_BASE_URL to its own random subdomain and starts the
//   back + tunnel itself (E2E_SKIP_SPAWN=1), so globalSetup only waits for the URL to answer.
const baseURL = process.env.E2E_BASE_URL || 'https://video.tunnel.ouyoka.dev';

export default defineConfig({
  // Playwright owns tests/e2e/ only. Vitest owns front/**/*.test.js (see vitest.config.js include) — the two
  // runners never pick each other's files.
  testDir: './tests/e2e',
  testMatch: '**/*.spec.js',
  outputDir: 'test-results',
  globalSetup: './tests/e2e/global-setup.js',
  globalTeardown: './tests/e2e/global-teardown.js',
  // One shared dev server + one tunnel: run the specs serially, one worker.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [
    ['list'],
    // explicit outputFile at the repo root: PLAYWRIGHT_JUNIT_OUTPUT_NAME would land inside
    // outputDir (test-results/) and the CI artifact path e2e-junit.xml would match nothing
    ['junit', { outputFile: 'e2e-junit.xml' }],
    ['html'],
  ],
  use: {
    baseURL,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
