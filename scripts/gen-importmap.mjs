#!/usr/bin/env node
// Generates importmap entries for any dependency loaded directly by the
// browser in development, and checks or updates the importmap in
// front/index.html.
//
// In development the back serves front/ sources at / and node_modules/ at
// /node_modules, and the browser resolves bare specifiers through the
// importmap — no bundler. In production rollup builds the bundles and the
// importmap is stripped, so these entries only matter for dev.
//
// Usage (from the repository root):
//   node scripts/gen-importmap.mjs <entry>...                     print the entries as JSON
//   node scripts/gen-importmap.mjs <entry>... --check             verify and report unused entries
//   node scripts/gen-importmap.mjs <entry>... --write             merge them into front/index.html
//   node scripts/gen-importmap.mjs <entry>... --write --prune     replace them and remove unused entries
//
// Entry forms:
//   @scope/pkg/subpath   bare specifier, resolved through the package exports
//   path/to/file.js      source file, walked for its own imports (not mapped)
//   alias=path/file.js   maps the bare specifier "alias" to that source file
//
// The script walks the module graph of every entry — relative imports, and
// bare specifiers resolved through package exports (default condition) — and
// maps each bare specifier found to the file the browser must load:
// /node_modules/<path> for packages, /<path> for files under front/.
//
// Example, with every application entry point so cleanup cannot remove another graph:
//   node scripts/gen-importmap.mjs front/index.js videojs-player=front/videojs/videojs-player.js --check
//
// Run it after bumping a dependency loaded through the importmap: a new or
// renamed bare specifier otherwise breaks the page at runtime in dev with a
// module resolution error. Every run reports existing entries outside the
// generated graph. --check fails for warnings, drift and unused entries;
// --write --prune refuses to clean an incomplete graph.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';

const ROOT = process.cwd();
const NM = join(ROOT, 'node_modules');
const FRONT = join(ROOT, 'front');

const args = process.argv.slice(2);
let check = false;
let write = false;
let prune = false;
let HTML_FILE = join(FRONT, 'index.html');
const entries = [];
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--check') check = true;
  else if (arg === '--write') write = true;
  else if (arg === '--prune') prune = true;
  else if (arg === '--html') HTML_FILE = join(ROOT, args[++i]);
  else entries.push(arg);
}

if (!entries.length || (prune && !write)) {
  console.error('usage: node scripts/gen-importmap.mjs <entry>... [--check|--write [--prune]] [--html file]');
  process.exit(1);
}

function pickCondition(obj, star) {
  for (const condition of ['default', 'import', 'development', 'node', 'require']) {
    if (obj[condition] === undefined) continue;
    let target = obj[condition];
    if (typeof target === 'object' && target !== null) target = pickCondition(target, star);
    if (typeof target === 'string') return star !== undefined ? target.replaceAll('*', star) : target;
  }
  throw new Error('no usable export condition');
}

// Resolve a bare specifier through the package exports, the same way the
// browser importmap will: exact file path, default condition.
function resolveBare(spec) {
  const parts = spec.split('/');
  const pkgName = parts[0].startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
  const sub = spec.slice(pkgName.length);
  const pkg = JSON.parse(readFileSync(join(NM, pkgName, 'package.json'), 'utf8'));
  const key = '.' + sub;
  const exp = pkg.exports;
  if (!exp) return join(NM, pkgName, pkg.workbox?.primaryBuild || pkg.module || pkg.main || 'index.js');
  let target = typeof exp === 'string' ? (key === '.' ? exp : undefined) : exp[key];
  if (target === undefined && typeof exp === 'object') {
    for (const [pattern, value] of Object.entries(exp)) {
      if (!pattern.includes('*')) continue;
      const [prefix, suffix] = pattern.split('*');
      if (key.startsWith(prefix) && key.endsWith(suffix) && key.length >= prefix.length + suffix.length) {
        const star = key.slice(prefix.length, key.length - suffix.length);
        target = typeof value === 'string' ? value.replaceAll('*', star) : pickCondition(value, star);
        break;
      }
    }
  }
  if (target === undefined) throw new Error(`no export for ${spec}`);
  if (typeof target === 'object' && target !== null) target = pickCondition(target);
  return join(NM, pkgName, target);
}

// URL the dev server serves a file at: /node_modules/<path> for packages,
// /<path> for sources under front/.
function fileUrl(file) {
  if (file.startsWith(NM + '/')) return '/node_modules/' + relative(NM, file);
  if (file.startsWith(FRONT + '/')) return '/' + relative(FRONT, file);
  throw new Error(`cannot map ${relative(ROOT, file)}: outside node_modules/ and front/`);
}

// Remove comments without touching string literals, so examples and JSDoc
// imports are not mistaken for runtime dependencies.
function stripComments(source) {
  let result = '';
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;

  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    const next = source[i + 1];
    if (lineComment) {
      if (char === '\n' || char === '\r') {
        lineComment = false;
        result += char;
      }
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') {
        blockComment = false;
        i++;
      } else if (char === '\n' || char === '\r') {
        result += char;
      }
      continue;
    }
    if (quote) {
      result += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '/' && next === '/') {
      lineComment = true;
      i++;
      continue;
    }
    if (char === '/' && next === '*') {
      blockComment = true;
      result += ' ';
      i++;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') quote = char;
    result += char;
  }
  return result;
}

const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)["']([^"']+)["']/g;

