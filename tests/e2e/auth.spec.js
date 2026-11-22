import { expect, test } from '@playwright/test';
import { refresh, uiLogin } from './helpers.js';
import { SEED, e2eUserPassword } from './seed.mjs';

// The dataset is seeded by the Playwright globalSetup (tests/e2e/seed.mjs): the test user SEED.userUsername
// with password E2E_USER_PASSWORD sees the public and the restricted seeded videos.
test.describe('login / logout', () => {
  test('login, bookmark flow and logout through the UI with the seeded test account', async ({ page }) => {
    await uiLogin(page, SEED.userUsername, e2eUserPassword());

    // logged-in nav, and the session cookie works against /api/refresh
    await expect(page.getByRole('link', { name: 'Logout' })).toBeVisible();
    let user = await refreshCookie(page);
    expect(user.id).not.toBe(0);
    expect(user.name).toBe(SEED.userUsername);
    expect(user.isAdmin).toBe(false);
    const titles = user.videos.map((v) => v.title);
    expect(titles).toContain(SEED.publicVideoTitle);
    expect(titles).toContain(SEED.restrictedVideoTitle);

    // bookmark flow through the real API with the UI session
    const publicVideo = user.videos.find((v) => v.title === SEED.publicVideoTitle);
    let res = await page.request.post(`/api/bookmark/${publicVideo.id}`, { form: { bookmarked: 'true' } });
    expect(res.status()).toBe(200);
    user = await refreshCookie(page);
    expect(user.videos.find((v) => v.id === publicVideo.id).bookmarked).toBe(true);

    res = await page.request.post(`/api/bookmark/${publicVideo.id}`, { form: { bookmarked: 'false' } });
    expect(res.status()).toBe(200);
    user = await refreshCookie(page);
    expect(user.videos.find((v) => v.id === publicVideo.id).bookmarked).toBe(false);

    // logout through the UI: back to anonymous
    await page.goto('/logout');
    await page.waitForURL((url) => url.pathname === '/');
    // the logged-out nav "Login" item is an <a> without href (onClick routing), so it has no link role
    await expect(page.locator('a.menu-link', { hasText: 'Login' })).toBeVisible();
    expect((await refreshCookie(page)).id).toBe(0);
  });

  test('wrong password is rejected with an error message', async ({ page }) => {
    await page.goto('/login');
    await page.locator('form input[name="username"]').first().fill(SEED.userUsername);
    await page.locator('input[name="password"]').fill('definitely-wrong-password');
    await page.locator('#login-button').click();

    await expect(page.getByText('Invalid password')).toBeVisible();
    expect(page.url()).toContain('/login');
  });
});

// /api/refresh with the browser context cookies (the UI session)
async function refreshCookie(page) {
  const res = await page.request.get('/api/refresh');
  expect(res.status()).toBe(200);
  return res.json();
}
