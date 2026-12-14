import { expect, test } from './test.js';
import { refresh } from '../../scripts/helpers.js';
import { baseURL } from './base-url.mjs';
import { SEED } from './seed.mjs';

test.describe('home page', () => {
  test('loads with the website title and the manifest link', async ({ page }) => {
    await page.goto('/');

    // the app booted (boot loader removed after the first /api/refresh) and the home page set its title
    await expect(page.locator('#boot-loader')).toHaveCount(0);
    await expect(page).toHaveTitle(/^Home \| .+/);

    const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(manifestHref).toBe('/manifest.json');

    const manifestRes = await page.request.get('/manifest.json');
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.name).toBeTruthy();
  });

  test('anonymous /api/refresh returns an anonymous user with only the public seeded video', async ({ page }) => {
    const res = await page.request.get('/api/refresh');
    expect(res.status()).toBe(200);
    const user = await res.json();
    expect(user.id).toBe(0);
    expect(user.isAdmin).toBe(false);
    expect(Array.isArray(user.videos)).toBe(true);

    const titles = user.videos.map((v) => v.title);
    expect(titles).toContain(SEED.publicVideoTitle);
    expect(titles).not.toContain(SEED.restrictedVideoTitle);

    // same through the helper (plain fetch against the tunnel)
    const anon = await refresh(null, baseURL);
    expect(anon.videos.some((v) => v.title === SEED.publicVideoTitle)).toBe(true);
  });
});
