# Test coverage

How coverage is measured and what is in scope.

## Commands

| Goal                      | Command                                                                                            |
| ------------------------- | -------------------------------------------------------------------------------------------------- |
| Front tests               | `just test-front`                                                                                  |
| Front tests, watch mode   | `just test-front-watch`                                                                            |
| Front coverage report     | `just test-front-coverage`                                                                         |
| Back + `common/` tests    | `just test-back`, `just test-common`                                                               |
| Back + `common/` coverage | CI `back test` job (clang source-based coverage, llvm-cov; Cobertura artifact `back-coverage.xml`) |

The CI `front test` job runs the same coverage as `just test-front-coverage` (v8, Cobertura artifact
`coverage/front/cobertura-coverage.xml`). There is no `just` in the CI image: the coverage flags are duplicated in
`.gitlab-ci/test.yml` on purpose — keep them in sync (see `.gitlab-ci/AGENTS.md`).

## Scope

- Front: `front/**/*.js`, excluding `front/tests/`, `sw.js` (service worker) and the Rollup configs
  (`front/rollup*.js`). Everything else is in scope, including `console.js` (console forward to the server).
- Back and `common/`: clang source-based coverage (`-fprofile-instr-generate -fcoverage-mapping`, reported with
  `llvm-profdata`/`llvm-cov`) over `back/` and `common/`, excluding tests, `build/` and vcpkg. The same CI job runs the
  tests under ASan/UBSan — the two combine in one build, unlike gcov.

## Target

100 %. Per module: each test file should bring the module it tests as close to 100 % (statements, branches, functions,
lines) as possible. There is no blocking threshold; coverage is raised file by file.

Baseline (2026-10-26): front overall 22.6 % statements, 19.9 % branches, 17.6 % functions, 22.8 % lines.

## Rules

- Test first: write the test, watch it fail, then fix the code (root `AGENTS.md`).
- Mock `../api.js`, stores, hooks and `preact-iso` with `vi.mock(...)` before importing the tested module.
- Query the DOM by role/label/text, not by CSS class.
- A test file is named after the tested module: `front/tests/<name>.test.js`.
