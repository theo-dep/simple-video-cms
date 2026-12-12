import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, envValue, login, refresh, seedBaseURL, superAdminCredentials } from './helpers.js';
import { e2eUserPassword, ensureNamed, ensureUser, loadFixtures, uploadVideo } from './seed-common.mjs';

// The deterministic e2e dataset. Specs rely only on these entries (see tests/e2e/README.md).
// Credentials come from the environment, never hardcoded: SUPER_ADMIN_USERNAME/SUPER_ADMIN_PASSWORD
// (super admin) and E2E_USER_USERNAME/E2E_USER_PASSWORD (plain test user).
export const SEED = {
  userUsername: envValue('E2E_USER_USERNAME') || 'e2e-user',
  tagName: 'E2E Tag',
  locationName: 'E2E Location',
  authorName: 'E2E Author',
  publicVideoTitle: 'E2E public video',
  restrictedVideoTitle: 'E2E restricted video',
};

// re-exported: the specs import it from here
export { e2eUserPassword } from './seed-common.mjs';

// Seed the deterministic dataset through the real API, idempotently (re-runnable, works on a clean
// database): super admin login (first-connection flow included), test user with a known password,
// one tag/location/author, one public video and one video restricted to the test user.
export async function seedDataset() {
  // seedBaseURL(): the public tunnel during a Playwright run (multipart uploads and compressed
  // responses work through the tunnelpp proxy since 0.1.0-alpha.12), the local back standalone.
  // The e2e run always uses a fresh DATA_DIR, never the dev database.
  const base = seedBaseURL();
  const admin = superAdminCredentials();
  const cookie = await login(admin.username, admin.password, base);

  const tagId = await ensureNamed(cookie, '/api/admin/tag-list', '/api/admin/add-tag', SEED.tagName, base);
  const locationId = await ensureNamed(cookie, '/api/admin/location-list', '/api/admin/add-location', SEED.locationName, base);
  const authorId = await ensureNamed(cookie, '/api/admin/author-list', '/api/admin/add-author', SEED.authorName, base);

  const user = await ensureUser(cookie, SEED.userUsername, base);

  // videos: skip upload when the title already exists (admin video list)
  const videoListRes = await api('/api/admin/video-list', { cookie, base });
  if (videoListRes.status !== 200) throw new Error(`GET /api/admin/video-list failed: HTTP ${videoListRes.status} ${videoListRes.text}`);
  const existingVideos = videoListRes.json ?? [];
  // Video fixtures come from the versioned archive fetched by `just fetch-test-fixtures` into
  // test-fixtures/, resolved BY ROLE (public/restricted) through manifest.json.
  const { fixtureFile } = loadFixtures('test-fixtures', 'run `just fetch-test-fixtures` first');

  const publicVideo = existingVideos.find((v) => v.title === SEED.publicVideoTitle) ?? {
    id: await uploadVideo(cookie, { title: SEED.publicVideoTitle, file: fixtureFile('public'), date: '2026-01-01' }, base),
  };
  const restrictedVideo = existingVideos.find((v) => v.title === SEED.restrictedVideoTitle) ?? {
    id: await uploadVideo(
      cookie,
      {
        title: SEED.restrictedVideoTitle,
        file: fixtureFile('restricted'),
        date: '2026-01-02',
        locationId,
        authorIds: String(authorId),
        tagIds: String(tagId),
        userIds: String(user.id), // restricted to the test user: anonymous visitors cannot see it
      },
      base
    ),
  };

  // sanity: the seeded visibility rules hold through /api/refresh on the public tunnel
  const anon = await refresh();
  if (!anon.videos.some((v) => v.id === publicVideo.id)) throw new Error(`seeded public video ${publicVideo.id} not visible anonymously`);
  if (anon.videos.some((v) => v.id === restrictedVideo.id)) throw new Error(`seeded restricted video ${restrictedVideo.id} visible anonymously`);

  return {
    admin,
    user: { id: user.id, username: SEED.userUsername, password: e2eUserPassword() },
    tagId,
    locationId,
    authorId,
    publicVideoId: publicVideo.id,
    restrictedVideoId: restrictedVideo.id,
  };
}

// standalone: node tests/e2e/seed.mjs (against the running tunnel, E2E_BASE_URL or the default video tunnel)
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const seeded = await seedDataset();
  console.log(
    '[e2e] seeded dataset:',
    JSON.stringify({ ...seeded, admin: { username: seeded.admin.username }, user: { username: seeded.user.username } }, null, 2)
  );
}
