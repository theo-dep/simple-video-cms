# Browser support

The front supports the [Video.js 10](https://videojs.org/docs/framework/html/) minimum versions. The player uses the
Neutral skin, so the **main versions** apply: the Compat skin's older reach (Safari 15.4) is not supported — below the
main versions the packaged skins lose focus states, layout or colors.

| Browser            | Minimum version | Set by                                             |
| ------------------ | --------------- | -------------------------------------------------- |
| Chrome, Edge       | 111             | `color-mix()`, `oklch()`                           |
| Firefox            | 121             | `:has()`                                           |
| Safari, Safari iOS | 16.4            | ES2022 syntax, `adoptedStyleSheets` (the JS floor) |

## Consequences for the code

- The app bundle and `sw.js` are both built with an ES2022 target (`front/rollup.config.js`,
  `front/rollup-sw-dev.config.js`).
- APIs available at these minimums are used **without guards or polyfills**: `Promise.allSettled` (Safari 13),
  `form.requestSubmit()` (Safari 16) and unprefixed `fullscreenchange` (Safari 16.4). The legacy fallbacks
  (allSettled polyfill, `requestSubmit` fallback, es2017 service worker target) were removed when the floor was
  raised: do not reintroduce them.
- An API newer than the floor must be feature-detected before use, or not used. The MSE rewind feature-detects
  `requestVideoFrameCallback` (Firefox 132, above the Firefox 121 floor) and falls back to timer-paced seeks; native HLS
  does not use it.
- `navigator.storage.estimate()` is feature-detected because
  [MDN/Browser Compat Data](https://github.com/mdn/browser-compat-data/blob/main/api/StorageManager.json) places Safari
  support in 17, above the Safari 16.4 floor. When it is unavailable, the worker returns null quota fields and
  `StorageIndicator` shows used space without a progress bar.
- HLS playback runs through hls.js (MSE) with a native HLS fallback on iOS: see
  [video-streaming.md](video-streaming.md) and [video-session.md](video-session.md).

## Known issues and decisions

Status: **Planned** (a GitLab issue exists), **Later** (accepted improvement, no issue yet),
**Accepted** (known and intended for now), **Open** (not decided yet).

- **Open** — Rejection of `navigator.storage.estimate()` is not guarded: the worker posts an error response, but
  `refreshStorageInfo` leaves `storageInfo` null and `StorageIndicator` can keep its loading spinner. Hardening
  against runtime rejections, as opposed to an unavailable API, is not decided.
