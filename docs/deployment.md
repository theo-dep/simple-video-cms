# Deployment

Local setup and the list of environment variables are in the [README](../README.md). This page explains how a release is built,
packaged and deployed, and what must stay true for it to work.

## Release artifact: `dist/`

A release is a single directory, `dist/`, run as-is:

- `cmake --preset vcpkg` (install prefix `dist`) + `cmake --build --preset vcpkg-release --target install` installs the **statically
  linked** `back` binary (`add_link_options(-static)` in `CMakeLists.txt`) into `dist/`.
- `npx rollup -c front/rollup.config.js` writes the front bundle (hashed files, `index.html`, `sw.js`, `manifest.json`, icons)
  into the same `dist/`.
- `just start-prod` builds the first two points, then runs `./dist/back` through
  `scripts/start-with-demo-seed.sh` (same for `just start-dev`): both recipes export an absolute
  `DATA_DIR` (`<repo>/data`), so dev and prod share the same database, and a fresh database is
  seeded once with the demo dataset (see `scripts/seed-demo-app.sh`).

In Release the server serves the front from its **current directory** (`bundle_dir = current_path()` in `back/server.cpp`), and
`main.cpp` sets the current directory to the binary's directory. So the binary and the bundle must sit side by side. In Debug it
serves `front/` sources, `build/` and `node_modules/` from the repository instead.

## Data

Everything persistent lives in `data/` (`common/filesystem.cpp`, `back/database.cpp`). Via `just start-dev` /
`just start-prod` that is `<repo>/data` (absolute `DATA_DIR` exported by the Justfile, shared by both); a manually
launched binary defaults to `data/` next to the binary:

```
data/
├── video.db          SQLite database
├── videos/<id>       uploaded source files
├── videos/hls_<id>/  HLS playlist + segments
├── thumbnails/<id>
└── logs/             back.log, front.log
```

In the container this is `/server/data`, mounted as the `data` volume in `container/compose.yml`. Losing it loses all videos and users.

## Configuration

- Runtime: environment variables read once at startup in `back/env.h` (`WEBSITE_NAME`, `SHORT_WEBSITE_NAME`, `BACK_HOST`,
  `BACK_PORT`, `SUPER_ADMIN_USERNAME`, `DATA_DIR`: the data directory — database, videos,
  thumbnails, logs; default `data` next to the back binary, relative paths resolve against it; the automated tests point it
  at a fresh temporary directory so they never touch a dev database). The super admin is created at startup if missing.
- Build time: in Release, cookies are `__Host-` prefixed and `Secure` (`common/cookie.cpp`), so login requires HTTPS.
  `-DNO_SECURE=ON` removes both, to test a release build over plain HTTP (e.g. from a phone on the LAN). Never ship it.
- TLS is not handled by the server: it listens in plain HTTP; HTTPS is provided by the reverse proxy in front of it,
  configured in a separate repository (`gre-reverse-proxy-conf`), not in this project nor in the deployment
  configuration repository.

## Container

- `container/Containerfile`: `FROM scratch`, copies the build context to `/server/`, exposes 8080, runs `/server/back`. It works only
  because the binary is static. The build context is `dist/`: `docker build -f container/Containerfile -t ... dist`.
