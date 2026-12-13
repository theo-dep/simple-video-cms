#!/usr/bin/env bash
# Fetch the versioned test video fixtures from the GitLab generic package registry and extract
# them into test-fixtures/ (gitignored), after a sha256 integrity check. Plain bash/curl/tar/sha256sum:
# no `just`, so CI calls it directly (see .gitlab-ci/fixtures.yml).
#
# Configuration (environment wins over the env file):
#   TEST_FIXTURES_ENV_FILE      env file to read (default tests/scripts/test-fixtures.env)
#   TEST_FIXTURES_VERSION       archive version, e.g. 1.0.0 or demo-1.0.0
#   TEST_FIXTURES_SHA256        expected sha256 of the tar.gz
#   TEST_FIXTURES_DIR           extraction directory (default test-fixtures/)
#   TEST_FIXTURES_LOCAL_ARCHIVE local tar.gz to use instead of downloading (pre-upload testing)
#   CI: JOB-TOKEN + CI_API_V4_URL + CI_PROJECT_ID; local: anonymous download (the package is
#   public) — GITLAB_TOKEN from .env is only sent when present, and only required for uploads
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"
# shellcheck source=tests/scripts/test-fixtures-common.sh
source tests/scripts/test-fixtures-common.sh

env_file="${TEST_FIXTURES_ENV_FILE:-tests/scripts/test-fixtures.env}"
load_env_file "$env_file"

version="${TEST_FIXTURES_VERSION:-}"
if [ -z "$version" ]; then
  echo "error: TEST_FIXTURES_VERSION is not set ($env_file missing or incomplete)" >&2
  exit 1
fi
sha256="${TEST_FIXTURES_SHA256:-}"
dest_dir="${TEST_FIXTURES_DIR:-test-fixtures}"
archive_name="test-video-fixtures-${version}.tar.gz"

# skip when already extracted with the expected sha256
if [ -n "$sha256" ] && [ -f "$dest_dir/.archive-sha256" ] && [ "$(cat "$dest_dir/.archive-sha256")" = "$sha256" ] && [ -f "$dest_dir/manifest.json" ]; then
  echo "test fixtures $version already present in $dest_dir/, skipping"
  exit 0
fi

if [ -z "$sha256" ]; then
  echo "error: TEST_FIXTURES_SHA256 is not set — the $version archive has not been uploaded yet" >&2
  echo "       run: just upload-test-fixtures $version" >&2
  exit 1
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
archive="$work/$archive_name"

if [ -n "${TEST_FIXTURES_LOCAL_ARCHIVE:-}" ]; then
  echo "using local archive $TEST_FIXTURES_LOCAL_ARCHIVE"
  cp "$TEST_FIXTURES_LOCAL_ARCHIVE" "$archive"
else
  registry_coordinates
  url="$api_v4/projects/$project/packages/generic/test-video-fixtures/$version/$archive_name"
  echo "downloading $url"
  auth_args=()
  if [ -n "$auth_header" ]; then auth_args=(--header "$auth_header"); fi
  curl --fail --silent --show-error "${auth_args[@]}" --output "$archive" "$url"
fi

echo "$sha256  $archive" | sha256sum -c -
echo "sha256 OK, extracting into $dest_dir/"
rm -rf "$dest_dir"
mkdir -p "$dest_dir"
tar -xzf "$archive" -C "$dest_dir"
if [ ! -f "$dest_dir/manifest.json" ]; then
  echo "error: manifest.json missing in the archive" >&2
  exit 1
fi
printf '%s\n' "$sha256" > "$dest_dir/.archive-sha256"
count="$(grep -o '"role"' "$dest_dir/manifest.json" | wc -l)"
echo "test fixtures $version ready in $dest_dir/ ($count files)"
