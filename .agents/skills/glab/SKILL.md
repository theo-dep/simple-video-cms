---
name: glab
description: Interact with GitLab Merge Requests (MRs) using the glab CLI tool. Use this skill to show MR details, fetch changes, list existing discussions and add comments.
---

# GitLab CLI Tool - AI Agent Usage Guide

## Overview

The `glab` CLI tool provides command-line access to GitLab merge request functionality, allowing AI agents to interact with GitLab's API programmatically.
This guide explains how to use the tool effectively for common merge request operations.

**Note:** This project uses `glab` (GitLab official CLI) instead of the deprecated `gitlab-cli`.

## Prerequisites

Before using `glab`, ensure you have:

- Installed `glab`: See [glab installation instructions](https://github.com/profclems/glab)
- Authenticated with GitLab: Run `glab auth login` and follow the prompts (check first with `glab auth status`)

## Available Commands

### 1. Get Merge Request Details

```bash
glab mr view <MR_ID | branch> [--comments] [--web]
```

**Examples:**

```bash
# View MR #42 details
glab mr view 42

# View MR details with comments
glab mr view 42 --comments

# View current branch MR
glab mr view
```

**Output:**
Displays title, description, author, status, and optionally comments/discussions.

### 2. Get Merge Request Diffs

```bash
glab mr diff [<MR_ID | branch>] [--color=never] [--raw]
```

**Examples:**

```bash
# View diff for MR #42
glab mr diff 42

# View diff for current branch
glab mr diff

# View raw diff (no colors)
glab mr diff 42 --color=never --raw
```

**Output:**
Shows the complete diff of the merge request.

### 3. List Merge Request Discussions

```bash
# View MR with all comments
glab mr view <MR_ID> --comments

# List all discussions for an MR
glab mr note list <MR_ID>
```

**Examples:**

```bash
# List discussions for MR #42
glab mr view 42 --comments

# List discussions in JSON format
glab mr note list 42 -F json
```

**Output:**

```
---- Comment by @alice ----
  File: src/auth.cpp  Line: 42 (new)
This implementation looks good, but we should add more tests.

> Reply by @bob:
> Good point, I'll add them in a follow-up MR.

---- Comment by @charlie ----
  File: README.md
The documentation needs to be updated to reflect these changes.
```

### 4. Add a Comment to a Merge Request

#### General comment (not tied to specific code):

```bash
glab mr note create <MR_ID | branch> -m "Your comment text" [--unique] [--resolvable=false]
```

**Examples:**

```bash
# Add general comment to MR #42
glab mr note create 42 -m "This looks good to me, just one small suggestion."

# Add comment to current branch MR
glab mr note create -m "LGTM"

# Skip if already posted (prevent duplicates)
glab mr note create 42 -m "LGTM" --unique

# Create non-resolvable note (for CI/bot comments)
glab mr note create 42 -m "Build status: green" --resolvable=false
```

#### Inline comment (tied to specific code):

```bash
glab mr note create <MR_ID> -m "Your comment" --file "path/to/file" [--line <num> | --old-line <num>]
```

**Examples (new line):**

```bash
# Comment on new line 42 in auth.cpp
glab mr note create 42 -m "This variable name could be more descriptive" --file "back/auth.cpp" --line 42
```

**Examples (old/removed line):**

```bash
# Comment on removed line 15 in legacy.cpp
glab mr note create 42 -m "This deprecated function should be removed" --file "back/legacy.cpp" --old-line 15
```

**Examples (file-level comment):**

```bash
# General comment on entire file
glab mr note create 42 -m "Consider refactoring this file" --file "back/server.cpp"
```

**Examples (multiline range):**

```bash
# Comment on lines 10-15
glab mr note create 42 -m "Extract this block into helper function" --file "back/server.cpp" --line 10:15
```

### 5. Reply to Existing Discussion

```bash
glab mr note create <MR_ID> --reply <discussion_id> -m "Your reply"
```

**Examples:**

```bash
# Reply to discussion abc12345 (use first 8+ chars of discussion ID)
glab mr note create 42 --reply abc12345 -m "I agree with this suggestion"

# Get full discussion IDs
glab mr note list 42 -F json | jq -r '.[].id'
```

## Authentication

Ensure you are authenticated with GitLab before using `glab`:

```bash
# Check if already authenticated
glab auth status

# Login if needed
glab auth login
```

Never put tokens in repo files or command lines: rely on `glab auth login` or on environment variables already present in the session (e.g. a self-hosted `GITLAB_HOST`).

## Best Practices

1. **Always fetch latest changes** before reviewing:

   ```bash
   git fetch origin
   git checkout <target-branch>
   ```

2. **Check MR status** before providing feedback:

   ```bash
   glab mr view <MR_ID>
   ```

3. **Use inline comments** for code-specific feedback to improve clarity.

4. **Reference tool findings** (clang-tidy, eslint) in your feedback.

5. **Test locally** when possible to verify your suggestions.

## Additional Resources

- [glab official documentation](https://github.com/profclems/glab)
- [GitLab API documentation](https://docs.gitlab.com/ee/api/)
