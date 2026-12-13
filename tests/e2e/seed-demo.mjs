import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, envValue, login, seedBaseURL, superAdminCredentials } from './helpers.js';
import { ensureUser, loadFixtures, uploadVideo } from './seed-common.mjs';

// Demo dataset for the GitLab review app (`deploy review` in .gitlab-ci/review.yml, seeded through
// tests/scripts/seed-demo-app.sh): uploads every video of the demo-1.0.0 fixtures package through
// the real API, so a review environment shows a populated database instead of a fresh install.
// Idempotent: videos matched by title are reused; the demo user's password is set from
// E2E_USER_PASSWORD when present, otherwise the user is created without a password
// (first-connection flow) — same for the super admin, which falls back to "admin" when
// SUPER_ADMIN_PASSWORD is absent (local demo seed only).
// Visibility: every role is public except `restricted`, visible only to the demo user.
// Credentials: SUPER_ADMIN_USERNAME/SUPER_ADMIN_PASSWORD (super admin) and
// E2E_USER_USERNAME/E2E_USER_PASSWORD (demo user) from the environment or the root .env.
export const DEMO_SEED = {
  userUsername: envValue('E2E_USER_USERNAME') || 'e2e-user',
  restrictedRole: 'restricted',
  title: (role) => `Demo ${role}`,
};

// Seed the demo dataset through the real API (base = seedBaseURL(), the review app container in CI,
// a local back by default). Returns the seeded video ids per fixture role.
export async function seedDemoDataset() {
  const base = seedBaseURL();
  const admin = superAdminCredentials();
  const cookie = await login(admin.username, admin.password, base);
  const user = await ensureUser(cookie, DEMO_SEED.userUsername, base);

  const { entries, fixtureFile } = loadFixtures(
    'test-fixtures-demo',
    'fetch the demo fixtures first (TEST_FIXTURES_ENV_FILE=tests/scripts/test-fixtures-demo.env tests/scripts/fetch-test-fixtures.sh)'
  );
  const listRes = await api('/api/admin/video-list', { cookie, base });
  if (listRes.status !== 200) throw new Error(`GET /api/admin/video-list failed: HTTP ${listRes.status} ${listRes.text}`);
  const existingVideos = listRes.json ?? [];

  const seeded = {};
  for (const entry of entries) {
    const title = DEMO_SEED.title(entry.role);
    const existing = existingVideos.find((v) => v.title === title);
    const id = existing
      ? existing.id
      : await uploadVideo(
          cookie,
          {
            title,
            file: fixtureFile(entry.role),
            userIds: entry.role === DEMO_SEED.restrictedRole ? String(user.id) : '',
          },
          base
        );
    seeded[entry.role] = id;
  }

  // sanity: the visibility rules hold on the anonymous refresh — every role public except restricted
  const anon = await api('/api/refresh', { base });
  if (anon.status !== 200) throw new Error(`GET /api/refresh failed: HTTP ${anon.status} ${anon.text}`);
  for (const entry of entries) {
    const visible = anon.json.videos.some((v) => v.id === seeded[entry.role]);
    if (entry.role === DEMO_SEED.restrictedRole && visible) throw new Error(`seeded restricted video ${seeded[entry.role]} visible anonymously`);
    if (entry.role !== DEMO_SEED.restrictedRole && !visible)
      throw new Error(`seeded public video ${seeded[entry.role]} (${entry.role}) not visible anonymously`);
  }

  return { admin: { username: admin.username }, user: { id: user.id, username: DEMO_SEED.userUsername }, videos: seeded };
}

// standalone: node tests/e2e/seed-demo.mjs (against the local back, E2E_SEED_BASE_URL)
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const seeded = await seedDemoDataset();
  console.log('[demo] seeded dataset:', JSON.stringify(seeded, null, 2));
}
