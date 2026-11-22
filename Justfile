set dotenv-load

start-prod: build-back build-front
	@./dist/back

start-dev: build-debug build-dev-sw
	@./build/vcpkg/Debug/back

start-tunnel:
	@npx tunnelpp-client --server wss://tunnel.ouyoka.dev --token "$TUNNELPP_TOKEN" --local http://127.0.0.1:8080 --subdomain video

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
