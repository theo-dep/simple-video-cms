# E2E tests (Playwright + tunnelpp)

End-to-end suite driving the real application through the public tunnel
`https://video.tunnel.ouyoka.dev` (one Playwright project per browser: chromium, firefox, webkit).

## Run

```bash
npx playwright install chromium firefox webkit   # once, per machine (try --with-deps if system libs are missing)
just fetch-test-fixtures                         # download + verify the video fixtures into test-fixtures/
just e2e                                         # = fetch-test-fixtures + npx playwright test
just e2e-headed                                  # headed browsers
npx playwright test --project=chromium           # one browser only
node tests/e2e/seed.mjs                                # re-seed the dataset standalone (against the local back, E2E_SEED_BASE_URL)
```

## Video fixtures (`just fetch-test-fixtures`)

The seeded videos are open-licensed clips (Blender Foundation movies, **CC-BY 3.0**,
see `tests/scripts/SOURCES.md` for URLs and licences), served as a versioned
`test-video-fixtures-<version>.tar.gz` archive in the GitLab generic package registry:

- `tests/scripts/fetch-test-fixtures.sh` downloads it, checks the sha256 recorded in
  `tests/scripts/test-fixtures.env`, and extracts it into `test-fixtures/` (gitignored).
  The package is **public: the download is anonymous** — locally no `GITLAB_TOKEN` is needed
  (one from the root `.env` is only sent when present); in CI the `e2e test` job sends
  `JOB-TOKEN` via the `.fetch-test-fixtures` template (`.gitlab-ci/fixtures.yml`), no `just`
  involved. `GITLAB_TOKEN` (a GitLab PAT with `write_package_registry`, documented in
  `tests/.env.example`, never committed) is only required to **publish** an archive.
- `tests/e2e/seed.mjs` reads `test-fixtures/manifest.json` and resolves the two videos **by role**
  (`public` / `restricted`), no hardcoded file names. `TEST_FIXTURES_DIR` overrides the
  extraction directory; `TEST_FIXTURES_ENV_FILE` selects another tier (e.g. the `demo-` one).
- To publish a new version: `just upload-test-fixtures <version>` (needs `GITLAB_TOKEN`
  with `write_package_registry` in the root `.env`, see `tests/.env.example`).

`playwright.config.js` reads `E2E_BASE_URL` (default `https://video.tunnel.ouyoka.dev`); CI sets it to its
own random subdomain. Vitest (`front/tests`, `vitest.config.js`) and Playwright (`tests/e2e/*.spec.js`) never pick
each other's files.

## What globalSetup does (`tests/e2e/global-setup.js`)

1. Loads `.env` with a hand-rolled parser (no dotenv dependency); real environment wins.
2. Unless `E2E_SKIP_SPAWN=1` (CI starts the stack itself): spawns the debug back
   (`build/vcpkg/Debug/back`, built with `just build-debug`) on a **free port** with a **fresh temporary
   `DATA_DIR`** — the e2e suite never reads or writes the dev database (`build/vcpkg/Debug/data`) — and the
   tunnelpp client
   (`npx tunnelpp-client --server wss://tunnel.ouyoka.dev --token "$TUNNELPP_TOKEN" --local <localBack> --subdomain <subdomain>`,
   same as `just start-tunnel`; subdomain defaults to the first label of `E2E_BASE_URL`, i.e. `video`).
3. Polls `GET <baseURL>/api/refresh` (up to 90 s) until the app answers through the tunnel; a dead tunnel
   client or an unanswered tunnel fails the run with a clear message — there is **no localhost fallback**
   for the browser tests.
