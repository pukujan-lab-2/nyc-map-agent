import { expect, test } from "@playwright/test";
import { mockNetwork } from "./mocks";
import { slow } from "./slow";

/**
 * Opening Street view somewhere new, the cartoon city switched today's buildings and ground off at once,
 * before its own plan had drawn anything there: an empty grey street for as long as the plan took
 * (#341, Broadway & Elmhurst Av, a minute on a busy machine). Today's look must stay until cartoon
 * content is drawn at that spot. The e2e network serves no map tiles, so no plan ever arrives here:
 * the old look has to stay on the whole time.
 */
type CelStats = { active: boolean; at?: unknown; oldHidden: boolean };

test("Street view keeps today's buildings until the cartoon city has drawn there", async ({ page }) => {
  await mockNetwork(page);
  await page.goto("/?flags=-agentHome");
  await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible();
  await page.waitForFunction(() => typeof (window as unknown as { __showView?: unknown }).__showView === "function");
  await page.evaluate(() => (window as unknown as { __showView(v: string, at: object, h: number, o: object): void }).__showView("street", { lon: -73.88125, lat: 40.741906 }, 135, { exact: true }));
  await expect(page.getByTestId("walk-bar")).toBeVisible({ timeout: slow(15_000) });
  // The cartoon city has taken over the spot (it would draw here) ...
  await expect.poll(() => page.evaluate(() => (window as unknown as { __celCity?: { stats: CelStats } }).__celCity?.stats.active ?? false), { timeout: slow(20_000) }).toBe(true);
  // ... and for a good while after, with nothing drawn, today's look stays on.
  for (let i = 0; i < 6; i++) {
    const s = await page.evaluate(() => (window as unknown as { __celCity: { stats: CelStats } }).__celCity.stats);
    expect(s.at ?? null).toBeNull();
    expect(s.oldHidden).toBe(false);
    await page.waitForTimeout(1_000);
  }
});
