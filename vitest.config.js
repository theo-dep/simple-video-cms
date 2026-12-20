import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // 'videojs-player' resolves through the dev importmap (raw entry) or the
      // prod rollup bundle, never through node_modules: alias the specifier so
      // vitest can resolve it (tests mock it with vi.mock)
      'videojs-player': new URL('./front/tests/videojs-player-stub.js', import.meta.url).pathname,
    },
  },
  test: {
    environment: 'jsdom',
    include: ['front/**/*.test.js'],
    setupFiles: ['front/tests/setup.js'],
  },
});
