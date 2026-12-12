---
name: glci
description: Run and debug GitLab CI pipelines locally with glci (offline lint, pipeline graph, simulated and real local runs). Load when working on .gitlab-ci.yml, validating CI changes, or reproducing a pipeline locally.
---

# glci — local GitLab CI pipeline runner

`glci` (from [gitlab-org/ci-cd/runner-tools/glci](https://gitlab.com/gitlab-org/ci-cd/runner-tools/glci)) runs GitLab CI pipelines locally: it lints the YAML, renders the pipeline graph, and can simulate or really execute jobs with Docker. Use it to verify `.gitlab-ci.yml` changes before pushing.

## Prerequisites

- Installed `glci`: see [installation instructions](https://gitlab.com/gitlab-org/ci-cd/runner-tools/glci#installation). Prebuilt binaries are on the [releases page](https://gitlab.com/gitlab-org/ci-cd/runner-tools/glci/-/releases), e.g.:

  ```bash
  curl -L https://gitlab.com/gitlab-org/ci-cd/runner-tools/glci/-/releases/latest/downloads/glci-linux-amd64 -o /usr/local/bin/glci
  chmod +x /usr/local/bin/glci
  ```

- `glci run` / `glci run --simulate` additionally need a reachable **Docker daemon**.
- No token or GitLab account is needed for `lint` / `show` / `--simulate`.

Check it is available with `which glci`. If it is missing, install it before trying to verify a pipeline — do not silently skip verification.

## Commands

Run from the repo root, against the entry file `.gitlab-ci.yml` (it resolves `include:` itself).

### Lint (offline, always available)

```bash
glci lint -f .gitlab-ci.yml
```

Validates syntax, `include:`, `extends:`, `!reference`, `rules:`. Exit 1 = YAML problem, exit 2 = environment problem.

### Pipeline graph

```bash
glci show -f .gitlab-ci.yml                      # default context
glci show -f .gitlab-ci.yml --context merge_request
glci show -f .gitlab-ci.yml --context branch=main
glci show -f .gitlab-ci.yml --context tag=v1.2.3
glci show -f .gitlab-ci.yml --context env=KEY=VALUE
```

Renders which jobs run in a given context (rules evaluation, DAG, `parallel:matrix`). `--context` valid types: `branch=NAME`, `merge_request`, `tag=NAME`, `env=NAME`.

### Simulated execution (needs Docker)

```bash
glci run --simulate -f .gitlab-ci.yml
```

Builds the execution plan with scripts echoed and dummy artifacts — catches artifact-flow and variable-interpolation regressions without running anything real.

### Real local execution (needs Docker)

```bash
glci run -f .gitlab-ci.yml                          # full pipeline
glci run <job...> -f .gitlab-ci.yml                 # specific jobs
glci run <job> -f .gitlab-ci.yml --reuse-artifacts  # one job, reusing upstream artifacts
```

Pulls images, starts services, runs scripts for real. Use `--reuse-artifacts` to re-run a single changed job without redoing upstream work.

## Gotchas

- The pipeline of this project **cannot be fully run locally** (self-hosted runners, secrets, registry): use `lint` + `show` + `--simulate`, and run the local equivalent of the job you touched (see `.gitlab-ci/AGENTS.md`), then check the real pipeline on GitLab after pushing.
- YAML formatting is checked separately with `npx prettier --check .gitlab-ci.yml .gitlab-ci/`.
- If the same lint error persists after two attempts, stop and surface it verbatim instead of retrying — push to GitLab and use its CI Lint if local tooling is the blocker.
