import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadDotEnv, repoRoot, stateFile } from '../../scripts/helpers.js';
import { baseURL } from './base-url.mjs';
import { seedDataset } from './seed.mjs';

// Seed the deterministic dataset (tests/e2e/seed.mjs) through the real API once the tunnel answers,
// so `npx playwright test` works from a clean database. The seed generates random per-run passwords
// (SUPER_ADMIN_PASSWORD is never read by the e2e suite) and shares them with the test workers through
// the state file.
async function seed() {
  console.log('[e2e] seeding the deterministic dataset through the API ...');
  const seeded = await seedDataset();
  console.log(`[e2e] seeded: user "${seeded.user.username}", public video ${seeded.publicVideoId}, restricted video ${seeded.restrictedVideoId}`);
}

const BACK_BIN = path.join(repoRoot, 'build/vcpkg/Debug/back');
const DEV_SW = path.join(repoRoot, 'build/sw.js');
const BACK_LOG = path.join(tmpdir(), 'simple-video-cms-e2e-back.log');
const TUNNEL_LOG = path.join(tmpdir(), 'simple-video-cms-e2e-tunnel.log');

// The e2e suite NEVER touches the dev database: the spawned back always gets a fresh DATA_DIR.
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

const isApp = (res, text) => {
  if (res.status !== 200) return false;
  try {
    return Array.isArray(JSON.parse(text).videos);
  } catch {
    return false;
  }
};

async function poll(url, ok, timeoutMs, label, abortCheck) {
  const deadline = Date.now() + timeoutMs;
  let last = 'no attempt yet';
  while (Date.now() < deadline) {
    const abort = abortCheck?.();
    if (abort) throw new Error(abort);
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      const text = await res.text();
      if (ok(res, text)) return;
      last = `HTTP ${res.status}`;
    } catch (err) {
      last = String(err);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s waiting for ${label} (${url}). Last result: ${last}`);
}

function spawnLogged(command, args, logFile, extraEnv = {}) {
  const child = spawn(command, args, {
    cwd: repoRoot,
    env: { ...loadDotEnv(), ...process.env, ...extraEnv }, // real environment wins, like `set dotenv-load`
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true, // own process group, so teardown can kill the whole tree (npx -> client)
  });
  child.stdout.on('data', (d) => appendFileSync(logFile, d));
  child.stderr.on('data', (d) => appendFileSync(logFile, d));
  return child;
}

export default async function globalSetup() {
  // CI mode (or a manually started stack): the job script already runs the back + tunnel, we only wait.
  if (process.env.E2E_SKIP_SPAWN === '1') {
    await poll(`${baseURL}/api/refresh`, isApp, 90_000, `the app on the tunnel at ${baseURL}`);
    console.log(`[e2e] using externally managed stack at ${baseURL}`);
    await seed();
    return;
  }

  const token = process.env.TUNNELPP_TOKEN ?? loadDotEnv().TUNNELPP_TOKEN;
  if (!token) {
    throw new Error(
      'TUNNELPP_TOKEN is not set. Export it or put it in .env (see .env.example) — the e2e suite targets the public tunnel and never falls back to localhost.'
    );
  }
  if (!existsSync(BACK_BIN)) {
    throw new Error(
      `back server binary not found at ${BACK_BIN}. Build it first with \`just build-debug\` (the first build compiles vcpkg dependencies and is very slow).`
    );
  }
  if (!existsSync(DEV_SW)) {
    // the debug back serves /sw.js from build/sw.js (`just build-dev-sw`)
    const r = spawnSync('npx', ['rollup', '-c', 'front/rollup-sw-dev.config.js'], { cwd: repoRoot, stdio: 'inherit' });
    if (r.status !== 0 || !existsSync(DEV_SW))
      throw new Error('failed to build the dev service worker (build/sw.js) with `npx rollup -c front/rollup-sw-dev.config.js`');
  }

  const spawned = [];
  try {
    // Always spawn our own back on a free port with a fresh DATA_DIR: the e2e suite must never read or
    // write the dev database (build/vcpkg/Debug/data).
    const port = await freePort();
    const localBack = `http://127.0.0.1:${port}`;
    const dataDir = mkdtempSync(path.join(tmpdir(), 'simple-video-cms-e2e-data-'));
    console.log(`[e2e] starting the debug back server on ${localBack} (fresh DATA_DIR ${dataDir}) ...`);
    spawned.push(spawnLogged(BACK_BIN, [], BACK_LOG, { BACK_PORT: String(port), DATA_DIR: dataDir }));
    await poll(`${localBack}/api/refresh`, isApp, 60_000, `the local back server on ${localBack}`);

    // Same command as `just start-tunnel`, subdomain derived from the target URL ("video" by default).
    const subdomain = process.env.E2E_TUNNEL_SUBDOMAIN || new URL(baseURL).hostname.split('.')[0];
    console.log(`[e2e] starting tunnelpp client: wss://tunnel.ouyoka.dev subdomain "${subdomain}" -> ${localBack}`);
    const tunnel = spawnLogged(
      'npx',
      ['tunnelpp-client', '--server', 'wss://tunnel.ouyoka.dev', '--token', token, '--local', localBack, '--subdomain', subdomain],
      TUNNEL_LOG
    );
    spawned.push(tunnel);

    await poll(`${baseURL}/api/refresh`, isApp, 90_000, `the public tunnel ${baseURL}`, () => {
      if (tunnel.exitCode === null) return null;
      return (
        `the tunnelpp client exited with code ${tunnel.exitCode} before ${baseURL} answered — invalid TUNNELPP_TOKEN or subdomain "${subdomain}" already taken? ` +
        `Client log (${TUNNEL_LOG}):\n${existsSync(TUNNEL_LOG) ? readFileSync(TUNNEL_LOG, 'utf8').slice(-2000) : '(empty)'}`
      );
    });
    console.log(`[e2e] ${baseURL} is up`);

    // Seed through the tunnel itself: multipart uploads and compressed responses both work through the
    // tunnelpp proxy since 0.1.0-alpha.12 (tunnelpp issues #36 and #40).
    process.env.SEED_BASE_URL = baseURL;
    writeFileSync(stateFile, JSON.stringify({ pids: spawned.map((p) => p.pid), dataDir }));

    await seed();
  } catch (err) {
    for (const p of spawned) {
      try {
        process.kill(-p.pid, 'SIGKILL');
      } catch {
        try {
          p.kill('SIGKILL');
        } catch {}
      }
    }
    throw err;
  }
}
