// Shared by front/rollup.config.js (prod) and front/rollup-sw-dev.config.js (dev service worker).

// Safari 16.4+: oldest browser Video.js 10 supports
export const babelTargets = { targets: 'safari 16.4' };

// Fail the build on unresolved imports: rollup otherwise externalizes them silently.
export const onwarn = (warning, warn) => {
  if (warning.code === 'UNRESOLVED_IMPORT') {
    throw new Error(`Unresolved import: ${warning.message}`);
  }
  warn(warning);
};
