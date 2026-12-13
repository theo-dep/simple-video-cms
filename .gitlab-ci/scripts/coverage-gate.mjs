// MR coverage gate: fail if aggregate line coverage is below COVERAGE_GATE_MIN (default 80%).
// Usage: node .gitlab-ci/scripts/coverage-gate.mjs <coverage-summary.txt>
import { readFileSync } from 'node:fs';

const current = Number(/([\d.]+)\s*%/.exec(readFileSync(process.argv[2], 'utf8'))?.[1]);
if (Number.isNaN(current)) {
  console.error(`could not parse a percentage from ${process.argv[2]}`);
  process.exit(1);
}
const min = Number(process.env.COVERAGE_GATE_MIN ?? '80');
console.log(`[coverage-gate] current ${current.toFixed(2)}% vs minimum ${min}%`);
if (current < min) {
  console.error(`[coverage-gate] FAIL: coverage ${current.toFixed(2)}% is below the required minimum ${min}%`);
  process.exit(1);
}
console.log('[coverage-gate] OK');
