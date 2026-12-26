import { expect, test } from "@playwright/test";
import { SIZES, expectLayout } from "./layout";
import { mockNetwork } from "./mocks";

for (const { name, width, height } of SIZES) {
  test(`Shared 3D station simulator fits cleanly inside live map on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockNetwork(page);
    await page.goto("/station-map?station=union-sq");

    const mapCanvas = page.locator(".maplibregl-canvas");
    await expect(mapCanvas).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("map-chrome")).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("schematic-banner")).toBeVisible({ timeout: 15000 });
    if (width < 640) {
      const box = await page.getByTestId("schematic-banner").boundingBox();
      expect(box?.y ?? 999).toBeLessThan(36);
    }
    await expect(page.getByTestId("station-schematic-sheet")).toBeVisible({ timeout: 15000 });
    await expect(page.getByPlaceholder("Ask anything…")).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole("button", { name: "Back to map" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Explore" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Step-free route" })).toBeVisible();
    await expect(page.getByTestId("schematic-rider-marker")).toBeVisible({ timeout: 15000 });
    await expectLayout(page);

    const nextStep = page.getByRole("button", { name: "Next step" });
    if (await nextStep.isEnabled().catch(() => false)) {
      await nextStep.click();
      await expectLayout(page);
    }

    const follow = page.getByTestId("follow-cam-toggle");
    await follow.click();
    await expect(follow).toHaveAttribute("aria-pressed", "true");
    await expectLayout(page);

    await page.getByRole("button", { name: "Step-free route" }).click();
    await expect(page.getByRole("button", { name: "Step-free route" })).toHaveAttribute("aria-pressed", "true");
    await expectLayout(page);

    await page.getByRole("button", { name: "Explore" }).click();
    await expect(mapCanvas).toHaveAttribute("data-schematic-view", "overview", { timeout: 15000 });
    await expectLayout(page);

    await page.getByRole("button", { name: "Back to route" }).click();
    await expectLayout(page);
  });
}

test("Station card opens 3D inside layer on the live map for indexed hub", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockNetwork(page);
  await page.goto("/?at=-73.99057,40.73574,0");
  type TestWindow = Window & {
    __openStation: (system: string, id: string, name: string) => void;
  };
  await page.waitForFunction(() => typeof (window as unknown as TestWindow).__openStation === "function");
  await page.evaluate(() => (window as unknown as TestWindow).__openStation("subway", "R20", "14 St-Union Sq"));
  const btn = page.getByTestId("schematic-inside");
  await expect(btn).toBeVisible({ timeout: 10000 });
  await expectLayout(page);
  await page.getByTestId("station-access-btn").click();
  await expect(page.getByTestId("station-access-panel")).toBeVisible();
  await expectLayout(page);
  await btn.click();
  await expect(page.getByTestId("schematic-banner")).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId("station-schematic-sheet")).toBeVisible({ timeout: 15000 });
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  await expectLayout(page);
  await page.getByRole("button", { name: "Back to map" }).click();
  await expect(page.getByTestId("schematic-banner")).toHaveCount(0);
});

test("Stairs-only station shows no-elevator badge without confusing entrance switcher controls", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockNetwork(page);
  await page.goto("/station-map?station=elmhurst-av");

  await expect(page.getByTestId("station-schematic-sheet")).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId("no-elevator-badge")).toHaveText("No elevator");
  await expect(page.getByRole("button", { name: "Step-free route" })).toHaveCount(0);
  await expect(page.getByTestId("active-entrance")).toBeVisible();
  await expect(page.getByRole("button", { name: "Use my location" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Switch entrance" })).toHaveCount(0);
  await expectLayout(page);
});

for (const { name, width, height } of [
  { name: "tall phone", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 800 },
]) {
  test(`Live platform wait and MTA platform-change notice fit cleanly on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockNetwork(page);
    const nowSec = Math.floor(Date.now() / 1000);
    await page.route("**/api/transit-live**", (r) =>
      r.fulfill({
        json: {
          at: nowSec,
          systems: {
            subway: {
              at: nowSec,
              trips: [
                { id: "r-up-1", route: "R", dir: 0, vt: nowSec, st: 2, at: "G13N", stops: [["G13N", nowSec + 120, nowSec + 135]] },
                { id: "r-up-2", route: "R", dir: 0, vt: nowSec, st: 2, at: "G14N", stops: [["G13N", nowSec + 420, nowSec + 435]] },
                { id: "r-dn-1", route: "R", dir: 1, vt: nowSec, st: 2, at: "G13S", stops: [["G13S", nowSec + 300, nowSec + 315]] },
              ],
            },
          },
          alerts: {
            at: nowSec,
            alerts: [
              {
                id: "plat-notice-1",
                kind: "planned",
                routes: ["R"],
                stops: ["G13", "G13N", "G13S"],
                text: "All downtown [R] trains at Elmhurst Av board from the uptown platform.",
                changes: [
                  {
                    alertId: "plat-notice-1",
                    route: "R",
                    kind: "platform",
                    names: ["Elmhurst Av"],
                    toward: "Downtown",
                    platform: "Uptown",
                    notice: "Downtown trains board from the Uptown-bound platform",
                  },
                ],
              },
            ],
            outages: [],
          },
        },
      }),
    );
    await page.goto("/station-map?station=elmhurst-av");
    await expect(page.getByTestId("station-schematic-sheet")).toBeVisible({ timeout: 15000 });
    await page.getByRole("button", { name: "R train" }).click();
    await expect(page.getByTestId("schematic-mta-notice")).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("schematic-platform-wait")).toBeVisible({ timeout: 15000 });
    await expectLayout(page);
  });
}
