---
name: update-dependencies
description: Update project dependencies by cherry-picking commits from Dependabot branches (dependabot/ prefix). Load when the user asks to update dependencies, handle Dependabot branches/PRs, or cherry-pick bumps (npm, vcpkg, docker). Handles fetching all remotes (origin, upstream, github, ...), listing commits (excluding merge commits), detecting superseded branches and security bumps, PR status, user selection, syncing the local vcpkg checkout ($VCPKG_ROOT), detecting broken shared npm dependencies (migration plan), and re-running tests / rebuilding the docker image after cherry-pick.
user-invocable: true
argument-hint: '[dependabot branch or commit number, optional]'
---

# Update Dependencies — cherry-picking Dependabot commits

Update project dependencies by selectively cherry-picking commits from Dependabot
branches. The user chooses which commits to apply; the agent handles the side
effects (local vcpkg, npm conflicts, tests, docker).

## General rules

- Always work from the repository root (`AGENTS.md` rule).
- Never cherry-pick, push or merge without the user's explicit approval of the
  commit concerned.
- Do not push branches or docker images without explicit authorization.
- If a cherry-pick fails (conflict), stop, show the conflict and propose a
  resolution — never resolve silently.
- If an instruction is ambiguous in a way that materially changes the result
  (e.g. "latest baseline" can mean latest _release_ or latest _master_), ask
  the user which one before acting.

## 1. List available Dependabot commits

Fetch branches from **all remotes** likely to carry Dependabot branches —
`origin`, `upstream`, `github`, or any other configured remote:

```bash
git remote                                   # list configured remotes
# fetch each remote (adapt to those that actually exist):
git fetch origin --prune
git fetch upstream --prune    # if configured
git fetch github --prune      # if configured
# or, simpler, fetch everything at once:
git fetch --all --prune
```

Then list Dependabot branches **across all remotes**:

```bash
git branch -r | grep 'dependabot/'
```

Branches follow the pattern `<remote>/dependabot/<ecosystem>/<...>` (e.g.
`github/dependabot/npm_and_yarn/npm_and_yarn-571e357d2d`,
`github/dependabot/vcpkg/github.com/microsoft/vcpkg-2026.10.16`). Note each
branch's remote of origin: it is the one to fetch again before any re-cherry-pick,
and Dependabot branches often live on the GitHub remote (`github`) even when
`origin` is another forge (GitLab, etc.).

For each branch, list the commits not yet present on the current branch and
identify the bumped dependency:

```bash
# --no-merges: Dependabot branches contain merge commits from the target
# branch; only cherry-pick the actual bump commit(s).
git log --no-merges --oneline <current-branch>..<dependabot-branch>
git show <sha> --stat          # which files are touched
git show <sha> -- package.json vcpkg.json 'container/'  # old → new version
```

If the bump commit is itself a merge commit, cherry-pick with
`git cherry-pick -m 1 <sha>`.

**Detect superseded branches**: group branches by bumped dependency. If several
branches bump the same dependency (e.g. two `npm_and_yarn-xxx` branches for
video.js), only the most recent version is relevant — mark the others as
"superseded" and propose to ignore them.

**PR status & security**: for each branch, check whether the associated Dependabot
PR is already merged or closed (via `gh pr list` / `gh pr view` on the GitHub
remote, or `glab` for a GitLab remote) — do not cherry-pick an already-integrated
bump. Spot **security bumps** (mention in the commit message, GHSA advisory) and
flag them as priority in the table.

## 2. Let the user choose

Present a summary table (commit, ecosystem, dependency, old → new version,
**security**, **PR status**, **superseded**) and ask via `ask_user_question`
(with `multiSelect: true`) which commit(s) to cherry-pick. Suggest a recommended
order (security bumps and simple dependencies first, those breaking peers last)
but the user decides.

## 3. Cherry-pick and handle side effects per ecosystem

Cherry-pick with `git cherry-pick <sha>`, then apply the steps matching the
commit type (detected via touched files and branch name):

### vcpkg (touches `vcpkg.json`, branch `dependabot/vcpkg/...`)

