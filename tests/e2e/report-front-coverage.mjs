import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import libCoverage from 'istanbul-lib-coverage';
import libReport from 'istanbul-lib-report';
import reports from 'istanbul-reports';
import v8toIstanbul from 'v8-to-istanbul';
import { repoRoot } from '../../scripts/helpers.js';
import { baseURL } from './base-url.mjs';

const rawDir = path.join(repoRoot, 'coverage/front-e2e/raw');
const outDir = path.join(repoRoot, 'coverage/front-e2e');

// Map a reported file to a repo-relative path, or null to drop it (node_modules, browser internals).
// - with an inline sourcemap, v8-to-istanbul reports the map sources (e.g. ".../front/index.js")
// - without one (dev server serves front/ files one by one), the path is the script URL: resolve its
//   pathname against the repo root, front/ and build/
function normalizeFile(file, url) {
  const m = /(?:^|\/)(front|back|common)\//.exec(file);
  if (m) return path.normalize(file.slice(m.index + (m[0].startsWith('/') ? 1 : 0)));
  try {
    const pathname = new URL(url).pathname;
    for (const base of [repoRoot, path.join(repoRoot, 'front'), path.join(repoRoot, 'build')]) {
      const abs = path.join(base, pathname);
      if (existsSync(abs)) return path.relative(repoRoot, abs);
    }
  } catch {
    // not an http url (anonymous script) — drop
  }
  return null;
}

// Convert the raw V8 coverage dumped by tests/e2e/test.js into coverage/front-e2e/lcov.info.
// Only scripts served by our app are kept (baseURL origin or the local back); Chromium-only by design.
export default async function reportFrontCoverage() {
  if (!existsSync(rawDir)) {
    console.warn('[e2e] no front coverage raw dir — the chromium project did not run?');
    return;
  }
  const origins = [new URL(baseURL).origin, 'http://127.0.0.1'];
  const merged = libCoverage.createCoverageMap({});
  for (const name of readdirSync(rawDir)) {
    const entries = JSON.parse(readFileSync(path.join(rawDir, name), 'utf8'));
    for (const entry of entries) {
      if (!entry.source || !entry.url.startsWith('http')) continue;
      if (!origins.some((o) => entry.url.startsWith(o))) continue;
      // third-party code: excluded from the report, and its external .map refs would crash load()
      if (entry.url.includes('/node_modules/')) continue;
      try {
        // v8-to-istanbul v9: sources is an object; the inline sourcemap in entry.source is picked up by load().
        // excludePath drops third-party code; load() can still throw on external .map refs of skipped files.
        const converter = v8toIstanbul(entry.url, 0, { source: entry.source }, (p) => p.includes('node_modules'));
        await converter.load();
        converter.applyCoverage(entry.functions);
        const istanbul = converter.toIstanbul();
        for (const [file, data] of Object.entries(istanbul)) {
          const norm = normalizeFile(file, entry.url);
          if (!norm) continue;
          merged.addFileCoverage({ ...data, path: norm });
        }
      } catch (err) {
        console.warn(`[e2e] skipping coverage entry ${entry.url}: ${err.message}`);
      }
    }
  }
  if (Object.keys(merged.data).length === 0) {
    console.warn('[e2e] front V8 coverage is empty');
    return;
  }
  mkdirSync(outDir, { recursive: true });
  const context = libReport.createContext({ dir: outDir, coverageMap: merged, defaultSummarizer: 'pkg' });
  reports.create('lcovonly').execute(context); // writes coverage/front-e2e/lcov.info
  console.log(`[e2e] front V8 coverage: ${Object.keys(merged.data).length} files -> coverage/front-e2e/lcov.info`);
}
