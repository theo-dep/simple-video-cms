set dotenv-load

# dev and prod share the same database: DATA_DIR is absolute, otherwise the back resolves it
# relative to the binary directory (filesystem::set_current_path) and dev/prod would diverge
export DATA_DIR := justfile_directory() / "data"

start-prod: build-back build-front
	@scripts/start-with-demo-seed.sh ./dist/back

start-dev: build-debug build-dev-sw
	@scripts/start-with-demo-seed.sh ./build/vcpkg/Debug/back

start-tunnel:
	@npx tunnelpp-client --server wss://tunnel.ouyoka.dev --token "$TUNNELPP_TOKEN" --local http://127.0.0.1:8080 --subdomain video

# Download + verify the versioned test video fixtures (GitLab generic packages) into test-fixtures/.
# Local: reads GITLAB_TOKEN from .env. CI: JOB-TOKEN via .gitlab-ci/fixtures.yml (.fetch-test-fixtures).
fetch-test-fixtures:
	@tests/scripts/fetch-test-fixtures.sh

# usage: just upload-test-fixtures 1.0.0 (CI tier) | just upload-test-fixtures demo-1.0.0 (demo tier)
# Builds the tar.gz from tests/scripts/test-fixtures-src/, updates the matching tests/scripts/test-fixtures*.env,
# uploads it to the generic packages registry with GITLAB_TOKEN (.env).
upload-test-fixtures version:
	@tests/scripts/make-test-fixtures.sh {{version}}

# E2E suite (Playwright, tests/e2e/) through the public tunnel https://video.tunnel.ouyoka.dev.
# The Playwright globalSetup spawns the debug back + the tunnelpp client (token in .env) and tears them down.
# Browsers: npx playwright install chromium firefox webkit. Super admin password: SUPER_ADMIN_PASSWORD env/.env.
# Depends on fetch-test-fixtures: tests/e2e/seed.mjs uploads videos from test-fixtures/ (roles via manifest.json).
e2e: fetch-test-fixtures
	@npx playwright test

e2e-headed:
	@npx playwright test --headed

build-debug: configure
	@cmake --build --preset vcpkg-debug --target back

build-back: configure
	@cmake --build --preset vcpkg-release --target install

build-dev-sw:
	@npx rollup -c front/rollup-sw-dev.config.js

configure:
	@cmake --preset vcpkg

cpplint: cpplint-configure
	@cmake --build build/lint --parallel 1

cpplint-configure:
	@cmake --preset lint

build-front:
	@npx rollup -c front/rollup.config.js

eslint:
	@npx eslint "front/**/*.js"

format:
	@npx prettier --write .
	@find . -type d -name build -prune -iname '*.h' -o -iname '*.cpp' | xargs clang-format -i --verbose

launch-browser:
	@brave-browser --app=http://localhost:8080

configure-tests:
	@cmake --preset vcpkg -B build/vcpkg-tests -DBUILD_TESTS=ON

build-tests: configure-tests
	@cmake --build build/vcpkg-tests --config Debug --target back_tests common_tests

# usage: just test-back 'server::login*' (Catch2 test spec, optional)
test-back *args: build-tests
	@./build/vcpkg-tests/Debug/back_tests {{args}}

test-common *args: build-tests
	@./build/vcpkg-tests/Debug/common_tests {{args}}

# usage: just test-front login (file name filter, optional)
test-front *args:
	@npx vitest run {{args}}

# usage: just test-front-watch login (file name filter, optional)
test-front-watch *args:
	@npx vitest {{args}}

# coverage of the front code only (tests, service worker and Rollup configs excluded)
# usage: just test-front-coverage login (file name filter, optional)
test-front-coverage *args:
	@npx vitest run --coverage \
		--coverage.include='front/**/*.js' \
		--coverage.exclude='front/tests/**' \
		--coverage.exclude='front/rollup*.js' \
		--coverage.exclude='front/sw.js' \
		{{args}}

check-back: test-back test-common

check-front: test-front eslint

check: check-front check-back