The Dependabot commit updates `builtin-baseline` in `vcpkg.json`. Two distinct
workflows exist — **choose with the user before touching anything** ("latest
baseline" is ambiguous: latest _release_ vs latest _master_).

**A. Keep the Dependabot pin (default).** The local vcpkg checkout must be
synced to the pinned SHA:

```bash
# Read the new baseline from the cherry-picked vcpkg.json
git -C "$VCPKG_ROOT" status                  # check the local checkout is clean
git -C "$VCPKG_ROOT" fetch
git -C "$VCPKG_ROOT" checkout <new-builtin-baseline-value>
```

**B. Track vcpkg master (only on explicit user request).** The baseline moves
to the current master HEAD — a **moving target** (it is out of date again at
the next `git pull`). Rules:

- Do it as a **separate commit** with an exact message (e.g. `Update vcpkg
baseline to latest master (<sha>)`). **Never amend the Dependabot bump**:
  amending keeps the Dependabot message ("Bump to 2026.10.16") while the
  content points to a different commit — message and content contradict each
  other. Any deviation from the Dependabot pin must be visible in the message.
- Never use `vcpkg x-update-baseline` to "sync" with a merged commit: it writes
  the **current HEAD of the local vcpkg checkout** into `builtin-baseline`,
  ignoring any commit or PR. After a `git pull` on master it silently moves
  the pin to today's master. To sync with a merged Dependabot commit, use
  workflow A (checkout the pinned SHA), never pull + x-update-baseline.

```bash
git -C "$VCPKG_ROOT" checkout master && git -C "$VCPKG_ROOT" pull
git -C "$VCPKG_ROOT" rev-parse HEAD          # the new baseline SHA
vcpkg x-update-baseline                      # run from the project root
# check the diff, then commit separately (rule above)
```

For both workflows: if the local checkout has uncommitted changes, report them
to the user before continuing. Then reconfigure/rebuild: `just configure` then
`just build-debug` (or `just build-back` for release). If the baseline points
to a **new version of vcpkg** itself, re-bootstrap the tool:
`"$VCPKG_ROOT/bootstrap-vcpkg.sh" -disableMetrics`.
If `$VCPKG_ROOT` is undefined or the checkout not found, report it to the user.
If another `vcpkg install` / `cmake` is already running on the project (lock
`build/vcpkg/vcpkg_installed/vcpkg/vcpkg-running.lock`), wait for it to finish
before reconfiguring — do not run two configures concurrently on the same
build directory.

### npm (touches `package.json` / `package-lock.json`)

A bump can break other packages depending on the same dependency (peer
dependencies, plugins) — **shared dependencies**. Known project example: bumping
`video.js` 8 → 10 breaks `videojs-mobile-ui` (peer `video.js@^8` pinned even in
its latest version) and `videojs-yt-style` (ships `video.js@^7` in dependencies).
Two-phase check:

**Before the cherry-pick** — analyze the Dependabot branch diff to detect the
conflict (the new version is not in the tree yet, `npm ls` alone is not enough):

```bash
git show <sha> -- package.json              # new version targeted by the bump
npm ls <dependency>                         # who depends on what in the current tree
# compare the new version against the peer/dependencies ranges of dependents
# in node_modules/<pkg>/package.json (e.g. videojs-mobile-ui pins video.js@^8)
```

**After the cherry-pick** — confirm the tree is still installable:

```bash
npm install --dry-run                       # detects ERESOLVE conflicts without changing anything
npm ls <dependency>
```

If the bump breaks dependents (peer conflict detected in the diff, or
`npm install` failing after the cherry-pick):

1. **Do not leave the tree in a broken state**: revert the commit if already
   cherry-picked. Propose a **migration plan** to the user before going further:
   root cause, options (fork with widened peer, `patch-package`, CSS extraction,
   replacement with an internal alternative), execution order, and tests to
   re-run. Get the user to validate the plan before executing it.
2. If no conflict detected, continue normally.

After an accepted npm cherry-pick: `npm install` to update the local lockfile if
needed, then re-run the tests (step 4). Note: `npm install` also runs the install
scripts of updated dependencies (see `allowScripts` below). **Maintain the dev
importmap after a bump**: dependencies loaded directly by the browser in dev are
resolved through the importmap in `front/index.html`. After bumping such a
dependency, always pass every application entry point together so cleanup cannot
remove another graph. For this project, run from the repository root:

```bash
# Fail on resolution warnings, missing/stale entries and unused existing entries
node scripts/gen-importmap.mjs front/index.js videojs-player=front/videojs/videojs-player.js --check

# Merge new/changed entries without deleting existing ones
node scripts/gen-importmap.mjs front/index.js videojs-player=front/videojs/videojs-player.js --write

# Replace the importmap and prune unused entries; refused when warnings make the graph incomplete
node scripts/gen-importmap.mjs front/index.js videojs-player=front/videojs/videojs-player.js --write --prune
```

Every run reports existing entries outside the generated graph. Entries may be
bare specifiers, source files, or `alias=file` pairs; see the script header. A
new or renamed bare specifier otherwise breaks the page at runtime in dev.

**Install scripts (`allowScripts`)**: npm v12 blocks dependency install scripts
unless they are allowed in the root `package.json` `allowScripts` field, which
pins **exact versions** (e.g. `"core-js@3.52.0": true`). After bumping a
dependency that has an `allowScripts` entry, check that the entry still matches
the new locked version (`npm ls <dependency>`): if the version changed, update
the pin (e.g. via `npm approve-scripts <pkg>`) and amend it into the
cherry-picked commit — otherwise the dependency's install script is silently
skipped and the build may break. Also watch for packages that **newly gain** an
install script in the bump.

**Lockfile**: if `npm install` modifies `package-lock.json` after the cherry-pick,
ask the user whether to **amend it into the cherry-picked commit**
(`git add package-lock.json && git commit --amend --no-edit`) or make a
**separate commit**. Careful: amend only touches the **last** commit — if several
cherry-picks are chained, prefer the separate commit (or amend at each step). In
case of a **conflict on `package-lock.json`** during the cherry-pick: do not
resolve by hand — regenerate the lockfile
(`git checkout --theirs package-lock.json && npm install && git add package-lock.json && git cherry-pick --continue`).

### docker (touches `container/*.containerfile`, `.gitlab-ci/docker.yml`)

Rebuild the affected image **locally** (never push without authorization):

```bash
# App image (build context is dist/, generated by just build-back):
just build-back
docker build -f container/Containerfile -t simple-video-cms:local dist

# Tunnel image (if container/tunnel.containerfile is touched, context = root):
docker build -f container/tunnel.containerfile -t simple-video-cms-tunnel:local .
```

Refer to `docs/deployment.md` and `.gitlab-ci/docker.yml` for exact tags and
contexts.

### README (section `Third Parties`) — all ecosystems

The `Third Parties` section of `README.md` lists **only direct production
dependencies** (name, URL, license) — no dev dependencies (e.g. vitest), no
transitive dependencies, no external tools (Node.js, vcpkg). Do not add those.

After each cherry-pick, check whether the bumped dependency appears in that
section. If the bump affects the listed information (new direct prod dependency
to add, license or URL change, removed dependency), update the section and ask
the user whether to **amend it into the cherry-picked commit** or make a
**separate commit** (same rule as the lockfile: amend only touches the last
commit). A plain version bump requires no update if the section does not track
versions.

## 4. Re-run associated tests after each cherry-pick

| Commit ecosystem                              | Command                                                                          |
| --------------------------------------------- | -------------------------------------------------------------------------------- |
| JavaScript / front (`package.json`, `front/`) | `just check-front` (vitest tests + eslint); targeted: `just test-front <filter>` |
| C++ (`vcpkg.json`, `back/`, `common/`)        | `just check-back` (`just test-back` + `just test-common`)                        |
| Docker (`container/`)                         | image rebuild (step 3) + check the container starts if relevant                  |

For front bumps touching runtime behavior (e.g. preact, video.js), **offer as an
option** the e2e suite `just e2e` (heavy: tunnel + fixtures, see
`playwright.config.js`) — only run it if the user agrees.

If tests fail after a cherry-pick: do not chain another commit, report the
failures to the user and propose a fix or a revert (`git cherry-pick --abort` if
in progress, or a revert of the commit).

## 5. End of session

Summarize: cherry-picked commits, tests run and their results, rebuilt images,
ignored superseded branches, and what remains pending on the Dependabot branches.
Propose to handle the remaining commits. If the user wants to share the result,
propose to **create a branch + MR** (via the `glab` skill for GitLab,
`gh pr create` for GitHub) — only on their explicit request.
