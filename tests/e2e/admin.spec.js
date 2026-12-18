import { expect, test } from './test.js';
import { uiLogin } from '../../scripts/helpers.js';
import { SEED, superAdminCredentials } from './seed.mjs';

test.describe('admin', () => {
  test('super admin login through the UI, then CRUD on tags through the API', async ({ page }) => {
    const { username, password } = superAdminCredentials();
    await uiLogin(page, username, password);

    // admin nav + admin session
    await expect(page.getByRole('link', { name: 'Admin' })).toBeVisible();
    const refreshRes = await page.request.get('/api/refresh');
    expect((await refreshRes.json()).isAdmin).toBe(true);

    // update the seeded tag (rename and rename back)
    let listRes = await page.request.get('/api/admin/tag-list');
    expect(listRes.status()).toBe(200);
    const seededTag = (await listRes.json()).find((t) => t.name === SEED.tagName);
    expect(seededTag, `seeded tag "${SEED.tagName}" in /api/admin/tag-list`).toBeTruthy();

    let res = await page.request.post(`/api/admin/update-tag/${seededTag.id}`, { form: { name: 'E2E Tag renamed' } });
    expect(res.status()).toBe(200);
    listRes = await page.request.get('/api/admin/tag-list');
    expect((await listRes.json()).some((t) => t.id === seededTag.id && t.name === 'E2E Tag renamed')).toBe(true);

    res = await page.request.post(`/api/admin/update-tag/${seededTag.id}`, { form: { name: SEED.tagName } });
    expect(res.status()).toBe(200);

    // add + delete a fresh tag
    const tagName = `e2e-tag-${Date.now().toString(36)}`;
    res = await page.request.post('/api/admin/add-tag', { form: { name: tagName } });
    expect(res.status()).toBe(200);
    const { id } = await res.json();
    expect(id).toBeGreaterThan(0);

    listRes = await page.request.get('/api/admin/tag-list');
    expect((await listRes.json()).some((t) => t.id === id && t.name === tagName)).toBe(true);

    res = await page.request.post(`/api/admin/delete-tag/${id}`);
    expect(res.status()).toBe(200);

    listRes = await page.request.get('/api/admin/tag-list');
    expect((await listRes.json()).some((t) => t.id === id)).toBe(false);
  });

  test('anonymous requests are rejected on admin routes', async ({ page }) => {
    const res = await page.request.post('/api/admin/add-tag', { form: { name: 'e2e-forbidden' } });
    expect(res.status()).toBe(401);
    const listRes = await page.request.get('/api/admin/tag-list');
    expect(listRes.status()).toBe(401);
  });
});
