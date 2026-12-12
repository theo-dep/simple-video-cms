import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import http from 'node:http';

import { api } from '../api.js';

// Integration tests: front/api.js (and the auth store that uses it) against an in-process
// node:http STUB implementing the real API contract — status codes + JSON shapes per
// docs/auth.md, docs/permissions.md, docs/video-streaming.md, docs/video-session.md and the
// actual back/modules/*.cpp code (the code wins on conflict, e.g. login wrong password is 401,
// not the 400 of docs/auth.md). No back binary, no `just`, no dev database: `just test-front`
// runs anywhere, including CI. The stub is faithful at the HTTP level; what is not observable
// over HTTP here (password hashing, session persistence across restarts, the video-session
// jump/ban/expiry rules) stays covered by the back Catch2 tests, the full stack by the e2e.
//
// api.js uses relative `/api/...` URLs; in jsdom the global fetch is undici, which needs
// absolute URLs and keeps no cookie jar. A thin bridge rewrites every api.js call to the stub
// server URL and carries the session cookie + the Referer the video routes require (sent by the
// real /video/<id> pages and /sw.js), exactly like a browser on the site origin would.

// --- stub state (in-memory, like back Session/VideoSession + the dev database) ---

const SESSION_MAX_AGE_S = 30 * 24 * 3600; // Session::default_session_max_age (30 days)

// cookie parser only accepts hex values (common/cookie.cpp); login session ids are sha512_256 hex
const newSessionId = () => crypto.randomBytes(32).toString('hex');
// video session ids come from crypto::random_string (alphanumeric), not bound to the cookie parser
const newVideoSessionId = () => crypto.randomBytes(24).toString('base64url');

const state = {
  users: [], // {id, name, password: string|null (null = first connection), isAdmin, deactivated}
  sessions: new Map(), // login session id -> user id (back Session: in-memory map)
  tags: [], // {id, name}
  videos: [], // {id, title, date, userIds, groupIds, playlist, segments: {name: Buffer}}
  bookmarks: new Map(), // `${userId}:${videoId}` -> bool
  videoSessions: new Map(), // `${sessionId}:${videoId}` -> {started} (back VideoSession)
  nextUserId: 1,
  nextTagId: 1,
};

function seedStub() {
  // the back creates the super admin from SUPER_ADMIN_USERNAME at startup, without a password
  state.users.push({ id: state.nextUserId++, name: 'vitest-admin', password: null, isAdmin: true, deactivated: false });
  // video 1: restricted to user 2 (the test user created below); video 2: public
  state.videos.push(makeVideo(1, 'restricted video', '2026-01-02', [2]), makeVideo(2, 'public video', '2026-01-01', []));
}

function makeVideo(id, title, date, userIds) {
  const segments = { [`${id}_000.ts`]: crypto.randomBytes(2048), [`${id}_001.ts`]: crypto.randomBytes(1024) };
  const playlist = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-TARGETDURATION:6',
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXTINF:6.000,',
    `${id}_000.ts`,
    '#EXTINF:4.000,',
    `${id}_001.ts`,
    '#EXT-X-ENDLIST',
    '',
  ].join('\n');
  return { id, title, date, userIds, groupIds: [], playlist, segments };
}

// --- stub helpers mirroring back code ---

// common/cookie.cpp value_from_cookie, debug build: cookie name "id", hex values only
function sessionIdFromCookie(cookieHeader) {
  const match = String(cookieHeader ?? '').match(/(?:^|;\s?)id=([a-f0-9]+)(?:;|$)/);
  return match ? match[1] : '';
}

// debug build cookie (common/cookie.cpp with _DEBUG: no __Host- prefix, no Secure)
const sessionCookie = (sid) => `id=${sid}; HttpOnly; Path=/; SameSite=Strict;Max-Age=${SESSION_MAX_AGE_S}`;
const clearedSessionCookie = 'id=; HttpOnly; Path=/; SameSite=Strict;Max-Age=0';

