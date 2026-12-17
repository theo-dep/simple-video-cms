import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, login, seedBaseURL, superAdminCredentials } from './helpers.js';
import { ensureAdmin, ensureGroup, ensureNamed, ensureUser, loadFixtures, uploadVideo } from './seed-common.mjs';

// Demo dataset for the GitLab review app (`deploy review` in .gitlab-ci/review.yml, seeded through
// scripts/seed-demo-app.sh): uploads every video of the demo-1.0.0 fixtures package through
// the real API, so a review environment shows a populated database instead of a fresh install.
// Idempotent: named entries (tags, locations, author, group, admin, users) and videos (matched by
// title) are reused when they already exist. The users are created WITHOUT a password
// (first-connection flow: login answers HTTP 204, then /api/add-password sets it) — same for the
// super admin, which falls back to "admin" when SUPER_ADMIN_PASSWORD is absent and DEMO_MODE=1
// (local demo seed only — set by scripts/start-with-demo-seed.sh).
// Visibility: every role is public except `restricted`, visible only to the `user` user.
// Credentials: SUPER_ADMIN_USERNAME/SUPER_ADMIN_PASSWORD (super admin) from the environment or
// the root .env.
export const DEMO_SEED = {
  userUsername: 'user',
  demoUserUsername: 'demo-user',
  adminUsername: 'demo-admin',
  groupName: 'Demo group',
  authorName: 'Blender Foundation',
  restrictedRole: 'restricted',
  // Per-role metadata: a descriptive title, its own date, two tags and a location (all videos are
  // Blender Foundation open movies, see test-fixtures-demo/manifest.json for the sources).
  videos: {
    public: {
      title: 'Big Buck Bunny - 10s excerpt',
      date: '2024-03-11',
      tags: ['Open movie', 'Short film'],
      location: 'Big Buck Bunny meadow',
    },
    restricted: {
      title: 'Sintel - 10s excerpt',
      date: '2024-03-12',
      tags: ['Open movie', 'Fantasy'],
      location: 'Sintel valley',
    },
    'demo-3': {
      title: 'Big Buck Bunny - 60-90s excerpt',
      date: '2024-03-13',
      tags: ['Open movie', 'Comedy'],
      location: 'Big Buck Bunny meadow',
    },
    'demo-4': {
      title: 'Sintel - 480p trailer',
      date: '2024-03-14',
      tags: ['Trailer', 'Fantasy'],
      location: 'Sintel valley',
    },
    'demo-5': {
      title: 'Big Buck Bunny - 480p trailer',
      date: '2024-03-15',
      tags: ['Trailer', 'Comedy'],
      location: 'Big Buck Bunny meadow',
    },
    'demo-6': {
      title: 'Big Buck Bunny - 420-450s excerpt',
      date: '2024-03-16',
      tags: ['Open movie', 'Comedy'],
      location: 'Big Buck Bunny meadow',
    },
  },
};

// Metadata of a fixture role, with a generic fallback so an extra role in the manifest still seeds.
function videoMeta(role) {
  return (
    DEMO_SEED.videos[role] ?? {
      title: `Demo ${role}`,
      date: '2026-01-01',
      tags: ['Demo'],
      location: 'Demo location',
    }
  );
}

// Seed the demo dataset through the real API (base = seedBaseURL(), the review app container in CI,
// a local back by default). Returns the seeded video ids per fixture role.
export async function seedDemoDataset() {
  const base = seedBaseURL();
  const admin = superAdminCredentials();
  const cookie = await login(admin.username, admin.password, base);

  // named entries: one author (Blender Foundation), the tags and locations used by the videos
  const authorId = await ensureNamed(cookie, '/api/admin/author-list', '/api/admin/add-author', DEMO_SEED.authorName, base);
  const tagIds = {};
  for (const tag of new Set(Object.values(DEMO_SEED.videos).flatMap((v) => v.tags))) {
    tagIds[tag] = await ensureNamed(cookie, '/api/admin/tag-list', '/api/admin/add-tag', tag, base);
  }
  const locationIds = {};
  for (const location of new Set(Object.values(DEMO_SEED.videos).map((v) => v.location))) {
    locationIds[location] = await ensureNamed(cookie, '/api/admin/location-list', '/api/admin/add-location', location, base);
  }

  // people: two users without a password (first-connection flow), a regular admin (same flow) and
  // a group holding both users
  const user = await ensureUser(cookie, DEMO_SEED.userUsername, base, { password: null });
  const demoUser = await ensureUser(cookie, DEMO_SEED.demoUserUsername, base, { password: null });
  const demoAdmin = await ensureAdmin(cookie, DEMO_SEED.adminUsername, base);
  const group = await ensureGroup(cookie, DEMO_SEED.groupName, { userIds: `${user.id},${demoUser.id}` }, base);

  const { entries, fixtureFile } = loadFixtures(
    'test-fixtures-demo',
    'fetch the demo fixtures first (TEST_FIXTURES_ENV_FILE=scripts/test-fixtures-demo.env tests/scripts/fetch-test-fixtures.sh)'
  );
  const listRes = await api('/api/admin/video-list', { cookie, base });
  if (listRes.status !== 200) throw new Error(`GET /api/admin/video-list failed: HTTP ${listRes.status} ${listRes.text}`);
  const existingVideos = listRes.json ?? [];

  const seeded = {};
  for (const entry of entries) {
    const meta = videoMeta(entry.role);
    const existing = existingVideos.find((v) => v.title === meta.title);
    const id = existing
      ? existing.id
      : await uploadVideo(
          cookie,
          {
            title: meta.title,
            file: fixtureFile(entry.role),
            date: meta.date,
            locationId: locationIds[meta.location],
            authorIds: String(authorId),
            tagIds: meta.tags.map((t) => tagIds[t]).join(','),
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

  return {
    admin: { username: admin.username },
    demoAdmin: { id: demoAdmin.id, username: DEMO_SEED.adminUsername },
    user: { id: user.id, username: DEMO_SEED.userUsername },
    demoUser: { id: demoUser.id, username: DEMO_SEED.demoUserUsername },
    group: { id: group.id, name: DEMO_SEED.groupName },
    authorId,
    tagIds,
    locationIds,
    videos: seeded,
  };
}

// standalone: node scripts/seed-demo.mjs (against the local back, SEED_BASE_URL)
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const seeded = await seedDemoDataset();
  console.log('[demo] seeded dataset:', JSON.stringify(seeded, null, 2));
}
