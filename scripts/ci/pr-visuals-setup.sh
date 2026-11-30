#!/usr/bin/env bash
# Installs what e2e/pr-screens.spec.ts needs on a GitHub-hosted runner: Node 22 or newer, the pnpm
# that package.json names, the app's packages and Playwright's Chromium.
# Used by .github/workflows/pr-visuals-capture.yml (the stack's setup_command, Pukujan/agent-stack-train#134).
set -euo pipefail

major=$(node -p 'process.versions.node.split(".")[0]' 2> /dev/null || echo 0)
if [ "$major" -lt 22 ]; then
  dir=${RUNNER_TEMP:-/tmp}/node22
  file=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | awk '/linux-x64\.tar\.xz$/ {print $2}')
  mkdir -p "$dir"
  curl -fsSL "https://nodejs.org/dist/latest-v22.x/$file" | tar -xJ -C "$dir" --strip-components=1
  export PATH="$dir/bin:$PATH"
  [ -n "${GITHUB_PATH:-}" ] && echo "$dir/bin" >> "$GITHUB_PATH"
fi
echo "node $(node -v)"

pnpm_version=$(node -p 'require("./package.json").packageManager.split("@")[1]')
npm install -g --silent "pnpm@$pnpm_version"
pnpm install --frozen-lockfile
pnpm exec playwright install --with-deps chromium
