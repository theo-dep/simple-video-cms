# AGENTS.md — back

C++26 HTTP server built with CMake + vcpkg + clang 22 (cpp-httplib, sqlite_orm, FFmpeg, libpng, Catch2).
It links `common/`, the shared library documented in `common/AGENTS.md`.

This file inherits the root `AGENTS.md` rules (see Hierarchy there).

## Commands

| Goal                          | Command                                         |
| ----------------------------- | ----------------------------------------------- |
| Build + run all C++ tests     | `just check-back`                               |
| Server tests only             | `just test-back`                                |
| Server tests, filtered by name| `just test-back 'server::login*'` (Catch2 test spec, `*` wildcard) |
| `common/` tests (also built)  | `just test-common` (see `common/AGENTS.md`)     |
| Debug build of the server     | `just build-debug`                              |
| Run the dev server (port 8080)| `just start-dev`                                |
| Expose the dev server on https://video.tunnel.ouyoka.dev | `just start-tunnel` (alongside a running server, token in `.env` as `TUNNELPP_TOKEN`) |
| clang-tidy on changed files (warnings are errors) | `clang-tidy-22 -p build/lint back/foo.cpp` |
| clang-tidy on everything (CI lint build, very slow) | `just cpplint`                         |
| Format changed files          | `clang-format -i back/foo.cpp back/foo.h`         |

- `just start-dev` / `just start-prod` export an absolute `DATA_DIR` (`<repo>/data`), so dev and prod share the
  same database. Both go through `scripts/start-with-demo-seed.sh`: when `video.db` does not exist yet, the demo
  dataset is seeded once through the real API (`scripts/seed-demo-app.sh`, anonymous fixtures download);
  an existing database is never re-seeded. Without `SUPER_ADMIN_PASSWORD` in `.env`, the
  super admin falls back to `admin`/`admin` (DEMO_MODE=1, set by the wrapper); the demo users and demo admin are always created without a password
  (first-connection flow).

- Tests are built in `build/vcpkg-tests/` (`BUILD_TESTS=ON`), separate from the app build in `build/vcpkg/`.
- Test output is noisy (server logs `MSG`/`ERR` lines are expected). Read the Catch2 summary at the end:
  `All tests passed (...)` or the failing assertions above it. Use `just test-back 2>&1 | tail -40` to keep it short.
- The first build compiles vcpkg dependencies (FFmpeg) and can take a long time: do not cancel it.
- Every build directory exports a `compile_commands.json` used by clang-tidy (`-p build/...`). It can go stale
  (CMakeLists changes, missing file in the database): re-run the configure step to regenerate it before linting,
  `cmake --preset lint` for `build/lint`, `cmake --preset vcpkg` for `build/vcpkg`,
  `just configure-tests` for `build/vcpkg-tests`.

## Layout

- `server.cpp/.h`: `server::start()`: configuration, session wiring; assembles the module routes.
  `serverutil.h/.cpp`: helpers shared by the modules (session checks, id extraction, input validation).
- Route handler modules in `modules/<theme>/<module>.h/.cpp` (admin modules nested in `modules/admin/`), each owning
  its handlers and its `<module>_routes(...)` registration: `modules/front.*` (bundle, SEO metadata, manifest,
  service worker), `modules/logs.*`, `modules/auth.*`, `modules/video_user.*`, and
  `modules/admin/{stats,videos,locations,authors,tags,admins,users,groups}.*`.
- `database.cpp/.h`, `databasemodel.h`: sqlite_orm storage and queries. `apimodel.h`: JSON models exchanged with the front.
- `session.*`: authentication sessions. `videosession.*`: video streaming sessions. `video.*`: FFmpeg processing, thumbnails.
- `env.h`: configuration from environment variables.
- Helpers from `common/` (`sc::`, `su::`, `logging::`, `cookie::`, `crypto::`, `filesystem::`): reuse them, see `common/AGENTS.md`.

## Read before changing

- Video rights, roles, groups, admin routes: `docs/permissions.md`
- Sessions, cookies, passwords, login flows: `docs/auth.md`
- Upload, FFmpeg, playlist/segment routes: `docs/video-streaming.md`
- `videosession.*` and the segment checks: `docs/video-session.md`
- `databasemodel.h`, `database::storage()`, any write in `database.cpp`: `docs/database.md`
- `env.h`, data directories, release build: `docs/deployment.md`

## Tests (Catch2 v3)

- `back/tests/test_session.cpp`, `test_videosession.cpp`: unit tests of the `Session` / `VideoSession` classes
  (no fixtures, `VideoSession` runs on an injected clock).
