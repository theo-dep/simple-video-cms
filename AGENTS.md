# AGENTS.md

Simple Video CMS: a C++26 server (cpp-httplib, SQLite, FFmpeg) serving a Preact web application.

| Directory     | Content                                         | Instructions           |
| ------------- | ----------------------------------------------- | ---------------------- |
| `back/`       | HTTP server, database, video streaming          | `back/AGENTS.md`       |
| `common/`     | C++ library shared by the server                | `common/AGENTS.md`     |
| `.gitlab-ci/` | GitLab CI jobs (build, test, lint, deploy)      | `.gitlab-ci/AGENTS.md` |
| `front/`      | Preact + htm web application (no JSX, no build) | `front/AGENTS.md`      |

## Docs

`docs/` explains the cross-cutting mechanisms (the why and the invariants). Read the matching page **before** changing:

| Topic                                                         | Page                      |
| ------------------------------------------------------------- | ------------------------- |
| Who can see/watch which video, roles, groups                  | `docs/permissions.md`     |
| Sessions, cookies, passwords, login/logout/refresh            | `docs/auth.md`            |
| Video upload, FFmpeg processing, HLS playlist and segments    | `docs/video-streaming.md` |
| Video session rules (anti-download, jumps, bans, renewal)     | `docs/video-session.md`   |
| Service worker, offline cache, downloads                      | `docs/offline.md`         |
| Container, environment variables, data directories, CI deploy | `docs/deployment.md`      |
| Schema, versions and migrations, locking, cascades            | `docs/database.md`        |

## Rules

- Run every command from the repository root (CMake presets, `Justfile`, `package.json` and configs live there).
- Before saying a task is done, run `just check-back` and/or `just check-front` for the parts you changed, or `just check` for both.
- Base branch is `develop`. Do not commit, push or create branches unless asked.
- Never edit generated or vendored content: `build/`, `dist/`, `coverage/`, `node_modules/`.
- Do not add dependencies (`vcpkg.json`, `package.json`) without asking.
- Format only the files you changed (see each `AGENTS.md`), never the whole repository with `just format`.
- Markdown and YAML/JSON are formatted with Prettier too: run `npx prettier --check <changed files>` (or `--write`) on
  every `.md`/`.yml`/`.json` you touch — the pre-commit hook enforces it (`files: \.(js|mjs|cjs|css|html|json|md|yml|yaml)$`
  in `.pre-commit-config.yaml`).
- To lint C++, always run `clang-tidy` directly with the `build/lint` compile-commands database, on the changed
  files only: `clang-tidy-22 -p build/lint <files>`. Never lint with the `cpplint` tool, never run `clang-tidy`
  without `-p`, and do not run `just cpplint` (that is the full CI lint build, very slow). If
  `build/lint/compile_commands.json` is missing or stale, regenerate it with `cmake --preset lint` before linting.
- CI (`.gitlab-ci/`) runs the same tests and lints: keep it green.
- Some `docs/` pages end with "Known issues and decisions". Never report an item again as a new finding.
  - **Accepted**: do not change it unless the task explicitly asks for it.
  - **Later** or **Planned**: if your task already modifies the code concerned by an item, you may fix it in the same
    change, with a test. Say so in your summary. Do not change code outside your task only to fix an item.
  - When an item is fixed, remove it from the page (and describe the new behaviour in the page if needed).
- A change of behaviour described in `docs/` updates the page in the same change. Do not create new doc pages without asking.