- `container/ci.containerfile`: CI build image (Ubuntu 26.04, clang 22, clang-tidy, llvm 22, mono for vcpkg's NuGet cache, npm).
- `container/tunnel.containerfile`: review app tunnel client image. Single stage on Ubuntu 26.04: apt `npm`, then `npm ci --ignore-scripts` from `package.json` + `package-lock.json` (the tunnelpp version is pinned there). Scripts are skipped because the project `postinstall` needs `front/`; the `@theo-dep/tunnelpp` binary download is run manually instead, and the client is moved to `/usr/local/bin`. The binary is dynamically linked to glibc/libstdc++, hence the non-scratch base.
- `container/compose.yml`: one `server` service, port 8080, `data` volume.

## CI pipeline (`.gitlab-ci.yml`, `.gitlab-ci/*.yml`)

Stages: `.pre` → `build` → `test` → `lint` → `review` → `deploy`.

| Trigger        | Jobs                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Merge request  | build CI image, debug build (tests + coverage), release build, docker builds, back/front tests, back/front lint, review deploy |
| Default branch | build CI image, release build, docker build, `docker release image`, `deploy preprod`                                          |
| Tag (manual)   | `deploy production`                                                                                                            |

- Every C++ job uses the CI image `$CONTAINER_CI_IMAGE` (`ci:clang-22`), rebuilt in `.pre`.
- vcpkg binaries are cached in the GitLab NuGet registry, downloaded sources in the generic package registry
  (`.gitlab-ci/scripts/vcpkg-asset-provider.sh`), so a CI build does not recompile FFmpeg every time.
- `docker build` pushes `$CONTAINER_TEST_IMAGE` (tag = branch slug). `docker tunnelpp build` pushes `$CONTAINER_TUNNEL_IMAGE`
  (the `tunnelpp-client` image, built from the repository root, see `container/tunnel.containerfile`). Review apps run the app
  image on a dedicated docker network and, through a [tunnelpp](https://github.com/theo-dep/tunnelpp) client container on the
  same network, expose it at a random `tunnel.ouyoka.dev` subdomain (the URL reported by the client becomes the GitLab
  environment URL). The token comes from the `TUNNELPP_TOKEN` GitLab variable, never from this repository. Apps are stopped
  manually or after one week; the client picks a new random subdomain on each deploy and reconnection.
- The review app is seeded with a demo database at every deploy: its `data` lives in a named docker volume (dropped on redeploy
  and on `stop review`) and is populated from the `demo-1.0.0` video fixtures package through the real API
  (`scripts/seed-demo-app.sh` + `scripts/seed-demo.mjs`, run in a one-off CI image container on the review network —
  seeding the 6 CC-BY clips takes a few seconds, no packaged database needed). Result: 6 videos (5 public, 1 restricted to the
  demo user), super admin with the password of the `SUPER_ADMIN_PASSWORD` GitLab variable; the demo users and the
  demo admin are created without a password (first-connection flow).
- `docker release image` retags it as the commit SHA and `latest`. Pre-production and production are deployed with
  `docker compose` from a separate configuration repository (`simple-video-cms-vietvodao-configuration`); production retags
  the SHA image with the git tag.
- Release process: a release tag is always put on a commit of `develop` (the default branch) that already went through
  its pipeline, so the `$CONTAINER_RELEASE_IMAGE` of that commit exists when `deploy production` pulls it. Tagging
  another commit (a feature branch, a commit whose pipeline failed or never ran) makes the production job fail.

## Pitfalls when changing this

- Adding a dynamically linked dependency breaks the `FROM scratch` image (the binary must stay static).
- Moving files in `dist/` or changing the working directory logic breaks static file serving and the `data/` location.
- Release serves a file list built once at the first request (`STATIC` in `back/modules/front.cpp`): files added to `dist/` after start are
  not served until restart.
- `index.html` and `sw.js` must stay `no-cache`, hashed files `immutable`: see `docs/offline.md`.
- A job without `.merge-rules`/`.deploy-rules` runs on every pipeline; check the rules when adding a job.
- Changing `ci.containerfile` rebuilds the CI image used by every job of the pipeline.

## Known issues and decisions

Status: **Planned** (a GitLab issue exists), **Later** (accepted improvement, no issue yet),
**Accepted** (known and intended for now), **Open** (not decided yet).

- **Accepted** — The super admin (`SUPER_ADMIN_USERNAME`) is created without a password. Right after deploying a fresh
  install, set its password at once through the login page (first connection, `/api/add-password`): until then anyone
  who knows the username can set it (see [auth.md](auth.md)).
