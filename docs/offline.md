# Offline and PWA

The front is a PWA: a Workbox service worker (`front/sw.js`) caches the app shell, the API, thumbnails and videos, so the app keeps
working without network and users can download videos for offline viewing.

## Pieces

| File                                  | Role                                                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `front/sw.js`                         | The service worker: routing strategies, offline video downloads, bookmark queue, cache cleanup.              |
| `front/utils/storageInfo.js`          | Storage estimate fallback and quota-available check, with unit tests.                                        |
| `front/store/wb.js`                   | Registers the worker (`workbox-window`), update prompt, `swReady`, `swApi` (one wrapper per message).        |
| `front/store/cache.js`                | Signals `cache.videos` (downloads), `cache.autoVideos` (auto-cached), `cache.storageInfo`.                   |
| `front/store/offline.js`              | `apiOffline` signal, set by `api.js` (`api-offline` event) and `OfflineWatcher`.                             |
| `front/component/App.js`              | Calls `initWorkbox()`, enables video caching only when logged in (re-run on `swControllerVersion`).          |
| `front/component/OfflineWatcher.js`   | Offline banner; on `online`: dispatches `retry-fetches` (see `hook/useLoader.js`), replays bookmarks.        |
| `front/component/CacheVideoButton.js` | Download / remove a video for offline viewing.                                                               |
| `front/pages/Downloads.js`            | Merges downloads and auto-cached videos (`mergeDownloads`), with `StorageIndicator` and `ClearCacheButtons`. |
| `front/component/Video.js`            | Sends the current video session to the worker (`swApi.setVideoSession`).                                     |

The page never talks to the worker with raw `postMessage`: every message goes through `swApi` in `store/wb.js`, and the worker
answers on the `MessageChannel` port with `<type>Response` (`{ success, ... }` or `{ success: false, error }`). Worker logs are
forwarded to the page as `SW_LOG` messages (`front/console.js`).

## Routing strategies (order matters in `sw.js`)

1. **Precached assets** (hashed bundles from the prod build): `CacheOnly` on the Workbox precache.
2. **Thumbnails** `/api/thumbnail/:id`: `StaleWhileRevalidate` in cache `thumbnails`.
3. **Downloaded videos** (id in the in-memory `offlineVideoIds` set): `CacheOnly` in `offline-videos-v1`. Must stay **before** the next route.
4. **Other videos** (playlist + `.ts` segments): `GatedCacheFirst` in `videos-v1`, a pass-through to the network while
   `videoCachingEnabled` is false (logged out).
5. **`/api/refresh`**: `NetworkFirst`, 3 s timeout (it gates the first render, must not stall).
6. **Bookmark POST**: `NetworkOnly`; on failure the request goes to a `workbox-background-sync` queue (24 h), replayed on worker
   start and by `swApi.replayBookmarks()` when the page comes back online (Background Sync alone is unreliable).
7. **Other `/api/*`**: `NetworkFirst`, 7 s timeout, cache `api-v1`.
8. **Navigations**: network with a 3 s timeout, fallback to the shell cached under `/` in cache `index`.
9. **Other non-API files** (icons...): `NetworkFirst` in `index`.

## Videos and the video session

Video requests need a server-side **video session** (`?session=`) and the server only accepts them when the `Referer` is the video
page or `/sw.js` (`request_from_video` / `request_from_sw` in `back/modules/video_user.cpp`). See `docs/video-session.md` for the server side.
The worker's invariant: **the session lives only in transit, never in a cache**.

- Cache keys drop `session` (`sessionlessCacheKey`) and cached playlists are rewritten without it (`playlistWithoutSession`).
  The sessionless body is shorter than the sessioned one, so the rewritten response gets fresh headers without the stale
  `Content-Length`.
- iOS native HLS drops the `?session=` query: the worker re-attaches the session the page sent with `setVideoSession` (`withVideoSession`).

**Download for offline** (`addVideoToOfflineCache`): create and start a dedicated video session, fetch the playlist, `HEAD` every
segment to estimate the size, refuse when the known available quota is below `size × 1.1`, then cache playlist + segments
under sessionless keys and write `meta-<id>` (id, title, playlist and segment URLs) in `offline-videos-meta-v1`. If the
estimate API is unavailable, quota fields are null and this precheck is skipped; `cache.put` remains the final guard against
`QuotaExceededError`. On failure the entries already written are deleted; the session is always cleared (`finally`).

**Two kinds of cached videos**: downloads (explicit, with metadata, survive "Clear cache") and auto-cached videos (filled while
watching, no metadata, listed by parsing `videos-v1`). "Clear cache" and "Clear downloads" delete one kind each.

## Builds and serving

- **Dev**: `just build-dev-sw` (`front/rollup-sw-dev.config.js`) builds `build/sw.js` with an empty precache manifest; the debug
  server serves it at `/sw.js` and sends `no-store` headers on everything.
- **Prod**: `front/rollup.config.js` runs `injectManifest` last, precaching `dist/**/*.{js,css,svg,png,woff,woff2}` except `sw.js`
  and `assets/**`. `sw.js` is bundled by esbuild with target `es2022`, like the app bundle (Safari 16.4+, see
  [browser-support.md](browser-support.md)).
- The server sends `/sw.js` and `index.html` with `Cache-Control: no-cache`, and hashed files (`name-<hash>.ext`) as
  `immutable` for one year.

## Update flow

`clientsClaim()` is on but `skipWaiting()` is **not** automatic: on Workbox `waiting`, `wb.js` asks the user to reload. If accepted it
sends `SKIP_WAITING`, and the page reloads on `controlling`. On `activate`, the worker deletes every cache not in `EXPECTED_CACHES`
and purges offline-video entries referenced by no metadata.

## Pitfalls when changing this

- Changing a cached format: bump the matching version constant (`VIDEOS_VERSION`, `API_VERSION`, `OFFLINE_CACHE_VERSION`) and keep
  `EXPECTED_CACHES` in sync, otherwise the new cache is deleted on activation.
- Never put the video session in a cache key or cached content.
- Async message work in the worker stays wrapped in `event.waitUntil`, and every worker wait in `wb.js` races a timeout:
  the worker can be stopped at any moment and `ready` may never settle.
- `App` must render even without a worker (`swReady` set on failure / unsupported browsers).
- Adding a worker message: handle it in `handleMessage` (`sw.js`) **and** add its wrapper to `swApi`.
- Worker routing in `sw.js` has no unit tests; the storage estimate/quota helper is covered by
  `front/tests/storageInfo.test.js`. Other front tests mock `swApi`: `front/tests/downloads.test.js`, `clearCache.test.js`,
  `storageIndicator.test.js`. Test worker changes manually in a release build (see README note on the service worker).

## Known issues and decisions

Status: **Planned** (a GitLab issue exists), **Later** (accepted improvement, no issue yet),
**Accepted** (known and intended for now), **Open** (not decided yet).

- **Later** — `offlineVideoIds` is filled asynchronously on worker start: a video request arriving before that may go
  to the network route instead of the downloaded copy. Acceptable for now; wait for the list to be loaded before
  routing video requests.
- **Accepted** — `front/component/App.js` unregisters the v1 `videoserviceworker.js` on every app load (added on
  2026-07-07, commit `34eee6f`). The cost is one `getRegistrations()` call per load. Keep it until **2027-07**, so that
  browsers which have not opened the app since the v1 era are cleaned up; then remove it.
