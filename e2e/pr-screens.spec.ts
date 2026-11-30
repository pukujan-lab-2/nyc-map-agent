import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { TALL_PHONE } from "./layout";
import { mockNetwork } from "./mocks";

/**
 * Before-and-after pictures for a pull request's description (Pukujan/agent-stack-train#134).
 * Run by e2e/pr-visuals.config.ts, which serves main's build ("before") and this change's build
 * ("after"). Each screen is saved as before-<screen>.png and after-<screen>.png in $PR_VISUALS_DIR,
 * which the stack's publish workflow shows side by side on the pull request. A screen that returns
 * an element also gets a close-up of it (<screen>-closeup), for changes too small to see whole.
 * Outside that run (no $PR_VISUALS_DIR) every case is skipped, so the normal e2e suite ignores it.
 * A screen a change touches gets a case here.
 */
const OUT = process.env.PR_VISUALS_DIR;
const SIDES = [
  { name: "before", url: "http://localhost:4320", build: ".e2e-build-base" },
  { name: "after", url: "http://localhost:4319", build: ".e2e-build" },
] as const;

async function home(page: Page, url: string) {
  await mockNetwork(page);
  await page.goto(`${url}/`);
  await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible();
  await expect(page.getByTestId("agent-bar")).toBeVisible();
}

/** The map stops moving, so both sides are photographed at rest. */
async function settled(page: Page) {
  await page.waitForTimeout(500);
  await page.waitForFunction(() => !(window as unknown as { __map?: { isMoving(): boolean } }).__map?.isMoving(), null, { timeout: 15_000 });
  await page.waitForTimeout(1_500);
}

const SCREENS: Record<string, (page: Page, url: string) => Promise<Locator | void>> = {
  // The map's credits, opened from the "i" (#247).
  "map-credits": async (page, url) => {
    await home(page, url);
    await page.locator(".maplibregl-ctrl-attrib-button").click();
    const credits = page.locator(".maplibregl-ctrl-attrib.maplibregl-compact-show");
    await expect(credits).toBeVisible();
    return credits;
  },
};

/** The element and 24 px around it, kept inside the screen. */
async function around(page: Page, el: Locator) {
  const box = (await el.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  const x = Math.max(0, box.x - 24), y = Math.max(0, box.y - 24);
  return { x, y, width: Math.min(width, box.x + box.width + 24) - x, height: Math.min(height, box.y + box.height + 24) - y };
}

test.describe("pull-request pictures", () => {
  test.skip(!OUT, "only runs with PR_VISUALS_DIR set (scripts/ci/pr-visuals-capture.sh)");
  // Twice the pixels, so small text stays readable in the pull request.
  test.use({ deviceScaleFactor: 2 });

  for (const [screen, show] of Object.entries(SCREENS)) {
    for (const side of SIDES) {
      test(`${side.name}-${screen}`, async ({ page }) => {
        test.skip(!existsSync(side.build), `${side.build} was not built`);
        mkdirSync(OUT!, { recursive: true });
        await page.setViewportSize({ width: TALL_PHONE.width, height: TALL_PHONE.height });
        const focus = await show(page, side.url);
        await settled(page);
        await page.screenshot({ path: path.join(OUT!, `${side.name}-${screen}.png`) });
        if (focus) await page.screenshot({ path: path.join(OUT!, `${side.name}-${screen}-closeup.png`), clip: await around(page, focus) });
      });
    }
  }
});
