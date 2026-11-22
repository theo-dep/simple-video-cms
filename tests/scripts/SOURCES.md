# Test video fixtures — source provenance

The raw source videos live in `tests/scripts/test-fixtures-src/` (gitignored, too large to commit).
`make-test-fixtures.sh` re-encodes them into the versioned `test-video-fixtures-<version>.tar.gz`
archives uploaded to the GitLab generic package registry; the table below is the provenance of each
source file (kept in sync with `source_info()` in `make-test-fixtures.sh` — update both together).

All clips are from Blender Foundation open movies, licence **CC-BY 3.0**.

| Source file      | Content                                                        | URL                                                                                     |
| ---------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `public.mp4`     | Big Buck Bunny, 10 s extract                                   | https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4 |
| `restricted.mp4` | Sintel, 10 s extract                                           | https://test-videos.co.uk/vids/sintel/mp4/h264/360/Sintel_360_10s_1MB.mp4               |
| `demo-3.mp4`     | Big Buck Bunny 60–90 s (from `BigBuckBunny_320x180.mp4.zip`)   | https://download.blender.org/peach/bigbuckbunny_movies/BigBuckBunny_320x180.mp4.zip     |
| `demo-4.mp4`     | Sintel trailer 480p                                            | https://download.blender.org/durian/trailer/sintel_trailer-480p.mp4                     |
| `demo-5.mp4`     | Big Buck Bunny trailer 480p (`trailer_480p.mov`)               | https://download.blender.org/peach/trailer/trailer_480p.mov                             |
| `demo-6.mp4`     | Big Buck Bunny 420–450 s (from `BigBuckBunny_320x180.mp4.zip`) | https://download.blender.org/peach/bigbuckbunny_movies/BigBuckBunny_320x180.mp4.zip     |
