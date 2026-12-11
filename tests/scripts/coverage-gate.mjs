// MR coverage gate: fail if this pipeline's aggregate coverage is lower than the last successful
// default-branch pipeline's. Usage: node tests/scripts/coverage-gate.mjs <coverage-summary.txt>
// Env: CI_API_V4_URL, CI_PROJECT_ID, CI_JOB_TOKEN, CI_DEFAULT_BRANCH (all set by GitLab),
//      COVERAGE_GATE_TOLERANCE (percentage points allowed below baseline, default 0.5)
import { readFileSync } from 'node:fs';

const current = Number(/([\d.]+)\s*%/.exec(readFileSync(process.argv[2], 'utf8'))?.[1]);
if (Number.isNaN(current)) {
  console.error(`could not parse a percentage from ${process.argv[2]}`);
  process.exit(1);
}
const tolerance = Number(process.env.COVERAGE_GATE_TOLERANCE ?? '0.5');

async function api(path) {
  const res = await fetch(`${process.env.CI_API_V4_URL}${path}`, { headers: { 'PRIVATE-TOKEN': process.env.CI_JOB_TOKEN } });
  if (!res.ok) throw new Error(`GET ${path} -> HTTP ${res.status}: ${await res.text()}`);
  return res.json();
}

// last successful pipeline of the default branch
const [basePipeline] = await api(
  `/projects/${process.env.CI_PROJECT_ID}/pipelines?ref=${encodeURIComponent(process.env.CI_DEFAULT_BRANCH)}&status=success&per_page=1`
);
if (!basePipeline) {
  console.warn(`[coverage-gate] no successful pipeline on ${process.env.CI_DEFAULT_BRANCH} yet — gate skipped`);
  process.exit(0);
}
const jobs = await api(`/projects/${process.env.CI_PROJECT_ID}/pipelines/${basePipeline.id}/jobs?per_page=100&include_retried=true`);
const summary = jobs.find((j) => j.name === 'coverage summary' && j.status === 'success' && j.coverage != null);
if (!summary) {
  console.warn(`[coverage-gate] no successful 'coverage summary' job in base pipeline ${basePipeline.id} — gate skipped`);
  process.exit(0);
}
const base = Number(summary.coverage);
console.log(
  `[coverage-gate] current ${current.toFixed(2)}% vs ${process.env.CI_DEFAULT_BRANCH}@${basePipeline.id} ${base.toFixed(2)}% (tolerance -${tolerance}pt)`
);
if (current < base - tolerance) {
  console.error(`[coverage-gate] FAIL: coverage dropped from ${base.toFixed(2)}% to ${current.toFixed(2)}% (allowed: -${tolerance}pt)`);
  process.exit(1);
}
console.log('[coverage-gate] OK');
