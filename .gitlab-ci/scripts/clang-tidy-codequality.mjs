#!/usr/bin/env node
// Convert clang-tidy text output into a GitLab Code Quality JSON report.
// Usage: clang-tidy-22 -p build/lint <files> 2>&1 | node .gitlab-ci/scripts/clang-tidy-codequality.mjs > gl-code-quality-back.json
// Input lines look like:
//   back/server.cpp:42:5: warning: unused variable 'x' [clang-analyzer-deadcode.DeadStores]

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const SEVERITY_MAP = {
  error: 'blocker',
  warning: 'major',
  note: 'info',
};

const input = readFileSync(0, 'utf8');
const report = [];
const seen = new Set();
const re = /^(.+?):(\d+):(\d+):\s+(error|warning|note):\s+(.+?)(?:\s+\[([^\]]+)\])?$/;

for (const line of input.split('\n')) {
  const m = line.match(re);
  if (!m) continue;
  const [, path, lineStr, , level, description, checkName] = m;
  const check = checkName || 'clang-tidy';
  const fingerprint = createHash('sha256').update(`${path}:${lineStr}:${check}:${description}`).digest('hex');
  if (seen.has(fingerprint)) continue;
  seen.add(fingerprint);
  report.push({
    description,
    check_name: check,
    fingerprint,
    severity: SEVERITY_MAP[level] ?? 'minor',
    location: {
      path: path.replace(/^\.\//, ''),
      lines: { begin: parseInt(lineStr, 10) },
    },
  });
}

console.log(JSON.stringify(report, null, 2));
