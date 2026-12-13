// Aggregate several cobertura XML reports into one line-coverage percentage.
// Reports are merged at the line level (max hits per file:line across reports), so lines measured
// by several jobs (e.g. back code covered both by unit tests and e2e) are not counted twice.
// Usage: node .gitlab-ci/scripts/coverage-summary.mjs <report1.xml> [report2.xml ...]
// Prints "lines: XX.XX%" in the form the GitLab `coverage:` regex expects.
import { readFileSync } from 'node:fs';

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('usage: node .gitlab-ci/scripts/coverage-summary.mjs <report.xml> [report2.xml ...]');
  process.exit(1);
}

// key: "<filename>:<line number>" -> max hits seen across all reports
const lineHits = new Map();

for (const file of files) {
  const xml = readFileSync(file, 'utf8');
  if (!/<coverage\b/.test(xml)) {
    console.error(`no <coverage> root element found in ${file}`);
    process.exit(1);
  }
  let found = 0;
  const classRe = /<class\b[^>]*>([\s\S]*?)<\/class>/g;
  let cm;
  while ((cm = classRe.exec(xml)) !== null) {
    const attrs = cm[0].slice(0, cm[0].indexOf('>') + 1);
    const fileAttr = /\bfilename="([^"]*)"/.exec(attrs);
    if (!fileAttr) continue;
    const filename = fileAttr[1];
    // class-level <lines> come after </methods>; ignore the per-method <lines> duplicates
    let body = cm[1];
    const methodsEnd = body.lastIndexOf('</methods>');
    if (methodsEnd !== -1) body = body.slice(methodsEnd + '</methods>'.length);
    const lineRe = /<line\b[^>]*\/>/g;
    let lm;
    while ((lm = lineRe.exec(body)) !== null) {
      const tag = lm[0];
      const num = /\bnumber="(\d+)"/.exec(tag);
      const hits = /\bhits="(\d+)"/.exec(tag);
      if (!num || !hits) continue;
      const key = `${filename}:${num[1]}`;
      const h = Number(hits[1]);
      if (!lineHits.has(key) || h > lineHits.get(key)) lineHits.set(key, h);
      found++;
    }
  }
  if (found === 0) {
    console.error(`no <line> entries found in ${file}`);
    process.exit(1);
  }
}

let linesValid = 0;
let linesCovered = 0;
for (const hits of lineHits.values()) {
  linesValid++;
  if (hits > 0) linesCovered++;
}
const pct = linesValid === 0 ? 0 : (100 * linesCovered) / linesValid;
console.log(`lines:${pct.toFixed(2)}%`);
