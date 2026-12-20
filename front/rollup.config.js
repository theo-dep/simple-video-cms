import { readFileSync, writeFileSync, unlinkSync, renameSync, readdirSync, existsSync, copyFileSync, mkdirSync } from 'fs';
import { nodeResolve } from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import terser from '@rollup/plugin-terser';
import { rollupPluginHTML as html } from '@web/rollup-plugin-html';
import babel from '@rollup/plugin-babel';
import replace from '@rollup/plugin-replace';
import { injectManifest } from 'rollup-plugin-workbox';
import { onwarn, babelTargets } from './rollup.shared.js';

// core-js is already ES5-compatible: polyfill injection into its own modules
// creates import cycles that break the commonjs plugin's lazy wrappers
const excludeCoreJs = [/node_modules[\\/]core-js[\\/]/];

// Video.js 10 player entry, built as its own bundle: the main bundle
// externalizes 'videojs-player' and maps it to the file emitted by this build.
// No babel: the @videojs packages already target these browsers.
const videojsPlayerEntry = {
  input: 'front/videojs/videojs-player.js',
  plugins: [nodeResolve({ browser: true }), commonjs()],
};

const SRC_HTML_FILE = 'index.html';
const SRC_HTML = `front/${SRC_HTML_FILE}`;
const PROD_HTML_FILE = 'index-prod.html';
const PROD_HTML = `front/${PROD_HTML_FILE}`;
const DIST_DIR = 'dist';

const BOOTSTRAP_ICONS_FILE = 'node_modules/bootstrap-icons/font/bootstrap-icons.css';
const FIXED_BOOTSTRAP_ICONS_FILE = 'node_modules/bootstrap-icons/font/bootstrap-icons-fixed.css';

