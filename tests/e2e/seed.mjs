import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, login, refresh, seedBaseURL } from '../../scripts/helpers.js';
import { ensureNamed, ensureUser, loadFixtures, uploadVideo } from '../../scripts/seed-common.mjs';
import { generateRunPasswords, superAdminCredentials } from './run-passwords.mjs';

// The deterministic e2e dataset. Specs rely only on these entries (see tests/e2e/README.md).
// Credentials are never hardcoded and never read from the environment: both accounts get random
// per-run passwords from generateRunPasswords(), shared with the test workers through the state file
// (each e2e run uses a fresh DATA_DIR, so no fixed password is needed).
export const SEED = {
  userUsername: 'E2E User',
  tagName: 'E2E Tag',
  locationName: 'E2E Location',
  authorName: 'E2E Author',
  publicVideoTitle: 'E2E public video',
  restrictedVideoTitle: 'E2E restricted video',
};

// re-exported: the specs import them from here
export { e2eUserPassword, superAdminCredentials } from './run-passwords.mjs';

// Seed the deterministic dataset through the real API, idempotently (re-runnable, works on a clean
// database): super admin login (first-connection flow included), test user with a known password,
// one tag/location/author, one public video and one video restricted to the test user.
export async function seedDataset() {
  // seedBaseURL(): the public tunnel during a Playwright run (multipart uploads and compressed
  // responses work through the tunnelpp proxy since 0.1.0-alpha.12), the local back standalone.
  // The e2e run always uses a fresh DATA_DIR, never the dev database.
  const base = seedBaseURL();
  // Generate (unless set via env) and share the per-run passwords before anything logs in, so the
  // specs in the worker processes read the same values (superAdminCredentials / e2eUserPassword).
  const passwords = generateRunPasswords();
  const admin = superAdminCredentials();
  const cookie = await login(admin.username, admin.password, base);

  const tagId = await ensureNamed(cookie, '/api/admin/tag-list', '/api/admin/add-tag', SEED.tagName, base);
  const locationId = await ensureNamed(cookie, '/api/admin/location-list', '/api/admin/add-location', SEED.locationName, base);
  const authorId = await ensureNamed(cookie, '/api/admin/author-list', '/api/admin/add-author', SEED.authorName, base);

  const user = await ensureUser(cookie, SEED.userUsername, base, { password: passwords.user });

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

  // sanity: the seeded visibility rules hold through /api/refresh on the same base (the public
  // tunnel during a Playwright run)
  const anon = await refresh(null, base);
  if (!anon.videos.some((v) => v.id === publicVideo.id)) throw new Error(`seeded public video ${publicVideo.id} not visible anonymously`);
  if (anon.videos.some((v) => v.id === restrictedVideo.id)) throw new Error(`seeded restricted video ${restrictedVideo.id} visible anonymously`);

  return {
    admin,
    user: { id: user.id, username: SEED.userUsername, password: passwords.user },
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
