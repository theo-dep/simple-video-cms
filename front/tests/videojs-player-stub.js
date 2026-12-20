// Test stub for the 'videojs-player' specifier. In dev the importmap maps it
// to the raw front/videojs/videojs-player.js entry, in prod to the rollup bundle;
// vitest resolves neither, so it aliases the specifier here (vitest.config.js).
// Tests that exercise the component mock this module with vi.mock.
export function createHlsSessionLoader() {
  return class StubSessionLoader {};
}
