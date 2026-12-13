#!/usr/bin/env bash
# Start a back binary (dev or prod) and, when the database did not exist before this launch,
# seed it with the demo dataset through the real API (tests/scripts/seed-demo-app.sh).
#
# usage: scripts/start-with-demo-seed.sh <path-to-back-binary> [args...]
#
# Behavior:
#   - DATA_DIR is shared by start-dev and start-prod (exported by the Justfile as an absolute
#     path, so both binaries use the same <repo>/data/video.db regardless of their own directory).
#   - If $DATA_DIR/video.db already exists, the binary starts directly in the foreground and is
#     never re-seeded.
#   - Otherwise the binary starts in the background, the demo seed runs once the API answers
#     (a seed failure is a warning only: the server keeps running), then the script waits on the
#     back in the foreground and propagates SIGINT/SIGTERM to it.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

binary="${1:?usage: scripts/start-with-demo-seed.sh <path-to-back-binary> [args...]}"
shift

data_dir="${DATA_DIR:-data}"
case "$data_dir" in
  /*) ;;
  *) data_dir="$repo_root/$data_dir" ;;
esac
db_file="$data_dir/video.db"

if [ -f "$db_file" ]; then
  # existing database: plain foreground start, never re-seeded
  exec "$binary" "$@"
fi

export E2E_SEED_BASE_URL="${E2E_SEED_BASE_URL:-http://127.0.0.1:${BACK_PORT:-8080}}"

echo "[demo-seed] fresh database ($db_file absent) — starting the back in the background to seed the demo dataset"
"$binary" "$@" &
back_pid=$!

cleanup() {
  if kill -0 "$back_pid" 2>/dev/null; then
    kill "$back_pid" 2>/dev/null || true
    wait "$back_pid" 2>/dev/null || true
  fi
}
# Only trap signals — on normal exit the back has already terminated (wait returned), no cleanup needed.
trap cleanup INT TERM

if tests/scripts/seed-demo-app.sh; then
  echo "[demo-seed] demo dataset seeded"
else
  echo "[demo-seed] warning: demo seed failed — continuing with an empty database" >&2
fi

echo "[demo-seed] handing the foreground to the back (pid $back_pid)"
wait "$back_pid"
