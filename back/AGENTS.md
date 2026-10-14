# AGENTS.md — back

C++26 HTTP server built with CMake + vcpkg + clang 22 (cpp-httplib, sqlite_orm, FFmpeg, libpng, Catch2).
It links `common/`, the shared library documented in `common/AGENTS.md`.

Run every command from the repository root.

## Commands

| Goal                          | Command                                         |
| ----------------------------- | ----------------------------------------------- |
| Build + run all C++ tests     | `just check-back`                               |
| Server tests only             | `just test-back`                                |
| Server tests, filtered by name| `just test-back 'server::login*'` (Catch2 test spec, `*` wildcard) |
| `common/` tests (also built)  | `just test-common` (see `common/AGENTS.md`)     |
| Debug build of the server     | `just build-debug`                              |
| Run the dev server (port 8080)| `just start-dev`                                |
| clang-tidy (slow, warnings are errors) | `just cpplint`                         |
| Format changed files          | `clang-format -i back/foo.cpp back/foo.h`         |

- Tests are built in `build/vcpkg-tests/` (`BUILD_TESTS=ON`), separate from the app build in `build/vcpkg/`.
- Test output is noisy (server logs `MSG`/`ERR` lines are expected). Read the Catch2 summary at the end:
  `All tests passed (...)` or the failing assertions above it. Use `just test-back 2>&1 | tail -40` to keep it short.
- The first build compiles vcpkg dependencies (FFmpeg) and can take a long time: do not cancel it.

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
  (no fixtures).
- `back/tests/test_serverutil.cpp`: unit tests of the `serverutil.h/.cpp` helpers (fixtures from `server_test.hpp`).
- Server API tests: each `test_<module>.cpp` is its own translation unit in the `back_tests` target, includes
  `server_test.hpp` and the tested module header (`<modules/<theme>/<module>.h>`), and links the handlers from
  the `back_common` library. Shared fixtures (temporary dir, database, server) live in
  `server_test.hpp` (namespace `st`).
  - To add an API test file: create `back/tests/test_<module>.cpp`, include `server_test.hpp` and the module
    header, then add the file to `back/tests/CMakeLists.txt`.
- Any change of behaviour comes with a test. Write or update the test first, check it fails, then fix the code.

## Code style

- Compiled with `-Wall -Wextra -Werror -pedantic`: no warning is acceptable.
- clang-format (`.clang-format`): 4 spaces, braces on their own line for functions/classes/namespaces, namespace content indented.
- clang-tidy naming (`.clang-tidy`): `CamelCase` classes and enums, `lower_case` functions, variables and members,
  private/protected members prefixed with `_`, `UPPER_CASE` macros.
- Includes of project headers use `""`, system/third-party headers use `<>`.
- Prefer modern C++ (`std::format`, `std::filesystem`, ranges) as in the surrounding code.
- Log through `common/logging` (`logging::error{ "..." }`, ...), not `std::cout`.
- Test cases are named after the tested function: `TEST_CASE("server::login")`.

## Do not

- Edit `build/`, `dist/` or anything under `vcpkg_installed`.
- Change `databasemodel.h` or `database::storage()` without a versioned migration and its test (`docs/database.md`).
- Change `vcpkg.json`, `CMakePresets.json` or compiler flags without asking.
- Change an API route or JSON model without checking its usage in `front/api.js` (and telling the user).
