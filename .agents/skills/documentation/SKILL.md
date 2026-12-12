---
name: documentation
description: Write and maintain documentation for this project. Trigger with "write docs for", "document this", "create a README", "write a runbook", "onboarding guide", or when the user needs help with any form of technical writing.
user-invocable: true
---

# Documentation — simple-video-cms

## Project doc rules (from root AGENTS.md)

- **`docs/` pages are reference documentation (the why), not instructions.** They explain cross-cutting mechanisms and invariants.
- **A change of behaviour described in `docs/` updates the page in the same change.** Never leave docs stale.
- **Do not create new doc pages without asking.** Add to an existing page when possible.
- **"Known issues and decisions" sections**: never report an item again as a new finding.
  - **Accepted**: do not change unless explicitly asked.
  - **Later/Planned**: may be fixed in the same change if the task touches that code — say so in the summary.
  - When fixed, remove the item from the page and describe the new behaviour if needed.

## Existing docs pages

| Topic                                     | Page                      |
| ----------------------------------------- | ------------------------- |
| Video rights, roles, groups               | `docs/permissions.md`     |
| Sessions, cookies, passwords, auth flows  | `docs/auth.md`            |
| Upload, FFmpeg, HLS playlist/segments     | `docs/video-streaming.md` |
| Video session rules (anti-download, bans) | `docs/video-session.md`   |
| Service worker, offline cache, downloads  | `docs/offline.md`         |
| Container, env vars, data dirs, CI deploy | `docs/deployment.md`      |
| Schema, migrations, locking, cascades     | `docs/database.md`        |
| Test coverage commands, scope, target     | `docs/coverage.md`        |

`AGENTS.md` files (root, `back/`, `front/`, `common/`, `.gitlab-ci/`) are **instructions**, not docs — they tell the agent how to work, `docs/` explains why things are the way they are.

## Document types for this project

### docs/ page (reference)

- What mechanism this covers and why it exists
- Key files involved
- Invariants and contracts between components
- Pitfalls when changing
- "Known issues and decisions" at the end

### AGENTS.md (instructions)

- Commands table (goal → command)
- Layout of the directory
- "Read before changing" pointers to docs pages
- Code style rules
- Tests how-to
- "Do not" list

### README

- What this is, quick start (< 5 min), configuration, third-party credits

## Principles

1. **Write for the reader** — docs/ is for someone who needs to understand the system; AGENTS.md is for an agent working in the repo.
2. **Start with the most useful information** — don't bury the lede.
3. **Show, don't tell** — code examples, commands, file paths.
4. **Keep it current** — update the docs page in the same commit as the behaviour change.
5. **Link, don't duplicate** — reference other docs pages and AGENTS.md files instead of copying.
6. **Known issues**: when you fix one, remove it from the page. Never re-report an accepted item.
