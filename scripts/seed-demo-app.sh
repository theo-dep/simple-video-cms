#!/usr/bin/env bash
# Seed a running app instance with the demo dataset (the demo-1.0.0 fixtures package), for the
# GitLab review app (`deploy review` in .gitlab-ci/review.yml). Plain bash/curl/node, no `just`, so
# CI runs it inside a one-off $CONTAINER_CI_IMAGE container on the review docker network; locally,
# run it against a dev back with SEED_BASE_URL.
#
# Steps: wait for GET /api/refresh, fetch the demo fixtures from the generic packages registry
# (sha256-checked, anonymous download — the package is public; CI sends JOB-TOKEN), then seed
# through the real API with scripts/seed-demo.mjs (real FFmpeg HLS conversion in the app, a few
# seconds for 6 clips).
#
# Configuration (environment):
#   SEED_BASE_URL       where the app answers (default http://127.0.0.1:8080)
#   TEST_FIXTURES_ENV_FILE  fixtures tier env file (default scripts/test-fixtures-demo.env)
#   TEST_FIXTURES_DIR       extraction directory (default test-fixtures-demo)
#   SUPER_ADMIN_PASSWORD   super admin credential (the demo users are seeded without a password,
#                          to be set on first connection)
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

base="${SEED_BASE_URL:-http://127.0.0.1:8080}"

for i in $(seq 1 60); do
  if curl -sf -o /dev/null "$base/api/refresh"; then
    echo "app ready at $base"
    break
  fi
  if [ "$i" -eq 60 ]; then
    echo "error: app did not answer at $base/api/refresh" >&2
    exit 1
  fi
  sleep 1
done

export TEST_FIXTURES_ENV_FILE="${TEST_FIXTURES_ENV_FILE:-scripts/test-fixtures-demo.env}"
export TEST_FIXTURES_DIR="${TEST_FIXTURES_DIR:-test-fixtures-demo}"
tests/scripts/fetch-test-fixtures.sh

node scripts/seed-demo.mjs