function userFromReq(req) {
  const userId = state.sessions.get(sessionIdFromCookie(req.headers.cookie));
  if (userId === undefined) return null;
  return state.users.find((u) => u.id === userId) ?? null;
}

// docs/permissions.md: public = no user right and no group right
const isPublic = (video) => video.userIds.length === 0 && video.groupIds.length === 0;

// server::has_video_right (back/modules/video_user.cpp)
function hasVideoRight(video, user) {
  if (!user) return isPublic(video);
  if (user.isAdmin) return true;
  return isPublic(video) || video.userIds.includes(user.id);
}

// apimodel.h VideoInfo (always serialized with every field)
function videoInfo(video, user) {
  return {
    id: video.id,
    title: video.title,
    bookmarked: user ? state.bookmarks.get(`${user.id}:${video.id}`) === true : false,
    date: video.date,
    location: null,
    authors: [],
    tags: [],
  };
}

// apimodel.h ConnectedUser (custom to_json: isAdmin / isFirstConnection camelCase)
function connectedUser(user) {
  if (!user) {
    return { id: 0, name: '', isAdmin: false, isFirstConnection: false, videos: state.videos.filter(isPublic).map((v) => videoInfo(v, null)) };
  }
  const list = user.isAdmin ? state.videos : state.videos.filter((v) => hasVideoRight(v, user));
  return { id: user.id, name: user.name, isAdmin: user.isAdmin, isFirstConnection: false, videos: list.map((v) => videoInfo(v, user)) };
}

// server::request_from_video / request_from_sw: Referer must end with /video/<id> resp. /sw.js
const fromVideoPage = (req, videoId) => String(req.headers.referer ?? '').endsWith(`/video/${videoId}`);
const fromSw = (req) => String(req.headers.referer ?? '').endsWith('/sw.js');

// server::playlist_with_session: ?session= appended to every non-comment, non-empty line
function playlistWithSession(playlist, session) {
  return playlist
    .split('\n')
    .map((line) => (line && !line.startsWith('#') ? `${line}?session=${session}` : line))
    .join('\n');
}

// serverutil.h validate_text allow-list
const TEXT_ALLOW_LIST = /^[a-zA-Z0-9\s.,!?'"()\-_:;\u0080-\uFFFF]*$/;

// --- stub HTTP plumbing ---

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => (data += chunk));
    req.on('end', () => resolve(data));
  });
}

function send(res, status, body = '', contentType = 'text/plain; charset=utf-8', extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': contentType, ...extraHeaders });
  res.end(body);
}
const sendJson = (res, obj, status = 200, extraHeaders = {}) => send(res, status, JSON.stringify(obj), 'application/json', extraHeaders);

