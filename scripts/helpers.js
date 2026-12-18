import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Where the seed (multipart uploads included) talks to the app. Since tunnelpp 0.1.0-alpha.12 multipart
// and compressed responses both work through the tunnel (tunnelpp issues #36 and #40), the Playwright
// global setup points this at the tunnel URL. The local default remains for standalone seed runs
// against a manually started back.
export function seedBaseURL() {
  return envValue('SEED_BASE_URL') || 'http://127.0.0.1:8080';
}

// State file shared between the Playwright global setup, the test workers and the global teardown
// (they run in separate processes).
export const stateFile = path.join(tmpdir(), `simple-video-cms-run-${process.uid}.json`);

// Tiny hand-rolled .env parser (no dotenv dependency): KEY=value lines, optional quotes, # comments.
export function loadDotEnv(file = path.join(repoRoot, '.env')) {
  const vars = {};
  if (!existsSync(file)) return vars;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const m = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    vars[m[1]] = value;
  }
  return vars;
}

const dotEnv = loadDotEnv();

// Real environment wins over .env (same semantics as `set dotenv-load` in the Justfile).
export function envValue(name) {
  return process.env[name] ?? dotEnv[name];
}

// Super admin credentials: username from SUPER_ADMIN_USERNAME (back/env.h default "admin"), password from
// SUPER_ADMIN_PASSWORD. When SUPER_ADMIN_PASSWORD is absent AND DEMO_MODE=1 (local demo seed via
// just start-dev/start-prod), falls back to "admin" with a warning. Otherwise throws — a password is
// always required outside the explicit demo mode.
export function superAdminCredentials() {
  const username = envValue('SUPER_ADMIN_USERNAME') || 'admin';
  const password = envValue('SUPER_ADMIN_PASSWORD');
  if (!password) {
    if (envValue('DEMO_MODE') === '1') {
      console.warn(
        '[seed] SUPER_ADMIN_PASSWORD is not set — DEMO_MODE=1, falling back to the demo password "admin" (set SUPER_ADMIN_PASSWORD in the root .env, see .env.example, for anything else)'
      );
      return { username, password: 'admin' };
    }
    throw new Error(
      'SUPER_ADMIN_PASSWORD is not set. Export it or put it in the root .env (see .env.example) — ' +
        'or set DEMO_MODE=1 for the local demo seed (password "admin"). Never hardcode a real password in the repo.'
    );
  }
  return { username, password };
}

// Thin wrapper over fetch against the tunnel. `form` sends application/x-www-form-urlencoded like the front.
export async function api(pathname, { method = 'GET', form, cookie, referer, headers = {}, base = seedBaseURL() } = {}) {
  const h = { ...headers };
  if (cookie) h.cookie = cookie;
  if (referer) h.referer = referer;
  let body;
  if (form !== undefined) {
    body = new URLSearchParams(form);
    h['content-type'] = 'application/x-www-form-urlencoded';
  }
  const res = await fetch(base + pathname, { method, headers: h, body, redirect: 'manual' });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, text, json, headers: res.headers };
}

function cookieFrom(res) {
  const setCookies = res.headers.getSetCookie?.() ?? [res.headers.get('set-cookie')].filter(Boolean);
  if (!setCookies.length) return null;
  return setCookies[0].split(';')[0];
}

// Login through the real API. Handles the first-connection flow (HTTP 204 -> /api/add-password -> login).
// Returns the session cookie ("id=<session id>" in debug builds).
export async function login(username, password, base = seedBaseURL()) {
  let res = await api('/api/login', { method: 'POST', form: { username, password }, base });
  if (res.status === 204) {
    res = await api('/api/add-password', { method: 'POST', form: { username, password, confirmPassword: password }, base });
    if (res.status !== 200) throw new Error(`add-password for "${username}" failed: HTTP ${res.status} ${res.text}`);
    res = await api('/api/login', { method: 'POST', form: { username, password }, base });
  }
  if (res.status !== 200) throw new Error(`login for "${username}" failed: HTTP ${res.status} ${res.text}`);
  const cookie = cookieFrom(res);
  if (!cookie) throw new Error(`login for "${username}" returned no Set-Cookie header`);
  return cookie;
}

export async function refresh(cookie, base = seedBaseURL()) {
  const res = await api('/api/refresh', cookie ? { cookie, base } : { base });
  if (res.status !== 200) throw new Error(`/api/refresh failed: HTTP ${res.status} ${res.text}`);
  return res.json;
}

// Seeding lives in seed.mjs (deterministic dataset, run from the Playwright globalSetup).

// Log in through the real UI (login page -> refresh -> redirect home).
export async function uiLogin(page, username, password) {
  await page.goto('/login');
  await page.locator('form input[name="username"]').first().fill(username);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('#login-button').click();
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30_000 });
}
