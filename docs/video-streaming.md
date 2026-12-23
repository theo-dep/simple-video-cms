# Video streaming

How a video goes from an admin upload to playback in the browser. Access control on top of it (one-time video
sessions, anti-scraping rules) is described in [video-session.md](video-session.md).

## Key files

- `back/video.h`, `back/video.cpp`: FFmpeg processing (`video::thumbnail`, `video::convert_to_hls`).
- `back/modules/admin/videos.cpp`: `admin_add_video` (upload), `admin_download_video`.
- `back/modules/video_user.cpp`: `video_playlist`, `video_segment`, `thumbnail`,
  helpers `has_video_right`, `request_from_video`, `request_from_sw`, `playlist_with_session`.
- `back/database.cpp`: storage paths (`video_path`, `hls_video_path`, `thumbnail_path`) and file reads.
- `front/component/Video.js`: Video.js 10 player (`front/videojs/videojs-player.js` entry, served raw in dev through the
  importmap and bundled by rollup in prod; `front/videojs/hls-session-loader.js` session loader;
  `front/videojs/long-press-rate.js` and `front/videojs/rotation-fullscreen.js` mobile behaviors).
  `front/pages/WatchVideo.js`: page that lazy-loads it.
- `front/sw.js`: service worker caching (online cache and offline downloads).

## Upload and processing

`POST /api/admin/add-video` (admin only, multipart form with `video` file and metadata) runs **synchronously in the
request**:

1. `video::thumbnail` decodes frames and picks a representative one with the FFmpeg `thumbnail` filter (among the first
   100 frames), scales it to fit 320x180, pads it with black to exactly 320x180 and encodes it as PNG (libpng).
2. `Database::add_video` inserts the row and writes the **original file**, unchanged, in `data/videos/<id>`.
3. `video::convert_to_hls` **remuxes** (no re-encoding: codec parameters are copied) every stream into HLS:
   6 s target segments, MPEG-TS, `independent_segments`, full playlist (`hls_list_size=0`). FFmpeg writes through
   custom IO callbacks (`hls_io_open/close`) into `data/videos/hls_<id>/<id>.m3u8` and `<id>_000.ts`, `<id>_001.ts`...
4. The thumbnail is written in `data/thumbnails/<id>`, then authors, tags and group/user rights are stored.

Steps are chained with `std::optional::and_then`: the first failure answers 500 "Fail to add the video".

Storage layout (under `data/`, next to `video.db`):

```
data/video.db
data/videos/<id>              original upload (served by /api/admin/download-video/<id>)
data/videos/hls_<id>/<id>.m3u8
data/videos/hls_<id>/<id>_NNN.ts
data/thumbnails/<id>
```

## Serving

| Route                                | Checks                                | Serves                                  |
| ------------------------------------ | ------------------------------------- | --------------------------------------- |
| `GET /video/<id>`                    | none (video must exist)               | `index.html` with SEO title / thumbnail |
| `GET /api/thumbnail/<id>`            | none                                  | thumbnail file                          |
| `GET /api/video/<id>/playlist`       | video right + referer + video session | playlist, `?session=` added to segments |
| `GET /api/video/<id>/<segment>`      | video right + referer + video session | `.ts` segment                           |
| `GET /api/admin/download-video/<id>` | admin                                 | original upload                         |

- **Video right** (`has_video_right`): admins see everything, a logged user needs a direct right, a group right or the
  video to be public, an anonymous visitor only sees videos with **no** user and group right at all (public videos).
- **Referer**: the request must come from the page `/video/<id>` or from `/sw.js`. It is a cheap anti hot-linking rule,
  not a security boundary (a client can forge it).
- **Video session** (playlist and segments): the request must carry a `?session=<id>` known to the server (400 when the
  param is missing, 401 when the session does not exist for this video).
- **Range** (segments only): a request carrying a `Range` header is rejected 403. A real HLS player never sends `Range`
  on a segment, downloaders do.
- The playlist on disk has no session; `playlist_with_session` appends `?session=<id>` to every non-comment line, so
  the player sends it back with each segment.

## Playback in the front

`Video.js` creates a video session (`/api/add-video-session`), then gives the player the playlist URL with that session.
Video.js 10 plays HLS with hls.js (MSE) whenever the browser supports it; the adapter falls back to the native HLS stack
when MSE is unavailable (iOS). The hls.js fragment loader
(`front/videojs/hls-session-loader.js`) always puts the current session on segment URLs and holds them during seeks (see
[video-session.md](video-session.md)); on native HLS (iOS drops the query string) the service worker re-attaches it
from an in-memory map filled by `swApi.setVideoSession`.

