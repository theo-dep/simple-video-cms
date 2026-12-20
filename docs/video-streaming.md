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
  importmap and bundled by rollup in prod; `front/videojs/hls-session-loader.js` session loader.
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
Video.js 10 plays HLS with hls.js (MSE), except on Safari where the native HLS stack is used. The hls.js fragment loader
(`front/videojs/hls-session-loader.js`) always puts the current session on segment URLs and holds them during seeks (see
[video-session.md](video-session.md)); on native HLS (iOS drops the query string) the service worker re-attaches it
from an in-memory map filled by `swApi.setVideoSession`.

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

- **Later** — The thumbnail is PNG-encoded but served with `Content-Type: image/jpeg` (`server::thumbnail`). Browsers
  sniff it so it works; switch to `image/png`.
- **Later** — When a step after `Database::add_video` fails (conversion, thumbnail, rights), the video row and files
  already written are not removed. Add a cleanup on failure.