function importedSpecifiers(file) {
  const source = stripComments(readFileSync(file, 'utf8'));
  return [...source.matchAll(IMPORT_RE)].map((m) => m[1]);
}

function resolveFile(spec, fromFile) {
  let target = normalize(join(dirname(fromFile), spec));
  if (!existsSync(target)) {
    if (existsSync(`${target}.js`)) target = `${target}.js`;
    else if (existsSync(join(target, 'index.js'))) target = join(target, 'index.js');
  }
  return target;
}

// Walk the module graph from each entry and collect every bare specifier the
// browser will ask the importmap for.
function collect() {
  const seen = new Set();
  const bare = new Map();
  const warnings = [];
  const queue = [];

  for (const entry of entries) {
    const alias = entry.includes('=') ? entry.slice(0, entry.indexOf('=')) : null;
    const spec = alias ? entry.slice(entry.indexOf('=') + 1) : entry;
    if (alias) {
      const file = normalize(join(ROOT, spec));
      if (!existsSync(file)) {
        warnings.push(`alias ${alias}: missing file ${spec}`);
        continue;
      }
      try {
        bare.set(alias, file);
      } catch (err) {
        warnings.push(err.message);
      }
      queue.push(file);
    } else if (spec.startsWith('.') || spec.startsWith('/') || existsSync(normalize(join(ROOT, spec)))) {
      queue.push(normalize(join(ROOT, spec)));
    } else {
      try {
        const resolved = resolveBare(spec);
        bare.set(spec, resolved);
        queue.push(resolved);
      } catch (err) {
        warnings.push(`entry ${spec}: ${err.message}`);
      }
    }
  }

  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!existsSync(file)) {
      warnings.push(`missing file ${relative(ROOT, file)}`);
      continue;
    }
    if (!/\.(js|mjs)$/.test(file)) continue;
    for (const spec of importedSpecifiers(file)) {
      // skip template literals and other false positives inside strings
      if (spec.includes('$') || spec.includes('{') || spec.includes(' ')) continue;
      if (spec.startsWith('.')) {
        const target = resolveFile(spec, file);
        if (!existsSync(target)) {
          warnings.push(`unresolved relative import ${spec} in ${relative(ROOT, file)}`);
          continue;
        }
        queue.push(target);
      } else if (!spec.startsWith('/') && !spec.startsWith('data:') && !spec.startsWith('http') && !spec.startsWith('node:')) {
        if (bare.has(spec)) continue;
        try {
          const resolved = resolveBare(spec);
          bare.set(spec, resolved);
          queue.push(resolved);
        } catch {
          warnings.push(`unresolved bare specifier ${spec} in ${relative(ROOT, file)}`);
        }
      }
    }
  }
  return { bare, warnings, fileCount: seen.size };
}

function readImportmap() {
  const html = readFileSync(HTML_FILE, 'utf8');
  const match = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  if (!match) throw new Error(`no importmap found in ${relative(ROOT, HTML_FILE)}`);
  return { html, imports: JSON.parse(match[1]).imports };
}

const { bare, warnings, fileCount } = collect();
const generated = {};
for (const [spec, file] of [...bare.entries()].sort()) {
  try {
    generated[spec] = fileUrl(file);
  } catch (err) {
    warnings.push(err.message);
  }
}

const existing = existsSync(HTML_FILE) ? readImportmap() : null;
if ((check || write) && !existing) throw new Error(`no importmap found in ${relative(ROOT, HTML_FILE)}`);
const imports = existing?.imports ?? {};
const unused = Object.entries(imports).filter(([spec]) => generated[spec] === undefined);

for (const warning of warnings) console.warn(`warning: ${warning}`);
for (const [spec, path] of unused) console.warn(`unused entry: ${spec} -> ${path}`);
console.error(`graph: ${fileCount} files, ${Object.keys(generated).length} importmap entries`);

const problems = [...warnings];
for (const [spec, path] of Object.entries(generated)) {
  if (imports[spec] === undefined) problems.push(`missing entry: ${spec} -> ${path}`);
  else if (imports[spec] !== path) problems.push(`stale entry: ${spec} is ${imports[spec]}, expected ${path}`);
}
for (const [spec, path] of unused) problems.push(`unused entry: ${spec} -> ${path}`);

if (check && problems.length) {
  for (const problem of problems) console.error(problem);
  console.error(`run with all entry points and --write --prune to update ${relative(ROOT, HTML_FILE)}`);
  process.exit(1);
}

if (write) {
  if (prune && warnings.length) {
    console.error('refusing to prune with an incomplete module graph');
    process.exit(1);
  }
  const merged = prune ? generated : { ...imports, ...generated };
  const match = existing.html.match(/([ \t]*)<script type="importmap">[\s\S]*?<\/script>/);
  const indent = match ? match[1] : '';
  const json = JSON.stringify({ imports: merged }, null, 2)
    .split('\n')
    .map((line) => indent + '  ' + line)
    .join('\n');
  const updated = existing.html.replace(
    /[ \t]*<script type="importmap">[\s\S]*?<\/script>/,
    `${indent}<script type="importmap">\n${json}\n${indent}</script>`
  );
  writeFileSync(HTML_FILE, updated);
  console.log(`updated ${relative(ROOT, HTML_FILE)} (${Object.keys(merged).length} entries ${prune ? 'pruned' : 'merged'})`);
} else if (check) {
  console.log('importmap is in sync');
} else {
  console.log(JSON.stringify(generated, null, 2));
}
