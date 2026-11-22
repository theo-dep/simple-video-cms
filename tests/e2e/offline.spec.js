import { expect, test } from '@playwright/test';

test.describe('offline / PWA', () => {
  test('/sw.js is served by the app', async ({ page }) => {
    const res = await page.request.get('/sw.js');
    expect(res.status()).toBe(200);
    expect(await res.text()).toContain('workbox');
  });

  test('the service worker registers and activates on the home page', async ({ page }) => {
    await page.goto('/');
    const info = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return null;
      const reg = await navigator.serviceWorker.ready; // resolves once a worker is active
      return { scope: reg.scope, scriptURL: reg.active?.scriptURL ?? null };
    });
    expect(info, 'service worker supported and activated').not.toBeNull();
    expect(info.scriptURL).toContain('/sw.js');
    expect(new URL(info.scope).pathname).toBe('/');
  });
});
