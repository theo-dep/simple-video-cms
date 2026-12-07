---
name: testing-strategy
description: Design test strategies and test plans for this project. Trigger with "how should we test", "test strategy for", "write tests for", "test plan", "what tests do we need", or when the user needs help with testing approaches, coverage, or test architecture.
user-invocable: true
---

# Testing Strategy — simple-video-cms

## Project test stack

| Layer                 | Tool                                   | Command                                                                         |
| --------------------- | -------------------------------------- | ------------------------------------------------------------------------------- |
| Back + common (C++26) | Catch2 v3                              | `just check-back` / `just test-back 'pattern*'` / `just test-common 'pattern*'` |
| Front (Preact + htm)  | Vitest + jsdom + Testing Library       | `just check-front` / `just test-front login` / `just test-front-watch`          |
| E2E                   | Playwright (chromium/firefox/webkit)   | `just e2e` / `just e2e-headed`                                                  |
| Front coverage        | Vitest v8                              | `just test-front-coverage`                                                      |
| Back coverage         | clang source-based, llvm-cov (CI only) | CI `back test` job → `back-coverage.xml`                                        |

## Golden rule

**Test first**: write the test, watch it fail, then fix the code (root `AGENTS.md` rule). Any change of behaviour comes with a test.

## Back tests (Catch2)

- Test binaries in `build/vcpkg-tests/Debug/` (separate from app build). Build with `just build-tests`.
- Output is noisy (server `MSG`/`ERR` lines expected) — read the Catch2 summary at the end: `All tests passed (...)`.
- `TEST_CASE("server::login")` — name after the tested function.
- Handler tests use real handlers against in-memory `Database` (`st::MemoryEnv` / `st::AdminApiEnv`), real `Session`/`VideoSession`. **No mocking library.** Assertions are state assertions (`REQUIRE(db.tag_exists(...))`), not interaction assertions.
- Only `VideoProcessor` (FFmpeg) is faked via `st::FakeVideoProcessor`.
- To add a test file: create `back/tests/test_<module>.cpp`, add to `back/tests/CMakeLists.txt`.
- Fixtures split by concern: `temp_dir.h`, `database_seeding.h`, `request_builders.h`, `admin_api_env.h`, `front_bundle.h`, `memory_env.h`, `fake_file_store.h`, `fake_video_processor.h`.

## Front tests (Vitest)

- Files: `front/tests/<name>.test.js`, named after the tested module. Setup in `front/tests/setup.js`.
- **Mock before import**: `vi.mock('../api.js', ...)` at the top, tested import after.
- Components: `render(h(Page, {}))` + `fireEvent`; hooks: `renderHook`; async: `findBy*` / `waitFor`.
- Stores (`@preact/signals`): mock with plain `{ value: ... }`, reset in `beforeEach`.
- Query DOM by role/label/text, **not** by CSS class.

## Coverage targets

- **Front**: 100% target. Scope: `front/**/*.js` excluding `front/tests/`, `sw.js`, Rollup configs. Each test file should bring its module as close to 100% as possible. Baseline 2026-10-26: ~22% statements.
- **Back/common**: no blocking threshold; raise file by file. Measured in CI by llvm-cov (same `back test` job also runs the tests under ASan/UBSan).

## E2E (Playwright)

- `tests/e2e/`, runs through public tunnel `https://video.tunnel.ouyoka.dev`.
- GlobalSetup spawns debug back + tunnelpp client. Depends on `just fetch-test-fixtures`.
- Seed: `tests/e2e/seed.mjs` uploads videos from `test-fixtures/`.

## Strategy by area

- **API endpoints** (`back/modules/`): handler unit tests with `AdminApiEnv`, plus `test_server_wiring.cpp` for route wiring.
- **Database** (`database.cpp`): `test_database.cpp` / `test_database_migration.cpp` in memory — owns SQL semantics (unique nocase, cascades, link replacement, ordering).
- **Video streaming**: fake `VideoProcessor`, test HLS path logic; segment naming contract must stay in sync across `video.cpp`, `VideoSession`, `sw.js`.
- **Front components**: render + interact, mock `api.js` and stores.
- **Service worker** (`sw.js`): excluded from coverage; test via e2e only.

## Output

Produce a test plan with: which layer (back/front/e2e), which fixtures, example test cases, and coverage impact.