4. Seeds the deterministic dataset (below) through the real API **through the tunnel** (`E2E_SEED_BASE_URL`
   is set to the tunnel URL): multipart uploads and compressed responses both work through the tunnelpp
   proxy since `0.1.0-alpha.12` (tunnelpp issues #36 and #40). `global-teardown.js` kills the spawned
   processes and removes the temporary `DATA_DIR`.

## Environment variables (names only — never commit real values)

| Variable               | Used for                                                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `TUNNELPP_TOKEN`       | tunnelpp auth (root `.env`, like `just start-tunnel`; see `.env.example`)                                                          |
| `SUPER_ADMIN_USERNAME` | super admin name (default `admin`, see `back/env.h`)                                                                               |
| `E2E_USER_USERNAME`    | seeded plain test user (default `e2e-user`)                                                                                        |
| `E2E_BASE_URL`         | tunnel target (default `https://video.tunnel.ouyoka.dev`)                                                                          |
| `E2E_TUNNEL_SUBDOMAIN` | tunnel subdomain when spawning the client yourself                                                                                 |
| `E2E_SEED_BASE_URL`    | where the seed (multipart uploads) talks to the app (default `http://127.0.0.1:8080`; globalSetup and CI set it to the tunnel URL) |
| `E2E_SKIP_SPAWN`       | `1` = stack managed externally (CI), globalSetup only waits + seeds; the job also sets `DATA_DIR`                                  |

Test-only credentials (`GITLAB_TOKEN`, `SUPER_ADMIN_PASSWORD`, `E2E_USER_PASSWORD`) are not app
configuration: they are documented in `tests/.env.example` — copy them into the root `.env`
(gitignored) or export them.

## Seeded dataset (`tests/e2e/seed.mjs`, idempotent, works on a clean database)

- super admin `SUPER_ADMIN_USERNAME` (password `SUPER_ADMIN_PASSWORD`)
- plain user `E2E_USER_USERNAME` (default `e2e-user`, password `E2E_USER_PASSWORD`)
- tag `E2E Tag`, location `E2E Location`, author `E2E Author`
- video `E2E public video` — public (fixture role `public` in `test-fixtures/manifest.json`)
- video `E2E restricted video` — restricted to the test user, with the seeded tag/author/location
  (fixture role `restricted` in `test-fixtures/manifest.json`)

Uploads go through `POST /api/admin/add-video` (multipart, like `front/api.js`) against the tunnel
(`E2E_SEED_BASE_URL` set to the tunnel URL by globalSetup; the standalone `node tests/e2e/seed.mjs` default is the
local back `http://127.0.0.1:8080`), and the back runs the real FFmpeg HLS conversion. Existing entries
(matched by name/title) are reused; the test user's password is reset to `E2E_USER_PASSWORD` on each run.

## Demo seed for the review app (`seed-demo.mjs`)

`tests/e2e/seed-demo.mjs` seeds the **demo** dataset used by the GitLab review app (`deploy review`,
`.gitlab-ci/deploy.yml`): every video of the `demo-1.0.0` fixtures package (extracted into
`test-fixtures-demo/`, override with `TEST_FIXTURES_DIR`), all public except the `restricted` role
which is visible only to the seeded test user. Idempotent (videos matched by title are reused, the
user's password is reset on each run). Credentials are the same variables as the e2e suite
(`SUPER_ADMIN_PASSWORD`, `E2E_USER_PASSWORD`). Run standalone with
`node tests/e2e/seed-demo.mjs` (against the local back, `E2E_SEED_BASE_URL`), or through
`tests/scripts/seed-demo-app.sh`, which waits for the app, fetches the demo fixtures from the
packages registry and runs the seed — that is what the review job executes inside a one-off CI
image container on the review docker network.

## Specs (`tests/e2e/*.spec.js`)

- `home.spec.js` — home page title/manifest, anonymous `/api/refresh` shows only the public seeded video
- `auth.spec.js` — UI login/logout with the seeded user, bookmark flow, wrong-password error
- `videos.spec.js` — video list, public video page + player, restricted video visibility rules,
  playlist/segment video-session protocol (400/401/403/200 cases, `docs/video-session.md`)
- `admin.spec.js` — super admin UI login, tag CRUD through the API, anonymous 401 on admin routes
- `offline.spec.js` — `/sw.js` served, service worker registers and activates (`docs/offline.md`)