// remove bootstrap-icons font url query string
{
  const bootstrapIconsContent = readFileSync(BOOTSTRAP_ICONS_FILE, 'utf-8');
  const fixedBootstrapIconsContent = bootstrapIconsContent.replace(/(\.\/fonts\/bootstrap-icons\.(woff2|woff))\?[^"']*/g, '$1');
  writeFileSync(FIXED_BOOTSTRAP_ICONS_FILE, fixedBootstrapIconsContent);
}

// prepare index.html without absolute path for html plugin
// and with bootstrap-icons fixed
{
  const src = readFileSync(SRC_HTML, 'utf-8');
  const prod = src
    .replace(/href="\/assets\//g, 'href="assets/')
    .replace(/href="\/manifest\.json"/g, 'href="manifest.json"')
    .replace(/src="\/index\.js"/g, 'src="index.js"')
    .replace(BOOTSTRAP_ICONS_FILE, FIXED_BOOTSTRAP_ICONS_FILE);
  writeFileSync(PROD_HTML, prod);
}

// copy manifest files to dist
{
  mkdirSync(`${DIST_DIR}/assets/icons`, { recursive: true });
  copyFileSync('front/manifest.json', `${DIST_DIR}/manifest.json`);
  const icons = readdirSync('front/assets/icons').filter((f) => !f.startsWith('apple-touch'));
  for (const icon of icons) {
    copyFileSync(`front/assets/icons/${icon}`, `${DIST_DIR}/assets/icons/${icon}`);
  }
}

function deleteProdHtmlFile() {
  return {
    name: 'delete-prod-html-file',
    closeBundle() {
      unlinkSync(FIXED_BOOTSTRAP_ICONS_FILE);
      unlinkSync(PROD_HTML);

      const distProd = `${DIST_DIR}/${PROD_HTML_FILE}`;
      if (existsSync(distProd)) {
        // build ends successfully
        renameSync(distProd, `${DIST_DIR}/${SRC_HTML_FILE}`);
      }
    },
  };
}

// ES2022 output: the app targets Safari 16.4+ (Video.js 10 minimum)
const terserOptions = {
  ecma: 2022,
  warnings: true,
  compress: { passes: 2 },
};

function createPlayerPathTracker() {
  let playerFileName = null;

  return {
    capturePlugin() {
      return {
        name: 'capture-player-path',
        writeBundle(_options, bundle) {
          const entry = Object.values(bundle).find((file) => file.type === 'chunk' && file.isEntry && file.name === 'videojs-player');
          if (!entry) throw new Error('No player entry found in the videojs-player bundle');
          playerFileName = entry.fileName;
        },
      };
    },

    pathsPlugin() {
      return {
        name: 'hash-paths',
        outputOptions(options) {
          if (!playerFileName) throw new Error('videojs-player must be emitted before the main bundle');
          options.paths = { ...options.paths, 'videojs-player': `./${playerFileName}` };
          return options;
        },
      };
    },
  };
}

const playerPathTracker = createPlayerPathTracker();

export default [
  // Video.js 10 player bundle, external to the main bundle.
  // inlineDynamicImports: one self-contained file so the main bundle can map
  // 'videojs-player' to the entry chunk (no facade/chunk split).
  {
    ...videojsPlayerEntry,
    onwarn,
    plugins: [...videojsPlayerEntry.plugins, terser({ ...terserOptions, module: true }), playerPathTracker.capturePlugin()],
    output: {
      dir: `${DIST_DIR}`,
      format: 'es',
      entryFileNames: '[name]-[hash].js',
      inlineDynamicImports: true,
    },
  },

  // Main Bundle
  {
    input: PROD_HTML,
    onwarn,
    output: {
      dir: DIST_DIR,
      format: 'es',
      sourcemap: true,
      assetFileNames: '[name]-[hash][extname]',
      entryFileNames: '[name]-[hash].js',
      chunkFileNames: '[name]-[hash].js',
    },
    external: ['videojs-player'],
    plugins: [
      playerPathTracker.pathsPlugin(),
      html({
        minify: true,
        minifyCss: true,
        externalAssets: ['manifest.json'],
        transformHtml: (html) => {
          return (
            html
              // remove importmap
              .replace(/<script type="importmap">[\s\S]*?<\/script>/, '')
              // restore absolute path from html plugin
              .replace(/href="(?:\.\/)?(\w)/g, 'href="/$1')
              .replace(/src="(?:\.\/)?(\w)/g, 'src="/$1')
          );
        },
      }),
      deleteProdHtmlFile(),
      replace({
        values: { __BUILD_ENV__: JSON.stringify('production') },
        preventAssignment: true,
        objectGuards: true,
      }),
      nodeResolve({
        browser: true,
        extensions: ['.js', '.mjs'],
      }),
      commonjs(),
      // After nodeResolve/commonjs, so bundled dependencies are transpiled too
      babel({
        babelHelpers: 'bundled',
        compact: true,
        exclude: excludeCoreJs,
        presets: [['@babel/preset-env', { ...babelTargets, useBuiltIns: 'usage', corejs: 3 }]],
        plugins: [
          [
            'babel-plugin-htm',
            {
              tag: 'html',
              import: 'htm/preact',
            },
          ],
        ],
      }),
      terser({
        ...terserOptions,
        module: true,
      }),
      // Workbox plugin: must be last, after asset-emitting plugins
      // sw.js is bundled by esbuild, not the pipeline above: keep it parseable
      // on Safari 11.1 (oldest with SW support). esbuild's "safari*" targets
      // wrongly reject destructuring, hence es2017.
      injectManifest(
        {
          swSrc: 'front/sw.js',
          swDest: `${DIST_DIR}/sw.js`,
          globDirectory: DIST_DIR,
          globPatterns: ['**/*.{js,css,svg,png,woff,woff2}'],
          globIgnores: ['sw.js', 'assets/**'],
          dontCacheBustURLsMatching: /-[a-zA-Z0-9_-]{8,}\./,
        },
        { esbuild: { target: 'es2017' } }
      ),
    ],
  },
];
