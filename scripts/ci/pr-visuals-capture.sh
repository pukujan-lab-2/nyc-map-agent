#!/usr/bin/env bash
# Before-and-after pictures for a pull request (Pukujan/agent-stack-train#134). Builds this change
# into .e2e-build and the base branch into .e2e-build-base, then runs e2e/pr-screens.spec.ts, which
# saves before-<screen>.png and after-<screen>.png into $PR_VISUALS_DIR at phone size.
# If the base branch does not build, only the "after" pictures are taken.
# Used by .github/workflows/pr-visuals-capture.yml (the stack's capture_command).
set -uo pipefail
: "${PR_VISUALS_DIR:?set by the capture workflow}"
mkdir -p "$PR_VISUALS_DIR"

pnpm build:e2e || exit 1

# The base branch's files (no history needed), built with its own lockfile.
base_ref=${GITHUB_BASE_REF:-main}
base=${RUNNER_TEMP:-/tmp}/pr-visuals-base
rm -rf "$base" .e2e-build-base
mkdir -p "$base"
if git fetch --no-tags --depth=1 origin "$base_ref" \
  && git archive FETCH_HEAD | tar -x -C "$base" \
  && (cd "$base" && pnpm install --frozen-lockfile --prefer-offline && pnpm build:e2e); then
  mv "$base/.e2e-build" .e2e-build-base
else
  echo "::warning::$base_ref did not build; only the after pictures are taken."
fi
rm -rf "$base"

pnpm exec playwright test -c e2e/pr-visuals.config.ts
