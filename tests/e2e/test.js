import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test as base } from '@playwright/test';
import { repoRoot } from '../../scripts/helpers.js';

// V8 JavaScript coverage collection (Chromium only — Firefox/WebKit have no page.coverage API, so only
// the chromium project contributes). startJSCoverage runs before the test body, stopJSCoverage dumps the
// raw V8 entries per test into coverage/front-e2e/raw/; global-teardown.js converts them to lcov.
export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    const collect = testInfo.project.name === 'chromium';
    if (collect) await page.coverage.startJSCoverage({ resetOnNavigation: false, reportAnonymousScripts: true });
    await use(page);
    if (collect) {
      const entries = await page.coverage.stopJSCoverage();
      const dir = path.join(repoRoot, 'coverage/front-e2e/raw');
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, `${testInfo.workerIndex}-${testInfo.testId}.json`), JSON.stringify(entries));
    }
  },
});

export { expect } from '@playwright/test';
