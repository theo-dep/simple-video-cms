import { readFileSync } from 'node:fs';
import path from 'node:path';
import { api, envValue, repoRoot } from './helpers.js';

// Shared building blocks for the seed scripts: seed.mjs (deterministic test dataset) and
// seed-demo.mjs (demo dataset of the GitLab review app). Every call goes through the real API
// at `base` (seedBaseURL(): the tunnel in a Playwright run, the local back standalone).

// Create a named entry if missing (list + add endpoints), return its id. Idempotent.
export async function ensureNamed(cookie, listPath, addPath, name, base) {
  const listRes = await api(listPath, { cookie, base });
  if (listRes.status !== 200) throw new Error(`GET ${listPath} failed: HTTP ${listRes.status} ${listRes.text}`);
  const existing = (listRes.json ?? []).find((e) => e.name === name);
  if (existing) return existing.id;
  const addRes = await api(addPath, { method: 'POST', form: { name }, cookie, base });
  if (addRes.status !== 200) throw new Error(`POST ${addPath} failed: HTTP ${addRes.status} ${addRes.text}`);
  return addRes.json.id;
}

// Plain user: created if missing, else its password is reset to the given `password` so it always
// works. Idempotent. Pass { password: null } to never set a password: the user is created
// WITHOUT one (first-connection flow: login answers HTTP 204, then /api/add-password sets it) and
// an existing user's password is left untouched — this is what the demo seed uses.
export async function ensureUser(cookie, username, base, { password = null } = {}) {
  const userListRes = await api('/api/admin/user-list', { cookie, base });
  if (userListRes.status !== 200) throw new Error(`GET /api/admin/user-list failed: HTTP ${userListRes.status} ${userListRes.text}`);
  let user = (userListRes.json ?? []).find((u) => u.name === username);
  if (!user) {
    const addRes = await api('/api/admin/add-user', { method: 'POST', form: { username, groupIds: '', videoIds: '' }, cookie, base });
    if (addRes.status !== 200) throw new Error(`POST /api/admin/add-user failed: HTTP ${addRes.status} ${addRes.text}`);
    user = { id: addRes.json.id, name: username };
  } else if (password) {
    const resetRes = await api(`/api/admin/reset-user-password/${user.id}`, { method: 'POST', cookie, base });
    if (resetRes.status !== 200) throw new Error(`POST /api/admin/reset-user-password/${user.id} failed: HTTP ${resetRes.status} ${resetRes.text}`);
  }
  if (password) {
    const pwRes = await api('/api/add-password', {
      method: 'POST',
      form: { username, password, confirmPassword: password },
      base,
    });
    if (pwRes.status !== 200) throw new Error(`add-password for "${username}" failed: HTTP ${pwRes.status} ${pwRes.text}`);
  }
  return user;
}

// Admin account (regular admin, not super admin): created if missing, without a password
// (first-connection flow: login answers HTTP 204, then /api/add-password sets it). Idempotent.
export async function ensureAdmin(cookie, username, base) {
  const listRes = await api('/api/admin/admin-list', { cookie, base });
  if (listRes.status !== 200) throw new Error(`GET /api/admin/admin-list failed: HTTP ${listRes.status} ${listRes.text}`);
  const existing = (listRes.json ?? []).find((a) => a.name === username);
  if (existing) return existing;
  const addRes = await api('/api/admin/add-admin', { method: 'POST', form: { username }, cookie, base });
  if (addRes.status !== 200) throw new Error(`POST /api/admin/add-admin failed: HTTP ${addRes.status} ${addRes.text}`);
  return { id: addRes.json.id, name: username };
}

// Group: created if missing with the given members and video rights, else reused as-is. Idempotent.
export async function ensureGroup(cookie, name, { userIds = '', videoIds = '' } = {}, base) {
  const listRes = await api('/api/admin/group-list', { cookie, base });
  if (listRes.status !== 200) throw new Error(`GET /api/admin/group-list failed: HTTP ${listRes.status} ${listRes.text}`);
  const existing = (listRes.json ?? []).find((g) => g.name === name);
  if (existing) return existing;
  const addRes = await api('/api/admin/add-group', { method: 'POST', form: { name, userIds, videoIds }, cookie, base });
  if (addRes.status !== 200) throw new Error(`POST /api/admin/add-group failed: HTTP ${addRes.status} ${addRes.text}`);
  return { id: addRes.json.id, name };
}

// Upload one video through the real multipart endpoint. Returns the new video id.
export async function uploadVideo(cookie, { title, file, date = '2026-01-01', locationId, authorIds, tagIds, groupIds, userIds }, base) {
  const form = new FormData();
  form.append('title', title);
  form.append('video', new Blob([readFileSync(file)]), path.basename(file));
  form.append('date', date);
  form.append('locationId', String(locationId ?? ''));
  form.append('authorIds', authorIds ?? '');
  form.append('tagIds', tagIds ?? '');
  form.append('groupIds', groupIds ?? '');
  form.append('userIds', userIds ?? '');
  const res = await fetch(`${base}/api/admin/add-video`, { method: 'POST', headers: { cookie }, body: form });
  const text = await res.text();
  if (res.status !== 200) throw new Error(`POST /api/admin/add-video (${title}) failed: HTTP ${res.status} ${text}`);
  return JSON.parse(text).id;
}

// Read the fixtures manifest of the versioned archive fetched by tests/scripts/fetch-test-fixtures.sh
// (defaultDir: test-fixtures/ for the CI tier, test-fixtures-demo/ for the demo tier; override with
// TEST_FIXTURES_DIR). Files are resolved BY ROLE through manifest.json — no hardcoded file names.
export function loadFixtures(defaultDir, fetchHint) {
  const fixtureDir = path.join(repoRoot, envValue('TEST_FIXTURES_DIR') || defaultDir);
  const manifestPath = path.join(fixtureDir, 'manifest.json');
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    throw new Error(`cannot read ${manifestPath}: ${err.message} — ${fetchHint}`);
  }
  const fixtureFile = (role) => {
    const entry = (manifest.files ?? []).find((f) => f.role === role);
    if (!entry) throw new Error(`no fixture with role "${role}" in ${manifestPath} (roles: ${(manifest.files ?? []).map((f) => f.role).join(', ')})`);
    return path.join(fixtureDir, entry.file);
  };
  return { entries: manifest.files ?? [], fixtureFile };
}