async function handle(req, res) {
  const url = new URL(req.url, 'http://stub');
  const path = url.pathname;
  const form = req.method === 'POST' ? new URLSearchParams(await readBody(req)) : null;
  const param = (name) => form?.get(name) ?? '';
  let m;
  // httplib get_param_value/has_param search query string AND urlencoded POST body
  const hasSessionParam = () => url.searchParams.has('session') || (form?.has('session') ?? false);
  const sessionParam = () => url.searchParams.get('session') ?? form?.get('session') ?? '';

  // --- modules/auth.cpp ---
  if (path === '/api/refresh' && req.method === 'GET') {
    const user = userFromReq(req);
    if (user) {
      // sliding renewal: refresh re-sends the cookie (server::refresh)
      const sid = sessionIdFromCookie(req.headers.cookie);
      return sendJson(res, connectedUser(user), 200, { 'Set-Cookie': sessionCookie(sid) });
    }
    return sendJson(res, connectedUser(null));
  }
  if (path === '/api/login' && req.method === 'POST') {
    const username = param('username').trim();
    if (!username) return send(res, 404, 'Empty username');
    const user = state.users.find((u) => u.name === username);
    if (!user) return send(res, 404, 'Unknown username');
    if (!user.password) return send(res, 204); // first connection: account without password yet
    if (param('password') !== user.password) return send(res, 401, 'Invalid password'); // code wins over docs (400)
    if (user.deactivated) return send(res, 423, 'Deactivated user');
    const sid = newSessionId();
    state.sessions.set(sid, user.id);
    return send(res, 200, '', 'text/plain; charset=utf-8', { 'Set-Cookie': sessionCookie(sid) });
  }
  if (path === '/api/logout' && req.method === 'POST') {
    state.sessions.delete(sessionIdFromCookie(req.headers.cookie));
    return send(res, 200, '', 'text/plain; charset=utf-8', { 'Set-Cookie': clearedSessionCookie });
  }
  if (path === '/api/add-password' && req.method === 'POST') {
    const username = param('username').trim();
    const user = state.users.find((u) => u.name === username);
    if (!user) return send(res, 404, 'Unknown username');
    if (user.password) return send(res, 401, 'Password already set');
    if (!param('password')) return send(res, 406, 'Invalid password');
    if (param('confirmPassword') !== param('password')) return send(res, 409, 'Passwords do not match');
    user.password = param('password');
    return send(res, 200);
  }

  // --- modules/video_user.cpp: bookmark ---
  if (req.method === 'POST' && (m = path.match(/^\/api\/bookmark\/(\d+)$/))) {
    const user = userFromReq(req);
    if (!user) return send(res, 401);
    state.bookmarks.set(`${user.id}:${m[1]}`, param('bookmarked') === 'true');
    return send(res, 200);
  }

  // --- modules/admin/*: every route starts with authenticated_admin -> 401 ---
  if (path.startsWith('/api/admin/')) {
    const admin = userFromReq(req);
    if (!admin || !admin.isAdmin) return send(res, 401);

    if (path === '/api/admin/tag-list' && req.method === 'GET')
      return sendJson(
        res,
        state.tags.map((t) => ({ id: t.id, name: t.name }))
      );
    if (path === '/api/admin/add-tag' && req.method === 'POST') {
      const name = param('name').trim();
      if (!TEXT_ALLOW_LIST.test(name)) return send(res, 400, 'Special characters not allowed except: . , ! ? \' " ( ) - _ : ;');
      if (state.tags.some((t) => t.name.toLowerCase() === name.toLowerCase())) return send(res, 409, 'Tag already exists'); // unique nocase
      const id = state.nextTagId++;
      state.tags.push({ id, name });
      return sendJson(res, { id });
    }
    if (req.method === 'POST' && (m = path.match(/^\/api\/admin\/update-tag\/(\d+)$/))) {
      if (!form.has('name')) return send(res, 400, 'Missing tag name field');
      const tag = state.tags.find((t) => t.id === Number(m[1]));
      if (tag) tag.name = param('name').trim();
      return send(res, 200);
    }
    if (req.method === 'POST' && (m = path.match(/^\/api\/admin\/delete-tag\/(\d+)$/))) {
      state.tags = state.tags.filter((t) => t.id !== Number(m[1]));
      return send(res, 200);
    }
    if (path === '/api/admin/user-list' && req.method === 'GET')
      return sendJson(
        res,
        state.users.filter((u) => !u.isAdmin).map((u) => ({ id: u.id, name: u.name }))
      );
    if (path === '/api/admin/add-user' && req.method === 'POST') {
      if (!form.has('username')) return send(res, 400, 'Missing username field');
      const username = param('username').trim();
      if (state.users.some((u) => u.name.toLowerCase() === username.toLowerCase())) return send(res, 409, 'Username already exists');
      const id = state.nextUserId++;
      state.users.push({ id, name: username, password: null, isAdmin: false, deactivated: false });
      return sendJson(res, { id });
    }
    if (req.method === 'POST' && (m = path.match(/^\/api\/admin\/delete-user\/(\d+)$/))) {
      state.users = state.users.filter((u) => u.id !== Number(m[1]));
      return send(res, 200);
    }
    if (path === '/api/admin/video-list' && req.method === 'GET')
      return sendJson(
        res,
        state.videos.map((v) => ({ id: v.id, title: v.title }))
      ); // Video: id, title
    if (path === '/api/admin/stats' && req.method === 'GET') {
      return sendJson(res, { userCount: state.users.filter((u) => !u.isAdmin).length, videoCount: state.videos.length, groupCount: 0 });
    }
    return send(res, 404, 'Unknown admin route');
  }

  // --- modules/video_user.cpp: video sessions, playlist, segments ---
  if (req.method === 'POST' && (m = path.match(/^\/api\/add-video-session\/(\d+)$/))) {
    const id = m[1];
    const video = state.videos.find((v) => v.id === Number(id));
    if (!video || !hasVideoRight(video, userFromReq(req))) return send(res, 401);
    if (!fromVideoPage(req, id) && !fromSw(req)) return send(res, 403);
    const sid = newVideoSessionId();
    state.videoSessions.set(`${sid}:${id}`, { started: false });
    return sendJson(res, { session: sid });
  }
  if (req.method === 'POST' && (m = path.match(/^\/api\/start-video-session\/(\d+)$/))) {
    const id = m[1];
    const video = state.videos.find((v) => v.id === Number(id));
    if (!video || !hasVideoRight(video, userFromReq(req))) return send(res, 401);
    if (!fromVideoPage(req, id) && !fromSw(req)) return send(res, 403);
    if (!hasSessionParam()) return send(res, 400);
    const sid = sessionParam();
    if (!sid) return send(res, 401);
    const vs = state.videoSessions.get(`${sid}:${id}`);
    if (vs) vs.started = true; // start on an unknown session does nothing, still 200
    return send(res, 200);
  }
  if (req.method === 'POST' && (m = path.match(/^\/api\/reset-video-session\/(\d+)$/))) {
    const id = m[1];
    const video = state.videos.find((v) => v.id === Number(id));
    if (!video || !hasVideoRight(video, userFromReq(req))) return send(res, 401);
    if (!fromVideoPage(req, id)) return send(res, 403); // reset only accepts the video page referer
    if (!hasSessionParam()) return send(res, 400);
    const sid = sessionParam();
    if (!sid) return send(res, 401);
    return send(res, 200); // reset on an unknown session does nothing, still 200
  }
  if (req.method === 'POST' && (m = path.match(/^\/api\/clear-video-session\/(\d+)$/))) {
    const id = m[1];
    const video = state.videos.find((v) => v.id === Number(id));
    if (!video || !hasVideoRight(video, userFromReq(req))) return send(res, 401);
    // no referer check on clear: sent while leaving the page
    if (!hasSessionParam()) return send(res, 400);
    const sid = sessionParam();
    if (!sid) return send(res, 401);
    state.videoSessions.delete(`${sid}:${id}`); // unknown session: no-op, still 200
    return send(res, 200);
  }
  if (req.method === 'GET' && (m = path.match(/^\/api\/video\/(\d+)\/playlist$/))) {
    const id = m[1];
    const video = state.videos.find((v) => v.id === Number(id));
    if (!video || !hasVideoRight(video, userFromReq(req))) return send(res, 401);
    if (!fromVideoPage(req, id) && !fromSw(req)) return send(res, 403);
    if (!video.playlist) return send(res, 404);
    if (!hasSessionParam()) return send(res, 400);
    const sid = sessionParam();
    if (!sid || !state.videoSessions.has(`${sid}:${id}`)) return send(res, 401); // VideoSession::has_session
    return send(res, 200, playlistWithSession(video.playlist, sid), 'application/vnd.apple.mpegurl');
  }
  if (req.method === 'GET' && (m = path.match(/^\/api\/video\/(\d+)\/([^/]+)$/))) {
    const [, id, segment] = m;
    const video = state.videos.find((v) => v.id === Number(id));
    if (!video || !hasVideoRight(video, userFromReq(req))) return send(res, 401);
    if (!fromVideoPage(req, id) && !fromSw(req)) return send(res, 403);
    if (req.headers.range) return send(res, 403); // anti-download rule: players never send Range on a segment
    if (!hasSessionParam()) return send(res, 400);
    const sid = sessionParam();
    // validate_segment_access: unknown/banned session rejected (jump/expiry/ban rules are back-side, Catch2-tested)
    if (!sid || !state.videoSessions.has(`${sid}:${id}`)) return send(res, 401);
    const content = video.segments[segment];
    if (!content) return send(res, 404);
    return send(res, 200, content, 'video/mp2t');
  }

  return send(res, 404, 'Unknown route');
}

