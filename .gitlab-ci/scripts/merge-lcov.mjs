// Merge several lcov files into one (hits per DA line are summed, like `lcov -a`).
// Usage: node .gitlab-ci/scripts/merge-lcov.mjs <out.lcov> <in1.lcov> [in2.lcov ...]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const [out, ...inputs] = process.argv.slice(2);
// strict on purpose: every input must exist — a missing front lcov means the chromium project produced
// no V8 coverage and the e2e coverage report would silently cover the back only
if (!out || inputs.length === 0 || inputs.some((f) => !existsSync(f))) {
  console.error(
    `usage: node .gitlab-ci/scripts/merge-lcov.mjs <out.lcov> <in1.lcov> [in2.lcov ...] — missing: ${inputs.filter((f) => !existsSync(f)).join(', ') || 'none'}`
  );
  process.exit(1);
}

// file path -> Map<line, hits>
const files = new Map();
for (const input of inputs) {
  let file = null;
  const lines = new Map();
  const flush = () => {
    if (file === null) return;
    const acc = files.get(file) ?? new Map();
    for (const [line, hits] of lines) acc.set(line, (acc.get(line) ?? 0) + hits);
    files.set(file, acc);
  };
  for (const raw of readFileSync(input, 'utf8').split(/\r?\n/)) {
    if (raw.startsWith('SF:')) {
      flush();
      file = raw.slice(3);
      lines.clear();
    } else if (raw.startsWith('DA:')) {
      const [line, hits] = raw.slice(3).split(',').map(Number);
      lines.set(line, (lines.get(line) ?? 0) + hits);
    } else if (raw === 'end_of_record') {
      flush();
      file = null;
    }
  }
  flush();
}

const outLines = ['TN:'];
for (const [file, lines] of files) {
  outLines.push(`SF:${file}`);
  for (const [line, hits] of [...lines.entries()].sort((a, b) => a[0] - b[0])) outLines.push(`DA:${line},${hits}`);
  outLines.push('end_of_record');
}
writeFileSync(out, outLines.join('\n') + '\n');
console.log(`merged ${inputs.length} lcov files (${files.size} files) -> ${out}`);
