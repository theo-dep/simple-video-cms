# AGENTS.md — common

Small C++26 static library (`common`) linked by the server (`back/`). It only depends on cpp-httplib, zlib and OpenSSL:
no FFmpeg, no SQLite, no knowledge of `back/`.

Run every command from the repository root.

## Commands

| Goal                                 | Command                                       |
| ------------------------------------ | --------------------------------------------- |
| `common/` tests                      | `just test-common`                            |
| `common/` tests, filtered by name    | `just test-common 'su::split*'`               |
| Everything depending on `common/`    | `just check-back` (server tests included)     |
| clang-tidy on changed files (warnings are errors) | `clang-tidy-22 -p build/lint common/foo.cpp` |
| clang-tidy on everything (CI lint build, very slow) | `just cpplint`                          |
| Format changed files                 | `clang-format -i common/foo.cpp common/foo.h` |

- A change in `common/` can break the server: always finish with `just check-back`, not only `just test-common`.
- Read the Catch2 summary at the end of the output (`All tests passed (...)`).

## Modules

| Files            | Namespace    | Role                                                                                     |
| ---------------- | ------------ | ---------------------------------------------------------------------------------------- |
| `cookie.*`       | `cookie`     | Build `Set-Cookie` values and read a key from a `Cookie` header                          |
| `crypto.*`       | `crypto`     | SHA-512, random strings (session ids, salts), salted password hash                       |
| `filesystem.*`   | `filesystem` | Data and logs directories, safe file read/write/remove helpers                           |
| `logging.*`      | `logging`    | `logging::info/error/debug{ "fmt {}", args }` (struct used as a function, captures `source_location`), `Logger` for log files |
| `servercommon.*` | `sc`         | `sc::serve(handler, args...)` binds extra arguments to httplib handlers, `get_env`, request logs |
| `stringutils.*`  | `su`         | String split/trim/lower, int/bool conversions, time point and duration (de)serialisation |

- `CMakeLists.txt` also defines compile definitions **public** to every target: `_DEBUG` and `DEBUG_LOG` in Debug,
  `NO_SECURE` in Release when configured with `-DNO_SECURE=ON`, httplib options and the 1.5 GB payload limit.
  `logging::debug` only outputs with `DEBUG_LOG`.

## Read before changing

- `cookie.*`, `crypto.*`: `docs/auth.md`
- `filesystem.*` (data directories), `get_env`: `docs/deployment.md`

## Tests (Catch2 v3)

- `common/tests/test_<module>.cpp`, one `TEST_CASE("su::split")` per function. Add new files to `common/tests/CMakeLists.txt`.
- Only `cookie` and `stringutils` are covered today. When touching another module, add its test file.
- Any change of behaviour comes with a test. Write or update the test first, check it fails, then fix the code.

## Code style

Same rules as `back/AGENTS.md`: `-Werror`, `.clang-format`, `.clang-tidy` naming (`lower_case` functions,
`_` prefix for private members), headers of the same library with `""`, every other include with `<>`.

## Do not

- Make `common/` depend on `back/` or add a heavy dependency (FFmpeg, SQLite) to it.
- Change `crypto::password` or `crypto::sha512`: stored password hashes would no longer match (see `docs/auth.md`).
- Change the cookie format or `su::time_point_to_string` format without checking every caller in `back/` and the stored data.
