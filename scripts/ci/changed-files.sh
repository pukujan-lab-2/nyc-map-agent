#!/usr/bin/env bash
# Reports whether a CI job needs to run or which files changed on a pull request.
# On push to main (or when git cannot compare with HEAD^1), safely falls back to
# running everything so main always gets the full check suite.
#
# Usage:
#   scripts/ci/changed-files.sh <mode>
# Modes:
#   deps        -> run=true|false (package.json, lockfile, workspace config)
#   api         -> run=true|false (server/**, api/**, openapi.json, packages)
#   migrations  -> run=true|false (db/**, migrations/**, supabase/**, *.sql)
#   size        -> run=true|false (src/**, vite/index/tailwind/size-limit, packages)
#   code        -> run=true|false (any non-docs/non-CI code change)
#   lint-files  -> "skip" | "all" | space-separated existing TS/JS files
#   test-files  -> "skip" | "all" | space-separated related source/test files
#   knip        -> run=true|false (deleted/added files, knip/package config, or push)
set -euo pipefail

mode="${1:-}"
if [ -z "$mode" ]; then
  echo "usage: $0 <deps|api|migrations|size|code|lint-files|test-files|knip>" >&2
  exit 2
fi

git_cmd() { command git -c safe.directory='*' "$@"; }

all_for_mode() {
  case "$mode" in
    lint-files|test-files) echo "all" ;;
    *) echo "true" ;;
  esac
  exit 0
}

# Full safety net on direct pushes / merges to main.
if [ "${GITHUB_EVENT_NAME:-}" = "push" ]; then
  all_for_mode
fi

# Compare against first parent (base branch on PR merge commits).
parent=$(git_cmd rev-parse -q --verify 'HEAD^1' 2>/dev/null) || all_for_mode
files=$(git_cmd diff --name-only "$parent" HEAD 2>/dev/null) || all_for_mode
[ -n "$files" ] || all_for_mode

match_any() {
  local pattern="$1"
  printf '%s\n' "$files" | grep -Eq "$pattern"
}

case "$mode" in
  deps)
    if match_any '^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc)$'; then echo "true"; else echo "false"; fi
    ;;
  api)
    if match_any '^(server/|api/|openapi\.json$|scripts/ci/api-breaking\.sh$|package\.json$|pnpm-lock\.yaml$)'; then echo "true"; else echo "false"; fi
    ;;
  migrations)
    if match_any '^(db/|migrations/|supabase/|scripts/ci/migration-roundtrip\.sh$)|\.sql$'; then echo "true"; else echo "false"; fi
    ;;
  size)
    if match_any '^(src/|index\.html$|vite\.config\.|\.size-limit\.json$|tailwind\.config\.|postcss\.config\.|package\.json$|pnpm-lock\.yaml$)'; then echo "true"; else echo "false"; fi
    ;;
  code)
    if printf '%s\n' "$files" | grep -Eqv '^(\.github/|scripts/ci/|docs/|checkpoints/|tasks/|.*\.md$)'; then echo "true"; else echo "false"; fi
    ;;
  knip)
    if match_any '^(package\.json$|pnpm-lock\.yaml$|knip\.|tsconfig)'; then
      echo "true"
      exit 0
    fi
    # Check if any file was added or deleted.
    if git_cmd diff --name-status "$parent" HEAD 2>/dev/null | grep -Eq '^[AD]\s'; then
      echo "true"
    else
      echo "false"
    fi
    ;;
  lint-files)
    if match_any '^(eslint|tsconfig|package\.json$|pnpm-lock\.yaml$)'; then
      echo "all"
      exit 0
    fi
    out=""
    while IFS= read -r f; do
      case "$f" in
        *.ts|*.tsx|*.js|*.jsx|*.mjs|*.cjs)
          [ -f "$f" ] && out+="$f "
          ;;
      esac
    done <<< "$files"
    out="${out% }"
    if [ -z "$out" ]; then echo "skip"; else echo "$out"; fi
    ;;
  test-files)
    if match_any '^(vitest\.config\.|tsconfig|package\.json$|pnpm-lock\.yaml$)'; then
      echo "all"
      exit 0
    fi
    if ! printf '%s\n' "$files" | grep -Eqv '^(\.github/|scripts/ci/|docs/|checkpoints/|tasks/|.*\.md$)'; then
      echo "skip"
      exit 0
    fi
    count=0
    out=""
    while IFS= read -r f; do
      case "$f" in
        e2e/*) ;;
        *.ts|*.tsx|*.js|*.jsx|*.mjs|*.cjs)
          if [ -f "$f" ]; then
            out+="$f "
            count=$((count + 1))
          fi
          ;;
      esac
    done <<< "$files"
    out="${out% }"
    if [ "$count" -gt 40 ]; then
      echo "all"
    elif [ -z "$out" ]; then
      echo "skip"
    else
      echo "$out"
    fi
    ;;
  *)
    echo "unknown mode: $mode" >&2
    exit 2
    ;;
esac