`<cms-video-player>` extends `videoFeatures` with `orientationLockFeature`. With `orientation-lock-type="auto"`, supported
browsers lock landscape or portrait from the video dimensions while fullscreen is active, then unlock on exit.
`<cms-video-neutral-skin>` subclasses the exported Neutral skin and clones its template to put a touch-specific center
`<media-gesture type="doubletap" action="togglePaused">` before the built-in center fullscreen binding. A short touch tap
therefore keeps Neutral's unregional `toggleControls` fallback and shows or hides the controls without changing playback.
A double tap in the center third toggles play/pause on touch, left and right double taps keep seeking, and mouse or pen
center double taps keep toggling fullscreen. Regions remain Video.js's native equal thirds (33/34/33), not the old mobile
overlay's 40/20/40 split. The shared recognizer cancels the delayed single tap on a double tap, gestures beginning on
interactive controls are ignored, and the native region boundaries and recognition timing are unchanged.

The player, its slotted content and the native video exposed as `hlsjs-video::part(video)` disable `user-select` and
`-webkit-touch-callout` so iOS Safari does not open its selection loupe or callout during touch and long-press gestures.

`<cms-long-press-rate>` adds touch/pen long-press after 300 ms, with the direction taken from the press position: the
right half sets rate 2 (restored on release), the left half rewinds at ×2 speed. A negative `playbackRate` is not
reliably supported by HTML media elements (Chrome and Firefox ignore it), so the rewind runs as repeated backward seeks.
On MSE, when `requestVideoFrameCallback` is available, the target position is 2× the elapsed hold time and each presented
frame schedules the next seek directly, without waiting for the fallback timer: slow frames are caught up by the
wall-clock target and only one frame callback is pending at a time. When the target cannot move, including at zero, a
50 ms retry keeps the clamp active if natural playback advances. Native HLS and browsers without that API keep the
fallback steps of 0.1 s every 50 ms. Each seek fires the usual `seeking` flow (on MSE a segment load is held only until
its session reset completes, so an unbuffered frame can load during the hold; on native HLS the reset fires once at the
start of the hold and once when it settles). Movement over 10 px, cancellation, window blur or disconnect stops the
gesture and cancels any pending frame callback or retry. Gestures beginning on interactive controls are ignored, and
short taps are handled by the tap bindings above rather than starting a long press.
`<cms-rotation-fullscreen enter-on-rotate exit-on-rotate>` is an experimental rotation spike: it requests fullscreen on
landscape only while playing, captures browser rejections, never exits a fullscreen entered manually, and re-checks the
orientation once a pending request resolves (a rotation back to portrait during the request exits again). Screen
orientation locking remains handled separately by `orientationLockFeature`.

The service worker caches playlists and segments **without** the session in their cache key (`CACHE_VIDEOS`, cache
first, when caching is enabled), and "offline" downloads fetch the whole playlist and every segment into
`CACHE_OFFLINE_VIDEOS`.

## Pitfalls when changing this

- Formats: there is no transcoding. A browser can only play what the uploaded codecs allow (in practice H.264/AAC in
  MP4). Supporting other codecs means re-encoding in `remux_to_hls`, which is far slower.
- Upload is synchronous and the whole file is kept in memory (`req.form.get_file("video").content`), several times
  (upload, thumbnail decoding, remux). Large uploads cost RAM and block the request for the whole conversion.
- Segment names are a contract between three places: the FFmpeg pattern `<id>_%03d.ts` (`video.cpp`), the segment number
  parsing in `VideoSession::validate_segment_access` (digits between the last `_` and the last `.`) and the service worker
  regex `VIDEO_SEGMENT_PATTERN` (`\d+_\d+\.ts`). Change them together.
- Reading a missing playlist/segment/thumbnail file of an existing video throws (tests document this): the server answers
  500 through its exception handler, not 404.
- Any change of route or playlist format must be mirrored in `front/api.js`, `front/component/Video.js` and
  `front/sw.js` (cache keys strip `?session=`).

## Known issues and decisions

Status: **Planned** (a GitLab issue exists), **Later** (accepted improvement, no issue yet),
**Accepted** (known and intended for now), **Open** (not decided yet).

- **Accepted** — The custom Neutral skin depends on Video.js's internal template markup. It intentionally throws when
  the center fullscreen double-tap gesture is missing (`front/videojs/videojs-player.js:20-24`) instead of silently
  registering touch gestures in the wrong order. Treat this as a fail-fast dependency check: revalidate the selector
  and gesture tests on every Video.js upgrade; do not replace it with a silent fallback.
- **Later** — The thumbnail is PNG-encoded but served with `Content-Type: image/jpeg` (`server::thumbnail`). Browsers
  sniff it so it works; switch to `image/png`.
- **Later** — When a step after `Database::add_video` fails (conversion, thumbnail, rights), the video row and files
  already written are not removed. Add a cleanup on failure.
- **Open** — Automatic fullscreen on rotation is a spike. Browser user-activation rules can reject the request; validate
  the behavior on physical Android and iOS devices before treating it as stable. _Target: next mobile release._
- **Open** — iPhone Safari uses native video fullscreen and replaces the custom controls with system UI. Investigate a
  custom "full-window" presentation if Neutral controls must remain visible; no fallback is implemented yet. _Target: after rotation spike is validated._
