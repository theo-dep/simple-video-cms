# Shared helpers for fetch-test-fixtures.sh / make-test-fixtures.sh. Sourced, not executed.

# load_env_file <file>: export KEY=VALUE lines (# comments); the real environment always wins.
load_env_file() {
  if [ ! -f "$1" ]; then return 0; fi
  while IFS= read -r line; do
    line="${line%$'\r'}"
    case "$line" in '' | \#*) continue ;; esac
    key="${line%%=*}"
    value="${line#*=}"
    if [ -n "${!key:-}" ]; then continue; fi
    export "$key=$value"
  done < "$1"
}

# registry_coordinates [require_token]: set api_v4, project, auth_header.
# CI: JOB-TOKEN with the native CI variables. Local: host + project path derived from the
# `origin` git remote, overridable via TEST_FIXTURES_API_V4_URL / TEST_FIXTURES_PROJECT.
# The package is public, so downloads are anonymous: GITLAB_TOKEN from .env (gitignored) is
# only sent when present, and only REQUIRED for uploads (call with `require_token`).
registry_coordinates() {
  if [ -n "${CI_JOB_TOKEN:-}" ]; then
    api_v4="${CI_API_V4_URL:?CI_API_V4_URL is not set}"
    project="${CI_PROJECT_ID:?CI_PROJECT_ID is not set}"
    auth_header="JOB-TOKEN: $CI_JOB_TOKEN"
  else
    load_env_file .env
    local token="${GITLAB_TOKEN:-}"
    if [ -z "$token" ] && [ "${1:-}" = "require_token" ]; then
      echo "error: GITLAB_TOKEN is not set — put your GitLab PAT (write_package_registry) in the root .env (see .env.example), never commit it. Uploads only: downloads are anonymous, tests do not need it" >&2
      exit 1
    fi
    local remote host path
    remote="$(git remote get-url origin)"
    remote="${remote%.git}" # strip a trailing .git before extracting the project path
    host="$(printf '%s' "$remote" | sed -E 's#^[^@]+@([^:/]+).*#\1#; s#^https?://([^/]+).*#\1#')"
    path="$(printf '%s' "$remote" | sed -E 's#^.*[:/]([^/]+/[^/]+)$#\1#')"
    api_v4="${TEST_FIXTURES_API_V4_URL:-https://$host/api/v4}"
    project="${TEST_FIXTURES_PROJECT:-$path}"
    project="${project//\//%2F}"
    if [ -n "$token" ]; then auth_header="PRIVATE-TOKEN: $token"; else auth_header=""; fi
  fi
}
