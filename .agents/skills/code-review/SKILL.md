---
name: code-review
description: Review code changes for this project (C++26 back + Preact/htm front). Trigger with a PR URL or diff, "review this before I merge", "is this code safe?", or when checking a change for N+1 queries, injection risks, missing edge cases, or error handling gaps.
argument-hint: '<PR URL, diff, or file path>'
user-invocable: true
---

# Code Review — simple-video-cms

Review code changes with a structured lens on security, performance, correctness, and project conventions.

## Usage

```
/code-review <PR URL, MR number, or file path>
```

Review the provided code changes: @$1

If no specific file or URL is provided, ask what to review.

### GitLab MR input

If the input is a GitLab MR number or URL, resolve it with the `glab` skill before reviewing:

```bash
glab mr view <MR_ID>            # title, description, status
glab mr diff <MR_ID> --color=never --raw   # the diff to review
glab mr note list <MR_ID> -F json          # existing discussions, to avoid repeating them
```

After the review, offer to post the verdict on the MR (`glab mr note create <MR_ID> -m "..."`) and critical issues as inline comments (`--file` / `--line`). Never post without the user's approval.

## Project-specific checks

### C++ (back/, common/)

- **Lint**: changed files only — `clang-tidy-22 -p build/lint <files>`. Never `just cpplint` (full CI lint, very slow). Regenerate DB with `cmake --preset lint` if stale.
- **Compiler flags**: `-Wall -Wextra -Werror -pedantic` — zero warnings allowed.
- **Style**: clang-format (4 spaces, braces on own line for functions/classes), clang-tidy naming (`CamelCase` classes, `lower_case` functions/vars, `_` prefix private members).
- **Includes**: same-library headers with `""`, others with `<>`, blank line between blocks.
- **Modern C++26**: prefer `std::format`, `std::filesystem`, ranges.
- **Logging**: `logging::error{ "..." }` from `common/logging`, never `std::cout`.
- **Database**: any write in `database.cpp` or change to `databasemodel.h` needs a versioned migration + test (`docs/database.md`).
- **API contract**: any route or JSON model change in `back/` must be mirrored in `front/api.js` — flag mismatches.

### Front (Preact + htm, no JSX, no TypeScript)

- **No `fetch` outside `api.js`** — all API calls go through the `api` object.
- **Style**: Prettier (2 spaces, single quotes, semicolons, printWidth 150). ESLint: unused vars are errors, prefix unused params with `_`.
- **Components**: named `export function Foo(...)` returning `` html`...` ``; pages use `export default`.
- **Import paths**: relative with `.js` extension.
- **Tests**: mock `../api.js` with `vi.mock(...)` before import; query DOM by role/label, not CSS class.

### Never touch

- `build/`, `dist/`, `coverage/`, `node_modules/`, `vcpkg_installed/`
- `front/index-prod.html` (generated)
- Generated/vendored content

### Tests

- Every behaviour change must come with a test (test first, watch fail, then fix).
- Back: Catch2, real handlers + in-memory DB, no mocks (except `FakeVideoProcessor`).
- Front: Vitest, `vi.mock` before import, Testing Library queries by role.

## Review dimensions

### Security

- SQL injection (sqlite_orm parameterised queries), XSS, CSRF
- Auth/authorization: video rights (`docs/permissions.md`), session checks (`docs/auth.md`)
- Path traversal in file serving (`video_path`, `thumbnail_path`)
- Secrets in code or logs
- Video session anti-scraping rules (`docs/video-session.md`)

### Performance

- N+1 queries in `database.cpp`
- Synchronous upload holds file in memory multiple times (known issue, `docs/video-streaming.md`)
- FFmpeg remux is synchronous in the request handler
- Unbounded queries or loops

### Correctness

- Edge cases (empty input, null, overflow)
- Error handling — `std::optional::and_then` chains in video processing
- Race conditions (sessions, video sessions)
- Segment naming contract: `video.cpp` pattern ↔ `VideoSession` parsing ↔ `sw.js` regex — must change together

### Maintainability

- Naming per clang-tidy / Prettier conventions
- Single responsibility per module
- Doc sync: behaviour change → update matching `docs/` page in same commit

## Output format

Issue numbering (`#` column) is a **single continuous sequence across all issue tables**: Critical Issues start at 1, then Project Convention Violations continue from the next number, then Suggestions continue again. Every issue raised in the review has a unique number, so it can be referenced unambiguously (e.g. "issue 7") regardless of which section it appears in. Skip empty sections without consuming numbers.

```markdown
## Code Review: [PR title or file]

### Summary

[1-2 sentence overview]

### Critical Issues

| #   | File | Line | Issue | Severity |
| --- | ---- | ---- | ----- | -------- |
| 1   | ...  | ...  | ...   | ...      |
| 2   | ...  | ...  | ...   | ...      |

### Project Convention Violations

| #   | File | Line | Rule | Fix |
| --- | ---- | ---- | ---- | --- |
| 3   | ...  | ...  | ...  | ... |

### Suggestions

| #   | File | Line | Suggestion | Category |
| --- | ---- | ---- | ---------- | -------- |
| 4   | ...  | ...  | ...        | ...      |
| 5   | ...  | ...  | ...        | ...      |

### What Looks Good

- [Positive observations]

### Verdict

[Approve / Request Changes / Needs Discussion]
```

## Tips

1. **Provide context** — "this is a hot path" or "this handles PII" helps focus.
2. **Specify concerns** — "focus on security" or "check the API contract" narrows the review.
3. **Include tests** — check that behaviour changes come with tests, written first.
