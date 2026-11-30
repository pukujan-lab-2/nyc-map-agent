import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import base from "../playwright.config";

/**
 * Pictures for a pull request (Pukujan/agent-stack-train#134): `scripts/ci/pr-visuals-capture.sh`
 * builds main into .e2e-build-base and this change into .e2e-build, and e2e/pr-screens.spec.ts
 * photographs the same screens on both, at phone size, into $PR_VISUALS_DIR.
 * Only that spec runs here; the full e2e suite stays in playwright.config.ts.
 */
const HEAD_PORT = 4319;
const BASE_PORT = 4320;
const ROOT = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig({
  ...base,
  testDir: ".",
  testMatch: "pr-screens.spec.ts",
  retries: 0,
  reporter: "list",
  use: { ...base.use, baseURL: `http://localhost:${HEAD_PORT}` },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `pnpm exec vite preview --outDir .e2e-build --port ${HEAD_PORT} --strictPort`,
      cwd: ROOT,
      port: HEAD_PORT,
      reuseExistingServer: !process.env.CI,
    },
    // main's build, when scripts/ci/pr-visuals-capture.sh managed to make one; otherwise only "after" pictures.
    ...(existsSync(`${ROOT}.e2e-build-base`)
      ? [{
          command: `pnpm exec vite preview --outDir .e2e-build-base --port ${BASE_PORT} --strictPort`,
          cwd: ROOT,
          port: BASE_PORT,
          reuseExistingServer: !process.env.CI,
        }]
      : []),
  ],
});
