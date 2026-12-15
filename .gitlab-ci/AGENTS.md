# AGENTS.md — .gitlab-ci

GitLab CI pipeline of the project. Entry point: `/.gitlab-ci.yml` (stages, global variables, includes); jobs live in this
directory, one file per concern. Pipelines run on a self-hosted GitLab (`gitlab.devau.co`) with tagged runners.

**The pipeline cannot be run locally.** Run the local equivalent of the jobs you touch (table below) and tell the user
what must be checked in the next pipeline.

## Files

| File                                         | Content                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `common.yml`                                 | Shared templates: runner tags (`.dev-tags`), rules (`.merge-rules`, `.deploy-rules`, `.tag-rules`), vcpkg + npm install (`.install-job`)                                                                                                                                                                                                                                                             |
| `.pre.yml`                                   | `build ci image`: builds `container/ci.containerfile` (clang 22, clang-tidy, llvm 22, mono) as `$CONTAINER_CI_IMAGE`                                                                                                                                                                                                                                                                                 |
| `build.yml`                                  | `debug build` (debug binaries shared via cache), `release build` (`dist/` + front bundle)                                                                                                                                                                                                                                                                                                            |
| `docker.yml`                                 | `.docker-job` (docker-in-docker, registry login), `docker build` of `container/Containerfile` from `dist/`, `docker tunnelpp build` of `container/tunnel.containerfile` from the repo root                                                                                                                                                                                                           |
| `test.yml`                                   | `back test` (Catch2 JUnit + ASan/UBSan + clang source-based coverage via llvm-cov), `front test` (Vitest JUnit + v8 coverage), `e2e test` (Playwright on chromium/firefox/webkit through a random tunnelpp subdomain)                                                                                                                                                                                |
| `fixtures.yml`                               | `.fetch-test-fixtures`: hidden template, before_script downloads the versioned test video fixtures from the generic packages registry into `test-fixtures/` (JOB-TOKEN)                                                                                                                                                                                                                              |
| `lint.yml`                                   | `back lint` (clang-tidy through the `lint` preset + codequality report via `.gitlab-ci/scripts/clang-tidy-codequality.mjs`), `front lint` (ESLint + codequality report via `eslint-formatter-gitlab`)                                                                                                                                                                                                |
| `security.yml`                               | SAST, SAST-IaC, secret detection, container scanning via the GitLab security templates (`AST_ENABLE_MR_PIPELINES: "true"` so they run on MR pipelines)                                                                                                                                                                                                                                               |
| `review.yml`                                 | review app per MR (`deploy review` + `stop review`: container + tunnelpp client, at a random `tunnel.ouyoka.dev` subdomain, database seeded with the `demo-1.0.0` fixtures — CI entry point `.gitlab-ci/scripts/seed-review-app.sh`, which streams `tests/scripts/seed-demo-app.sh` into a one-off container on the review network); `needs` the docker jobs so it starts in parallel with the tests |
| `deploy.yml`                                 | release image tagging, pre-production (default branch), production (manual, on tag)                                                                                                                                                                                                                                                                                                                  |
| `.gitlab-ci/scripts/vcpkg-asset-provider.sh` | vcpkg asset cache in the GitLab generic package registry (download once, then reuse)                                                                                                                                                                                                                                                                                                                 |

## When jobs run

- Merge request pipelines (`.merge-rules`): CI image, builds, docker builds, tests, lints, security scanners, review app.
- Default branch (`.deploy-rules`): CI image, release build, docker build, release image, deploy pre-production.
- Tags (`.tag-rules`, manual): deploy production.
- vcpkg binaries are cached in the project NuGet registry (`VCPKG_BINARY_SOURCES`), sources through the asset script:
  a cold cache makes builds very long, it is not a failure.

## Local equivalents

| CI job                      | Local command                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------------- |
| `debug build` + `back test` | `just check-back`                                                                               |
| `front test`                | `just test-front-coverage`                                                                      |
| `front lint`                | `just eslint`                                                                                   |
| `e2e test`                  | `just e2e`                                                                                      |
| `deploy review` seed        | `E2E_SEED_BASE_URL=http://127.0.0.1:8080 tests/scripts/seed-demo-app.sh` (against a local back) |
| `back lint`                 | `just cpplint` (slow)                                                                           |
| `release build`             | `just build-back && just build-front`                                                           |
| YAML format                 | `npx prettier --check .gitlab-ci.yml .gitlab-ci/`                                               |

## Rules

- Reuse the templates of `common.yml` (`extends`, `!reference`) instead of duplicating rules, tags or install steps.
- Keep the job commands in sync with the `Justfile` and `CMakePresets.json`: a renamed target or preset must be changed in both.
  The `front test` coverage flags must match `just test-front-coverage` (same include/exclude); there is no `just` in the CI
  image, so the flags are duplicated on purpose.
- `debug build` builds only the shared libs (`common`, `back_common`) and pushes `build/vcpkg/` to the cache
  (keyed on `$CI_COMMIT_SHA`). `back test` and `e2e test` pull that cache and only link their own executables
  (`back_tests`/`common_tests` / `back`) — the libs are compiled once, executables with coverage+ASan symbols
  stay out of the cache. Keep `BUILD_TARGETS` consistent when adding a target.
- The CI image tag (`ci:clang-22` in `/.gitlab-ci.yml`) names the toolchain: change it together with the compiler version
  in `container/ci.containerfile` and `CMakePresets.json`.
- Never write secrets in these files: tokens come from GitLab variables (`CI_JOB_TOKEN`, `CI_REGISTRY_PASSWORD`, `TUNNELPP_TOKEN` for the review app tunnel, ...).

## Do not (without asking)

- Modify `deploy.yml` jobs `deploy preprod`, `deploy production` or `docker release image`: they act on real servers and
  the deployment configuration repository.
- Change rules so that a deploy job runs automatically, or remove `when: manual` from production.
- Change runner tags, the docker-in-docker version or the vcpkg cache variables.

See `docs/deployment.md` for the container and the environments.
