import { existsSync, readFileSync, rmSync } from 'node:fs';
import { stateFile } from '../../scripts/helpers.js';
import reportFrontCoverage from './report-front-coverage.mjs';

export default async function globalTeardown() {
  // runs in both modes (CI included, where there is no stateFile): raw V8 dumps -> coverage/front-e2e/lcov.info
  await reportFrontCoverage();
  if (!existsSync(stateFile)) return; // nothing spawned (E2E_SKIP_SPAWN mode)
  // pids/dataDir are absent when the state file only carries the per-run passwords (E2E_SKIP_SPAWN mode)
  const { pids = [], dataDir } = JSON.parse(readFileSync(stateFile, 'utf8'));
  for (const pid of pids) {
    try {
      process.kill(-pid, 'SIGTERM'); // process group (detached spawn)
    } catch {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {}
    }
  }
  await new Promise((r) => setTimeout(r, 1500));
  for (const pid of pids) {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
    }
  }
  rmSync(stateFile, { force: true });
  if (dataDir) {
    rmSync(dataDir, { recursive: true, force: true }); // the fresh e2e DATA_DIR is disposable
    console.log(`[e2e] removed temporary DATA_DIR ${dataDir}`);
  }
  if (pids.length) console.log(`[e2e] stopped spawned processes: ${pids.join(', ')}`);
}
