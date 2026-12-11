import { videojsEntries, onwarn } from './rollup.shared.js';

export default videojsEntries.map((entry) => ({
  ...entry,
  onwarn,
  // inline sourcemaps so the e2e V8 coverage (page.coverage + v8-to-istanbul) can be mapped back to
  // front/ sources without fetching .map files over HTTP
  output: { dir: 'build/', format: 'es', sourcemap: 'inline' },
}));
