import { expect, test, type Page } from "@playwright/test";
import { mockNetwork } from "./mocks";

/**
 * A home task tapped before its feature's lazy code has loaded still does its job
 * (#249). On CI's two pinned CPUs My train was tapped before the transit layer had
 * registered the lines list, and the tap asked the agent instead; the notice-walk
 * layout test then waited for a line that never came. Each case holds a chunk back.
 */
test.use({ viewport: { width: 320, height: 568 } });

async function holdBack(page: Page, chunk: RegExp, ms = 6000) {
  await page.route(chunk, async (r) => {
    await new Promise((ok) => setTimeout(ok, ms));
    await r.fallback();
  });
}

test("My train before the transit layer has loaded still opens the lines", async ({ page }) => {
  await mockNetwork(page);
  await holdBack(page, /\/assets\/layers-[^/]*\.js$/);
  await page.goto("/");
  await page.getByRole("button", { name: "My train" }).click({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: /^7 Avenue Express/ }).first()).toBeVisible({ timeout: 30_000 });
});

test("Restroom before the restroom pick has loaded still opens the pick", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 40.7105, longitude: -74.009, accuracy: 8 });
  await mockNetwork(page);
  await page.route("**/api/restrooms", (r) => r.fulfill({ json: { type: "FeatureCollection", sources: [], features: [] } }));
  await page.route("**/api/v1/place-toilets", (r) => r.fulfill({ json: { type: "FeatureCollection", features: [] } }));
  await holdBack(page, /\/assets\/RestroomOverlay-[^/]*\.js$/);
  await page.goto("/");
  await page.getByRole("button", { name: "Restroom", exact: true }).click({ timeout: 30_000 });
  await expect(page.getByText("Open now, nearest first")).toBeVisible({ timeout: 30_000 });
});
