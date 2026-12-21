# Video session

A video session is a short-lived, server-side token that every HLS playlist and segment request must carry (`?session=<id>`). It
makes bulk downloading of a video harder: being allowed to see a video (see the rights in
[video-streaming.md](video-streaming.md)) is not enough, segments must also be requested the way a real player does.
It is **not** the login session (`back/session.*`, cookie): both are checked on segment requests.

## Key files

- `back/videosession.h`, `back/videosession.cpp`: the `VideoSession` class (state, rules, expiry), with an
  injectable clock for the tests.
- `back/modules/video_user.cpp`: routes `add/start/reset/clear-video-session` and `video_segment`; one `VideoSession` instance is
  created in `server::start()` and shared by all requests; the handlers take the concrete `VideoSession`.
- `front/component/Video.js`: player side of the protocol. `front/videojs/hls-session-loader.js`: the hls.js fragment loader
  that carries the session on segment requests and holds them during seeks. `front/videojs/videojs-player.js`: the Video.js 10
  player entry (registers the elements, exposes the loader factory; served raw in dev through the importmap in
  `front/index.html`, bundled by rollup in prod — `scripts/gen-importmap.mjs` keeps the importmap in sync with
  the player module graph). `front/sw.js`: session re-attachment and offline download.
- Tests: `back/tests/test_videosession.cpp` (rules, with an injected clock), `back/tests/test_video_user.cpp`
  (routes, against the real `VideoSession`).

## State

Sessions live **in memory only** (lost on server restart) in a map keyed by `(session_id, video_id)`: a session id is
valid for a single video.

| Field           | Meaning                                                                   |
| --------------- | ------------------------------------------------------------------------- |
| `started`       | the player called `start-video-session` (user pressed play)               |
| `banned`        | a rule was broken: every later segment request of this session fails      |
| `last_segment`  | number of the last accepted segment, `-1` when none                       |
| `sink_count`    | number of large jumps (forward or backward) accepted since the last reset |
| `created_at`    | creation time (logging only)                                              |
| `last_activity` | last accepted segment or session api call, drives expiry                  |

## Lifecycle

| Step    | Route (POST, `session` param except add) | Effect                                                      |
| ------- | ---------------------------------------- | ----------------------------------------------------------- |
| create  | `/api/add-video-session/<video_id>`      | new random id, fresh state, returned as `{"session": ...}`  |
| start   | `/api/start-video-session/<video_id>`    | `started = true`                                            |
| segment | `GET /api/video/<video_id>/<n>_<NNN>.ts` | `validate_segment_access` (rules below), 401 when rejected  |
| reset   | `/api/reset-video-session/<video_id>`    | `last_segment = -1`, `sink_count = 0` (called after a seek) |
| clear   | `/api/clear-video-session/<video_id>`    | session erased (page left, offline download finished)       |

All session routes require the video right. Create/start/segment also require a `/video/<id>` or `/sw.js` referer,
reset only accepts the video page referer, clear has no referer check (sent while leaving the page). Start, reset and
clear on an unknown session do nothing and still answer 200; they refresh `last_activity` when the session exists.
The routes that take a `session` param answer 400 when it is missing and 401 when it is empty (`?session=`).

The playlist request (`GET /api/video/<video_id>/playlist`) is also bound to the session: it needs the `session` param
(400 when missing) and the session must exist for this video (`VideoSession::has_session`, 401 otherwise). The returned
playlist carries `?session=<id>` on every segment line.

## Segment rules (`validate_segment_access`)

Before the session rules run, the server rejects segment requests carrying a `Range` header with 403: a real HLS player
never sends `Range` on a segment, downloaders do.

Checked in this order; a broken rule sets `banned`, which is **permanent** for the session:

1. Unknown session, banned session or unparsable segment name: rejected.
2. **Expiry**: no activity for more than 60 s, rejected and banned. A playing player fetches a segment every few seconds,
   so only a paused or dead player expires.
