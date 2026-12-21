# AGENTS.md

Simple Video CMS: a C++26 server (cpp-httplib, SQLite, FFmpeg) serving a Preact web application.

## Hierarchy

This file applies to the whole repository. A directory may have its own `AGENTS.md` with more specific rules; on
conflict, the `AGENTS.md` closest to the file wins. The rules below are inherited everywhere: sub-files reference them
instead of repeating them (see the code style section of `common/AGENTS.md`: "Same rules as `back/AGENTS.md`").
`docs/` pages are reference documentation (the why), not instructions.

| Directory             | Content                                                                        | Instructions           |
| --------------------- | ------------------------------------------------------------------------------ | ---------------------- |
| `back/`               | HTTP server, database, video streaming                                         | `back/AGENTS.md`       |
| `.gitlab-ci/scripts/` | CI helper scripts                                                              | `.gitlab-ci/AGENTS.md` |
| `common/`             | C++ library shared by the server                                               | `common/AGENTS.md`     |
| `.gitlab-ci/`         | GitLab CI jobs (build, test, lint, deploy)                                     | `.gitlab-ci/AGENTS.md` |
| `front/`              | Preact + htm web application (no JSX, no TypeScript)                           | `front/AGENTS.md`      |
| `scripts/`            | Dev helper scripts: HLS conversion, icon generation, volume backup/restore     | this file              |
| `tests/`              | e2e suite (Playwright, `tests/e2e/`) + test fixture scripts (`tests/scripts/`) | this file              |

## Commands

| Goal                                                                             | Command                                                                                              |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Run all checks (back + front)                                                    | `just check`                                                                                         |
| Front tests + lint                                                               | `just check-front`                                                                                   |
| Back + `common/` tests                                                           | `just check-back`                                                                                    |
| E2E tests (Playwright, `tests/e2e/`) through the public `video` tunnel           | `just e2e` (headed: `just e2e-headed`; fetches the video fixtures first, see `playwright.config.js`) |
| Test video fixtures from the packages registry into `test-fixtures/`             | `just fetch-test-fixtures`                                                                           |
| Build + upload new test video fixtures (`1.0.0` CI tier, `demo-1.0.0` demo tier) | `just upload-test-fixtures <version>`                                                                |

## Docs

`docs/` explains the cross-cutting mechanisms (the why and the invariants). Read the matching page **before** changing:

| Topic                                                         | Page                      |
| ------------------------------------------------------------- | ------------------------- |
| Browser minimum versions, build targets, API guards           | `docs/browser-support.md` |
| Who can see/watch which video, roles, groups                  | `docs/permissions.md`     |
| Sessions, cookies, passwords, login/logout/refresh            | `docs/auth.md`            |
| Video upload, FFmpeg processing, HLS playlist and segments    | `docs/video-streaming.md` |
| Video session rules (anti-download, jumps, bans, renewal)     | `docs/video-session.md`   |
| Service worker, offline cache, downloads                      | `docs/offline.md`         |
| Container, environment variables, data directories, CI deploy | `docs/deployment.md`      |
| Schema, versions and migrations, locking, cascades            | `docs/database.md`        |
| Test coverage: commands, scope, target                        | `docs/coverage.md`        |

## Rules

- All project content is written in English: code comments, commit messages, docs (`README.md`, `docs/`), skills
  (`.agents/skills/`) and agent instruction files (`AGENTS.md`).
- Run every command from the repository root (CMake presets, `Justfile`, `package.json` and configs live there).
- Before saying a task is done, run `just check-back` and/or `just check-front` for the parts you changed, or `just check` for both.
- Any change of behaviour comes with a test. Write or update the test first, check it fails, then fix the code.
- When adding or renaming a `just` recipe, update the Commands tables in the `AGENTS.md` files and the local equivalents
  table in `.gitlab-ci/AGENTS.md`.
- Never edit generated or vendored content: `build/`, `dist/`, `coverage/`, `node_modules/`.
- Do not add dependencies (`vcpkg.json`, `package.json`) without asking.
- The `Third Parties` section of `README.md` lists only direct production
  dependencies (name, URL, license): no dev dependencies, no transitive
  dependencies, no external tools (Node.js, vcpkg). Keep it in sync when a
  dependency is added/removed or its license/URL changes.
- Format only the files you changed (see each `AGENTS.md`), never the whole repository with `just format`.
- Markdown and YAML/JSON are formatted with Prettier too: run `npx prettier --check <changed files>` (or `--write`) on
  every `.md`/`.yml`/`.json` you touch — the pre-commit hook enforces it (`files: \.(js|mjs|cjs|css|html|json|md|yml|yaml)$`
  in `.pre-commit-config.yaml`).
- To lint C++, always run `clang-tidy` directly with the `build/lint` compile-commands database, on the changed
  files only: `clang-tidy-22 -p build/lint <files>`. Never lint with the `cpplint` tool, never run `clang-tidy`
  without `-p`, and do not run `just cpplint` (that is the full CI lint build, very slow). If
  `build/lint/compile_commands.json` is missing or stale, regenerate it with `cmake --preset lint` before linting.
- CI (`.gitlab-ci/`) runs the same tests and lints: keep it green.
- `scripts/` is shared dev/deployment tooling (demo seed, CI helper scripts): it must never mention or
  depend on the e2e suite — `grep -ri e2e scripts/` must stay empty. e2e-only code (per-run random
  credentials, Playwright state sharing, the tunnel `baseURL`) lives in `tests/e2e/`.
- Some `docs/` pages end with "Known issues and decisions". Never report an item again as a new finding.
  - **Accepted**: do not change it unless the task explicitly asks for it.
  - **Later** or **Planned**: if your task already modifies the code concerned by an item, you may fix it in the same
    change, with a test. Say so in your summary. Do not change code outside your task only to fix an item.
  - When an item is fixed, remove it from the page (and describe the new behaviour in the page if needed).
- A change of behaviour described in `docs/` updates the page in the same change. Do not create new doc pages without asking.

## Git

- Base branch is `develop`. Changes stay local and uncommitted: do not commit, push or create branches unless explicitly
  asked. "Fix it in a branch in a worktree" only means creating the branch/worktree — leave the changes uncommitted there;
  commit only when the user explicitly says to commit.
- Commit messages: English, imperative mood, lowercase, no trailing period, one short line
  (`cover back server with tests`, `fix user blocked on public video`).
- Feature branches are named after the change (`fix-...`, `update-deps`) or the issue number (`72-...`), and are merged
  into `develop` (`Merge branch 'fix-...' into 'develop'`).
- Merge request: short title in the commit-message style, description with what/why and the checks run locally
  (`just check-front`, `just check-back`). MR pipelines run the tests and lints.

## Coverage

- Front: `just test-front-coverage` (Vitest, v8 provider) measures `front/**/*.js` only — `front/tests/`, `sw.js` and the
  Rollup configs are excluded. Everything else is in scope, including `console.js` (console forward to the server).
  Target: 100 % — each test file should bring its tested module as close to 100 % as possible. Documentation is in `docs/coverage.md`.
- Back and `common/`: measured in CI by the `back test` job (clang source-based coverage, `llvm-cov` over `back/` and
  `common/`, tests, `build/` and vcpkg excluded; the same job runs the tests under ASan/UBSan), published as the
  `back-coverage.xml` Cobertura artifact.
- Coverage has no blocking threshold: raising it is the work, not a gate.
