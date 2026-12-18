#!/usr/bin/env bash
# Build a deterministic test-video-fixtures archive from tests/scripts/test-fixtures-src/ and upload it
# to the GitLab generic package registry. Local only: needs GITLAB_TOKEN (write_package_registry) in the root .env (see .env.example). Uploads only — downloads are anonymous, the tests do not need it.
#
# usage: tests/scripts/make-test-fixtures.sh <version>     e.g. 1.0.0 (CI tier) or demo-1.0.0 (demo tier)
# env:   TEST_FIXTURES_SKIP_UPLOAD=1  build + update the env file but do not upload (pre-upload testing);
#        the archive is then copied to .test-video-fixtures-<version>.tar.gz in the repo root
#
# Tier CI (no demo- prefix): only public.mp4 + restricted.mp4, re-encoded max 480p, cut to <= 10 s.
# Tier demo (demo- prefix): every *.mp4 of tests/scripts/test-fixtures-src/, re-encoded max 480p, full length.
# The generated manifest.json (ffprobe + provenance, role = file name without extension) is embedded
# at the root of the tar.gz; the tar sha256 is written into the matching env file
# (tests/scripts/test-fixtures.env / scripts/test-fixtures-demo.env).
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"
# shellcheck source=tests/scripts/test-fixtures-common.sh
source tests/scripts/test-fixtures-common.sh

version="${1:?usage: make-test-fixtures.sh <version>  (e.g. 1.0.0 or demo-1.0.0)}"
src_dir="tests/scripts/test-fixtures-src"
case "$version" in
  demo-*) tier="demo"; env_file="scripts/test-fixtures-demo.env" ;;
  *) tier="ci"; env_file="tests/scripts/test-fixtures.env" ;;
esac
archive_name="test-video-fixtures-${version}.tar.gz"

if [ ! -d "$src_dir" ]; then
  echo "error: $src_dir missing — download the source videos first (provenance in tests/scripts/SOURCES.md)" >&2
  exit 1
fi

# provenance per source file (keep in sync with tests/scripts/SOURCES.md): source|licence|url
source_info() {
  case "$1" in
    public.mp4)
      echo 'Blender Foundation via test-videos.co.uk (Big Buck Bunny, 10s extract)|CC-BY 3.0|https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4' ;;
    restricted.mp4)
      echo 'Blender Foundation via test-videos.co.uk (Sintel, 10s extract)|CC-BY 3.0|https://test-videos.co.uk/vids/sintel/mp4/h264/360/Sintel_360_10s_1MB.mp4' ;;
    demo-3.mp4)
      echo 'Blender Foundation (Big Buck Bunny 60-90s, from BigBuckBunny_320x180.mp4.zip)|CC-BY 3.0|https://download.blender.org/peach/bigbuckbunny_movies/BigBuckBunny_320x180.mp4.zip' ;;
    demo-4.mp4)
      echo 'Blender Foundation (Sintel trailer 480p)|CC-BY 3.0|https://download.blender.org/durian/trailer/sintel_trailer-480p.mp4' ;;
    demo-5.mp4)
      echo 'Blender Foundation (Big Buck Bunny trailer 480p)|CC-BY 3.0|https://download.blender.org/peach/trailer/trailer_480p.mov' ;;
    demo-6.mp4)
      echo 'Blender Foundation (Big Buck Bunny 420-450s, from BigBuckBunny_320x180.mp4.zip)|CC-BY 3.0|https://download.blender.org/peach/bigbuckbunny_movies/BigBuckBunny_320x180.mp4.zip' ;;
    *)
      echo "error: unknown source $1 (add its provenance to source_info and SOURCES.md)" >&2
      exit 1 ;;
  esac
}

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/entries"

if [ "$tier" = ci ]; then
  sources=(public.mp4 restricted.mp4)
  max_duration=10
else
  mapfile -t sources < <(find "$src_dir" -maxdepth 1 -name '*.mp4' -printf '%f\n' | sort)
  max_duration=0
fi
if [ "${#sources[@]}" -eq 0 ]; then
  echo "error: no *.mp4 in $src_dir" >&2
  exit 1
fi

for src in "${sources[@]}"; do
  if [ ! -f "$src_dir/$src" ]; then
    echo "error: $src_dir/$src missing" >&2
    exit 1
  fi
  role="${src%.mp4}"
  out="$work/$src"
  height="$(ffprobe -v error -select_streams v:0 -show_entries stream=height -of csv=p=0 "$src_dir/$src")"
  # always scale: cap height at 480 (downscale only, never upscale) and force even dims for libx264
  # (demo-5.mp4 is 853x480 — odd width breaks libx264 without this)
  vf=(-vf "scale=-2:'min(480,ih)'")
  dur=()
  if [ "$max_duration" -gt 0 ]; then dur=(-t "$max_duration"); fi
  echo "encoding $src (${height}p -> height capped at 480, even dims${dur:+, cut to ${max_duration}s})"
  ffmpeg -hide_banner -loglevel error -y -i "$src_dir/$src" ${dur[@]+"${dur[@]}"} ${vf[@]+"${vf[@]}"} \
    -map 0:v:0 -map '0:a:0?' -map_chapters -1 -c:v libx264 -pix_fmt yuv420p -c:a aac "$out"

  IFS='|' read -r source licence url <<< "$(source_info "$src")"
  ffprobe -v error -select_streams v:0 -show_entries stream=width,height -show_entries format=duration -of json "$out" \
    | jq --arg role "$role" --arg file "$src" --arg source "$source" --arg licence "$licence" --arg url "$url" \
      '{role: $role, file: $file, duration: ((.format.duration | tonumber) * 100 | round / 100), width: .streams[0].width, height: .streams[0].height, source: $source, licence: $licence, url: $url}' \
    > "$work/entries/$role.json"
done

jq -s --arg version "$version" --arg tier "$tier" '{version: $version, tier: $tier, files: .}' "$work"/entries/*.json > "$work/manifest.json"

tar --sort=name --mtime='@0' --owner=0 --group=0 --numeric-owner -czf "$work/$archive_name" -C "$work" manifest.json "${sources[@]}"
sha="$(sha256sum "$work/$archive_name" | cut -d' ' -f1)"
size="$(du -h "$work/$archive_name" | cut -f1)"
echo "built $archive_name ($size, sha256 $sha)"

cat > "$env_file" << EOF
# Test video fixtures — $tier tier.
# Source of truth for tests/scripts/fetch-test-fixtures.sh. Managed by tests/scripts/make-test-fixtures.sh
# (just upload-test-fixtures $version): do not edit by hand.
TEST_FIXTURES_VERSION=$version
TEST_FIXTURES_SHA256=$sha
EOF
echo "updated $env_file"

if [ "${TEST_FIXTURES_SKIP_UPLOAD:-0}" = "1" ]; then
  cp "$work/$archive_name" ".test-video-fixtures-$version.tar.gz"
  echo "upload skipped (TEST_FIXTURES_SKIP_UPLOAD=1), archive kept at .test-video-fixtures-$version.tar.gz"
  exit 0
fi

registry_coordinates require_token
url="$api_v4/projects/$project/packages/generic/test-video-fixtures/$version/$archive_name"
echo "uploading to $url"
curl --fail --silent --show-error --header "$auth_header" --upload-file "$work/$archive_name" "$url"
echo "uploaded: $url"