- `back/tests/test_serverutil.cpp`: unit tests of the `serverutil.h/.cpp` helpers (`st::AdminApiEnv` fixture).
- Handler unit tests (`test_auth.cpp`, `test_video_user.cpp`, `test_admin_*.cpp`, `test_front.cpp`): the real
  handlers against the real thing — the in-memory `Database` of `st::MemoryEnv`, the real `Session` and
  `VideoSession`, one isolated named database per test case (`st::AdminApiEnv` wraps all three and seeds an
  admin and a plain user, so the admin role goes through the real SQL). The assertions are state assertions
  (`REQUIRE(db.tag_exists(...))`), not interaction assertions; error branches are triggered by real failures
  (a missing row, a `unique nocase` collision), never fabricated. No mocking library is linked.
  `test_admin_videos.cpp` fakes only `VideoProcessor` (FFmpeg) with the hand-written `st::FakeVideoProcessor`
  (fixed thumbnail, configurable conversion result, call counters).
- `test_database.cpp`, `test_database_migration.cpp`: the `Database` suite fully in memory (`st::MemoryEnv`),
  owner of the SQL semantics (unique nocase, cascades, link replacement, list ordering).
- `test_server_wiring.cpp`: integration test of the route wiring — the real `*_routes()` registrations mounted
  on a live `httplib::Server` (MemoryEnv + `Session`/`VideoSession` + `TestBundle`), exercised with a real
  HTTP client on an ephemeral port.
- Server API tests: each `test_<module>.cpp` is its own translation unit in the `back_tests` target, includes the
  tested module header (`<modules/<theme>/<module>.h>`) and the fixture headers it uses (namespace `st`), and links
  the handlers from the `back_common` library. Fixtures are split by concern, one header per concern, implementations
  in the matching `.cpp` (listed in `back/tests/CMakeLists.txt`): `temp_dir.h` (`TempDir`), `database_seeding.h`
  (seeding of the memory `Database` suite), `request_builders.h` (request/cookie builders, `authenticate`),
  `admin_api_env.h` (`AdminApiEnv`: `MemoryEnv` + real `Session` + seeded admin/user + request factories),
  `front_bundle.h` (`TestBundle`: fresh bundle directory + `FrontBundle` per test case), `memory_env.h` (`MemoryEnv`),
  and the fakes of the real ports (`fake_file_store.h`, `fake_video_processor.h`).
  - To add an API test file: create `back/tests/test_<module>.cpp`, include the fixture headers you need and the
    module header, then add the file to `back/tests/CMakeLists.txt`.
  - To fake a real port (`IFileStore`, `VideoProcessor`): extend the matching `fake_*.h` (+ `.cpp` if needed).
- A production interface must answer yes to at least one of: a domain concept, a dependency out of control
  (disk, FFmpeg, time), or a plausible second implementation. "Mockable for tests" is not an answer — the
  handlers take the concrete `Database`, `Session` and `VideoSession`.
- Any change of behaviour comes with a test, written first (root rule).
- Coverage of `back/` and `common/` is measured in CI by the `back test` job (clang source-based coverage via
  `llvm-cov`, Cobertura artifact `back-coverage.xml`); see the Coverage section of the root `AGENTS.md`.

## Code style

- Methods are `const` by default: a non-const method is the exception and needs a reason (it changes observable state).
- Headers use `.h`, implementations `.cpp`. An implementation stays in a `.h` only when it fits on one line,
  anything longer goes in the matching `.cpp` (templates excepted, they cannot leave the header).
- Compiled with `-Wall -Wextra -Werror -pedantic`: no warning is acceptable.
- clang-format (`.clang-format`): 4 spaces, braces on their own line for functions/classes/namespaces, namespace content indented
  (single-line inline functions keep their braces on the same line).
- clang-tidy naming (`.clang-tidy`): `CamelCase` classes and enums, `lower_case` functions, variables and members,
  private/protected members prefixed with `_`, `UPPER_CASE` macros.
- Includes of headers of the same library use `""`, every other include (another project library, system, third-party)
  uses `<>`; the `""` block and the `<>` blocks are separated by a blank line.
- Prefer modern C++ (`std::format`, `std::filesystem`, ranges) as in the surrounding code.
- Log through `common/logging` (`logging::error{ "..." }`, ...), not `std::cout`.
- Test cases are named after the tested function: `TEST_CASE("server::login")`.

## Do not

- Edit `build/`, `dist/` or anything under `vcpkg_installed`.
- Change `databasemodel.h` or `database::storage()` without a versioned migration and its test (`docs/database.md`).
- Change `vcpkg.json`, `CMakePresets.json` or compiler flags without asking.
- Change an API route or JSON model without checking its usage in `front/api.js` (and telling the user).