// --- test-side bridge: api.js relative URLs -> stub absolute URLs + cookie jar + Referer ---

const realFetch = globalThis.fetch;
let server = null;
let baseUrl = '';
let bridgeCalls = 0;
const cookies = new Map();

function cookieHeader() {
  return [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
}

function applySetCookie(setCookie) {
  const [pair, ...attrs] = setCookie.split(';');
  const eq = pair.indexOf('=');
  const name = pair.slice(0, eq).trim();
  const value = pair.slice(eq + 1).trim();
  if (value === '' || attrs.some((attr) => /max-age\s*=\s*0/i.test(attr))) cookies.delete(name);
  else cookies.set(name, value);
}

function installFetchBridge() {
  globalThis.fetch = (input, init = {}) => {
    bridgeCalls += 1;
    const url = new URL(String(input), `${baseUrl}/`);
    const headers = new Headers(init.headers ?? {});
    const cookie = cookieHeader();
    if (cookie) headers.set('Cookie', cookie);
    const videoMatch = url.pathname.match(/^\/api\/(?:video|add-video-session|start-video-session|reset-video-session|clear-video-session)\/(\d+)/);
    headers.set('Referer', videoMatch ? `${baseUrl}/video/${videoMatch[1]}` : `${baseUrl}/`);
    return realFetch(url.href, { ...init, headers }).then((res) => {
      for (const setCookie of res.headers.getSetCookie()) applySetCookie(setCookie);
      return res;
    });
  };
}

beforeAll(async () => {
  seedStub();
  server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end(String(err));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  installFetchBridge();
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  await new Promise((resolve) => server.close(resolve));
});

// --- tests: same behaviors as the previous real-back version, now against the stub ---

const superAdminName = 'vitest-admin';
const testUserName = 'vitest-user';
const testTagName = 'vitest-tag';
const adminPassword = 'vitest-admin-password-1';
const userPassword = 'vitest-user-password-1';

describe('api integration — node:http stub of the real back contract', () => {
  let publicVideoId;

  it('anonymous refresh lists the public videos', async () => {
    const { status, json } = await api.refresh();

    expect(status).toBe(200);
    expect(json.id).toBe(0);
    expect(json.isAdmin).toBe(false);
    expect(Array.isArray(json.videos)).toBe(true);
    expect(json.videos.length).toBeGreaterThan(0);
    for (const video of json.videos) {
      expect(typeof video.id).toBe('number');
      expect(typeof video.title).toBe('string');
    }
    publicVideoId = json.videos[0].id;
    // the calls really went through the HTTP bridge to the stub server
    expect(bridgeCalls).toBeGreaterThan(0);
  });

  it('login/logout with the super admin (first-connection flow included)', async () => {
    await expect(api.login('vitest-no-such-user', adminPassword)).rejects.toMatchObject({ status: 404 });

    // the stub created the super admin without a password: first login answers 204, then the
    // password is set through /api/add-password (same flow as a fresh install)
    const first = await api.login(superAdminName, adminPassword);
    expect(first.status).toBe(204);
    expect(first.json).toBeNull();
    await expect(api.addPassword(superAdminName, adminPassword, 'another-password')).rejects.toMatchObject({ status: 409 });
    expect((await api.addPassword(superAdminName, adminPassword, adminPassword)).status).toBe(200);
    // add-password is only allowed while the user has no password yet
    await expect(api.addPassword(superAdminName, adminPassword, adminPassword)).rejects.toMatchObject({ status: 401 });

    await expect(api.login(superAdminName, 'wrong-password')).rejects.toMatchObject({ status: 401 });
    expect((await api.login(superAdminName, adminPassword)).status).toBe(200);
    // debug build: cookie "id" (no __Host- prefix, no Secure over plain HTTP), hex value
    expect(cookieHeader()).toMatch(/^id=[a-f0-9]+$/);

    const { status, json } = await api.refresh();
    expect(status).toBe(200);
    expect(json.id).toBeGreaterThan(0);
    expect(json.name).toBe(superAdminName);
    expect(json.isAdmin).toBe(true);
    expect(json.videos.length).toBeGreaterThan(0); // the admin sees every video

    expect((await api.logout()).status).toBe(200);
    expect(cookieHeader()).toBe('');
    const after = await api.refresh();
    expect(after.json.id).toBe(0);
    expect(after.json.isAdmin).toBe(false);
  });

  it('auth store refreshes the user from the server', async () => {
    await api.login(superAdminName, adminPassword);

    const auth = await import('../store/auth.js');
    auth.refreshed.value = false;
    auth.refreshRequested.value = true;
    await vi.waitFor(() => expect(auth.refreshed.value).toBe(true));

    expect(auth.user.id.value).toBeGreaterThan(0);
    expect(auth.user.name.value).toBe(superAdminName);
    expect(auth.user.isLogged.value).toBe(true);
    expect(auth.user.isAdmin.value).toBe(true);
    expect(auth.user.videos.value.length).toBeGreaterThan(0);

    await api.logout();
    auth.refreshed.value = false;
    auth.refreshRequested.value = true;
    await vi.waitFor(() => expect(auth.refreshed.value).toBe(true));

    expect(auth.user.id.value).toBe(0); // anonymous refresh answers id 0
    expect(auth.user.isLogged.value).toBe(false);
    expect(auth.user.isAdmin.value).toBe(false);
    expect(auth.user.videos.value.some((video) => video.id === publicVideoId)).toBe(true); // back to the public list
  });

  it('admin tag CRUD through the API (409 on duplicate name)', async () => {
    await api.login(superAdminName, adminPassword);

    const before = (await api.adminTagList()).json;
    expect(Array.isArray(before)).toBe(true);
    expect(before.some((tag) => tag.name === testTagName)).toBe(false);

    let tagId;
    try {
      const added = await api.adminAddTag(testTagName);
      expect(added.status).toBe(200);
      tagId = added.json.id;
      expect(typeof tagId).toBe('number');

      await expect(api.adminAddTag(testTagName)).rejects.toMatchObject({ status: 409 });

      const renamed = `${testTagName}-renamed`;
      expect((await api.adminUpdateTag(tagId, renamed)).status).toBe(200);
      const afterUpdate = (await api.adminTagList()).json;
      expect(afterUpdate.find((tag) => tag.id === tagId)?.name).toBe(renamed);

      expect((await api.adminDeleteTag(tagId)).status).toBe(200);
      const afterDelete = (await api.adminTagList()).json;
      expect(afterDelete.some((tag) => tag.id === tagId)).toBe(false);
    } finally {
      // best-effort cleanup so a failing assertion does not leave the tag behind
      if (tagId !== undefined && (await api.adminTagList()).json.some((tag) => tag.id === tagId)) {
        await api.adminDeleteTag(tagId).catch(() => {});
      }
    }
  });

  it('seeded user: add-password, login, bookmark toggle, admin cleanup', async () => {
    await api.login(superAdminName, adminPassword);
    expect((await api.adminAddUser(testUserName, '', '')).status).toBe(200);
    expect((await api.addPassword(testUserName, userPassword, userPassword)).status).toBe(200);
    await api.logout();

    expect((await api.login(testUserName, userPassword)).status).toBe(200);
    const { json } = await api.refresh();
    expect(json.id).toBeGreaterThan(0);
    expect(json.isAdmin).toBe(false);
    expect(json.videos.some((video) => video.id === publicVideoId)).toBe(true); // a user sees the public videos

    expect((await api.bookmark(publicVideoId, true)).status).toBe(200);
    let refreshed = (await api.refresh()).json;
    expect(refreshed.videos.find((video) => video.id === publicVideoId).bookmarked).toBe(true);

    expect((await api.bookmark(publicVideoId, false)).status).toBe(200);
    refreshed = (await api.refresh()).json;
    expect(refreshed.videos.find((video) => video.id === publicVideoId).bookmarked).toBe(false);

    // bookmark requires a session
    await api.logout();
    await expect(api.bookmark(publicVideoId, true)).rejects.toMatchObject({ status: 401 });

    // cleanup: the admin deletes the seeded user
    await api.login(superAdminName, adminPassword);
    const users = (await api.adminUserList()).json;
    const seeded = users.find((user) => user.name === testUserName);
    expect(seeded).toBeDefined();
    expect((await api.adminDeleteUser(seeded.id)).status).toBe(200);
    expect((await api.adminUserList()).json.some((user) => user.name === testUserName)).toBe(false);
  });

  it('admin routes reject anonymous requests', async () => {
    await api.logout();
    await expect(api.adminTagList()).rejects.toMatchObject({ status: 401 });
    await expect(api.adminVideoList()).rejects.toMatchObject({ status: 401 });
    await expect(api.adminStats()).rejects.toMatchObject({ status: 401 });
  });

  it('video playlist and video-session flow over HTTP', async () => {
    await api.login(superAdminName, adminPassword);
    const videos = (await api.adminVideoList()).json;
    const videoId = videos[0].id; // the restricted video: admin right, anonymous 401 below

    const { json } = await api.addVideoSession(videoId);
    const session = json.session;
    expect(typeof session).toBe('string');

    // the playlist requires the session param and a session known to the server
    let res = await fetch(api.videoPlaylistPath(videoId, null));
    expect(res.status).toBe(400);
    res = await fetch(api.videoPlaylistPath(videoId, 'deadbeef'));
    expect(res.status).toBe(401);

    expect((await api.startVideoSession(videoId, session)).status).toBe(200);

    res = await fetch(api.videoPlaylistPath(videoId, session));
    expect(res.status).toBe(200);
    const playlist = await res.text();
    expect(playlist.startsWith('#EXTM3U')).toBe(true);
    const segmentLines = playlist.split('\n').filter((line) => line && !line.startsWith('#'));
    expect(segmentLines.length).toBeGreaterThan(0);
    for (const line of segmentLines) expect(line.endsWith(`?session=${session}`)).toBe(true);

    // a segment is served with the session, as video/mp2t
    const segmentUrl = new URL(segmentLines[0], `${baseUrl}${api.videoPlaylistPath(videoId, session)}`).href;
    res = await fetch(segmentUrl);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('video/mp2t');
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(0);

    // a Range header on a segment is rejected (anti-download rule)
    res = await fetch(segmentUrl, { headers: { Range: 'bytes=0-100' } });
    expect(res.status).toBe(403);

    expect((await api.resetVideoSession(videoId, session)).status).toBe(200);
    expect((await api.clearVideoSession(videoId, session)).status).toBe(200);

    // a cleared session no longer works
    res = await fetch(api.videoPlaylistPath(videoId, session));
    expect(res.status).toBe(401);

    // the referer rule is enforced by the server: same request without the bridge (no Referer) is rejected
    const session2 = (await api.addVideoSession(videoId)).json.session;
    res = await realFetch(new URL(api.videoPlaylistPath(videoId, session2), baseUrl).href, { headers: { Cookie: cookieHeader() } });
    expect(res.status).toBe(403);
    res = await fetch(api.videoPlaylistPath(videoId, session2));
    expect(res.status).toBe(200);
    await api.clearVideoSession(videoId, session2);

    // anonymous visitors can stream the public videos only
    await api.logout();
    const anonSession = (await api.addVideoSession(publicVideoId)).json.session;
    res = await fetch(api.videoPlaylistPath(publicVideoId, anonSession));
    expect(res.status).toBe(200);
    await api.clearVideoSession(publicVideoId, anonSession);
    await expect(api.addVideoSession(videoId)).rejects.toMatchObject({ status: 401 });
  });
});
