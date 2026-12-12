#!/usr/bin/env bash
# Install the Playwright browsers used by the e2e tests, one `npx playwright install
# --with-deps <browser>` per browser, each with its own retry loop.
#
# Why separate installs + retries: `--with-deps` runs `apt-get update` internally, which
# fails on a mid-sync Ubuntu mirror ("Mirror sync in progress?", Packages.gz size/hash
# mismatch). Isolating each browser means a failure only retries that browser's install,
# not the two others.
#
# Used by container/ci.containerfile to bake the browsers into the CI image (pinned to
# this repo's @playwright/test via package-lock.json). Must run from a directory where
# `npm ci` has installed node_modules (npx resolves the local playwright).
#
# Configuration (environment):
#   PLAYWRIGHT_BROWSERS   space-separated browsers (default "chromium firefox webkit")
#   INSTALL_ATTEMPTS      attempts per browser (default 5)
#   RETRY_DELAY           seconds between attempts (default 15)
set -euo pipefail

browsers="${PLAYWRIGHT_BROWSERS:-chromium firefox webkit}"
attempts="${INSTALL_ATTEMPTS:-5}"
delay="${RETRY_DELAY:-15}"

install_browser() {
  local browser="$1" attempt
  for attempt in $(seq 1 "$attempts"); do
    if npx playwright install --with-deps "$browser"; then
      echo "== $browser installed (attempt $attempt/$attempts)"
      return 0
    fi
    echo "== $browser: attempt $attempt/$attempts failed" >&2
    if [ "$attempt" -lt "$attempts" ]; then
      sleep "$delay"
    fi
  done
  echo "error: failed to install $browser after $attempts attempts" >&2
  return 1
}

for browser in $browsers; do
  install_browser "$browser"
done