3. **Prefetch before play**: without `start`, segments are accepted until `last_segment` exceeds 3 (segments 0 to 4,
   the player's preload); the next request bans.
4. **Jumps**: a request more than 3 segments ahead or more than 2 segments behind `last_segment` counts as a jump.
   Two jumps are tolerated (`sink_count` 0 → 2), the third bans. `reset` clears the counter, so the front resets after
   every seek and normal seeking never bans.
5. Otherwise the segment is accepted: `last_segment` and `last_activity` are updated.

Expired sessions are purged at the start of every call, except the session being validated, so that it can be marked
banned and logged instead of silently disappearing.

## Front protocol (`front/component/Video.js`)

The player is Video.js 10 (`<cms-video-player>` + Neutral skin + `<hlsjs-video>`, registered by the `front/videojs/videojs-player.js`
entry). HLS plays through hls.js (MSE) whenever the browser supports it (`preferPlayback: 'mse'`): the adapter falls back to the
native HLS stack by itself when MSE is unavailable (iOS). Native HLS is never preferred: browsers whose native stack exists
(Chromium answers "maybe" to `canPlayType(HLS)`) fetch segments with a `Range` header, which the server rejects with 403, and
native HLS drops the `?session=` query on iOS.

- On mount: create a session (max 3 s wait so offline playback is not blocked), pass it in the playlist URL, send it to
  the service worker (`swApi.setVideoSession`) for iOS native HLS which drops query strings. If creation finishes after
  the timeout, update only the playlist `src` with the late session, preserving the source type and engine options.
- On `play`: `start` once per session. Mount, `play` and online recovery share the same pending creation, so concurrent
  callers cannot create duplicate sessions. After a pause of more than 50 s since the last session api call, a **new**
  session is created and started (the old one has expired server side); the hls.js fragment loader
  (`front/videojs/hls-session-loader.js`) puts the current session on every segment URL.
- On `seeking`: the loader holds each segment request only until its session `reset` completes, then releases the latest
  held request; a final `reset` still fires when the seek burst settles (300 ms debounce). Released requests therefore
  always follow a reset, even during arbitrary seek bursts, and an unbuffered long-press rewind can load frames without
  waiting for the hold to end. The loader re-applies the current session when releasing a held request, so a renewal
  while it was deferred cannot release it with a stale token. On native HLS (no loader hook) the reset fires immediately
  on the first seek of a burst — a reset sets `last_segment = -1`, so the next segment request is accepted without a jump
  check — and then only when the burst settles: a native long-press rewind costs two resets per hold instead of one per tick.
- When back online without a session: create and start one; on native HLS the playlist is loaded again so its segment
  uris carry the session. On unmount: `clear` the current session and forget it in the service worker. A creation that
  completes after unmount is cleared server-side and is never published to the service worker.
- Offline download (`front/sw.js`): creates and starts its own session, downloads the playlist and every segment in
  order, then clears the session.

## Native HLS user-only ban reproduction scenario

The native reset ordering has **not** been reproduced as a ban on a physical iPhone. This scenario uses only touch
gestures on the physical device. No console, synthetic events or programmatic `currentTime` writes are part of the test.

1. Use a physical iPhone on the native-HLS configuration and a video at least five minutes long. Open the video through
   the public tunnel, press play and let it advance for at least 30 seconds. Confirm `started=true` in the back log so
   that a later ban cannot be confused with the prefetch-before-play rule. A desktop browser or an MSE test double is not
   evidence for this scenario.
2. Show the player controls with a tap if they are hidden. Touch and hold the timeline thumb.
3. **Without lifting the finger**, drag continuously between distant positions, for example 80% → 10% → 90% → 5% → 80%
   of the duration. Change direction at least four times over several seconds and do not pause for 300 ms or more between
   movements. The Neutral time slider throttles drag value changes to 100 ms by default, shorter than the 300 ms reset
   debounce, so a continuous drag keeps `state.isSeeking` true and postpones the final reset.
4. Release the finger and inspect the back log. A positive reproduction requires at least three non-adjacent segment
   requests without an intervening successful reset, followed by `banned=true` and subsequent 401 responses. Capture
   reset and segment timestamps; HTTP 200 responses alone do not establish their order.
5. If requests are coalesced, aborted before reaching the server, or a reset interleaves, record a negative attempt and
   repeat with a fresh session. If repeated continuous scrubbing never produces a ban, the issue is not demonstrated as
   a realistic user bug and no service-worker or protocol redesign is justified by this scenario.

## Concurrency

All mutations take `_mutex` (a `std::shared_mutex`, used only in exclusive mode). Purging and the operation itself take
the lock separately, which is fine because each step re-looks up the session.

## Pitfalls when changing this

- Never set `preferPlayback: 'native'` on the player source: browsers with a native HLS stack (Chromium included) fetch
  segments with a `Range` header, which `video_segment` rejects with 403. MSE (hls.js) is the only engine that follows the
  session protocol; the adapter falls back to native HLS alone when MSE is unavailable (iOS), where the service worker
  re-attaches the session.
- The 60 s server expiry (`VideoSession::duration`) and the 50 s front renewal (`SESSION_RENEW_AFTER_MS`) go together:
  the front must renew before the server expires.
- The thresholds (`not_started_segment_number`, `max_segment_number`, `min_segment_number`, `max_sink_number`) are tied
  to the 6 s HLS segment duration and to the player buffering. Tightening them bans real players; check the seek flow
  and the offline download.
- Any new way of requesting segments (prefetching, another player, download feature) must follow the protocol, or it
  will be banned after a few requests.
- `add_session` returns a reference to the key stored in the map after releasing the lock: copy it immediately (as
  `server::add_video_session` does).
- Rules are unit tested with an injected clock (`VideoSession(Clock)`): add a test there for any rule change.

## Known issues and decisions

Status: **Planned** (a GitLab issue exists), **Later** (accepted improvement, no issue yet),
**Accepted** (known and intended for now), **Open** (not decided yet).

- **Open** — Native HLS reset/segment ordering has not been reproduced as a ban on a physical iPhone. The immediate reset
  is not awaited and the page cannot hold native requests. Use the user-only timeline-scrub scenario above before
  considering a service-worker or protocol change. Console-driven seeks are not accepted as evidence of a user bug.
- **Later** — Exclude `HEAD` requests from the video session checks. cpp-httplib dispatches `HEAD` requests to the
  `GET` handlers (verified in `httplib.h`): the offline download sends a `HEAD` for every segment (size estimate) before
  the `GET`s, so these `HEAD`s go through `validate_segment_access` and the `GET` restarting at segment 0 counts as one
  backward jump. It works today (one jump is tolerated) but is fragile.
- **Accepted** — Segments served from the service worker cache (`CACHE_VIDEOS`) never reach the server, so
  `last_segment` can lag behind the player and the next network segment may count as a forward jump. Never observed in
  practice.
- **Accepted** — A session banned for a reason other than expiry is never replaced by the front: the user has to reload
  the page. Intended, a banned user is not helped.
