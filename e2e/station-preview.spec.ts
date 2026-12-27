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
    await expect(page.getByLabel("Preview progress")).toBeVisible();
    await expect(page.getByTestId("schematic-rider-marker")).toBeVisible({ timeout: 15000 });
    await expectLayout(page);

    if (width < 640) {
      await expect(page.getByTestId("active-line-badge")).toBeVisible();
      const strip = page.getByTestId("depth-strip-toggle");
      await expect(strip).toBeVisible();
      const stripBox = await strip.boundingBox();
      expect(stripBox?.width ?? 999).toBeLessThanOrEqual(64);
      const riderPill = page.getByTestId("schematic-rider-marker").locator("[data-rider-pill]");
      const riderBox = await riderPill.boundingBox();
      if (stripBox && riderBox) {
        const intersects =
          stripBox.x < riderBox.x + riderBox.width &&
          stripBox.x + stripBox.width > riderBox.x &&
          stripBox.y < riderBox.y + riderBox.height &&
          stripBox.y + stripBox.height > riderBox.y;
        expect(intersects).toBe(false);
      }

      await strip.click();
      await expect(page.getByTestId("depth-strip-expanded")).toBeVisible();
      await expectLayout(page);
      await page.getByTestId("depth-strip-close").click();
      await expect(page.getByTestId("depth-strip-expanded")).toHaveCount(0);

      await page.getByTestId("sheet-grip").click();
      await expect(page.getByRole("button", { name: "Step-free route" })).toBeVisible();
      await expectLayout(page);
    } else {
      await expect(page.getByTestId("station-depth-stack")).toBeVisible();
      await expect(page.getByTestId("depth-strip-toggle")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Step-free route" })).toBeVisible();
    }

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
    if (width < 640) {
      await expect(page.getByTestId("active-stepfree-badge")).toBeVisible();
    }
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
    if (width < 640) {
      await page.getByTestId("sheet-grip").click();
    }
    await page.getByRole("button", { name: "R train" }).click();
    await expect(page.getByTestId("schematic-mta-notice")).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("schematic-platform-wait")).toBeVisible({ timeout: 15000 });
    await page.getByTestId("schematic-mta-notice").click();
    await expect(page.getByTestId("schematic-mta-notice-detail")).toBeVisible();
    await expectLayout(page);
    await page.getByRole("button", { name: "Close service notice" }).click();
    await expect(page.getByTestId("schematic-mta-notice-detail")).toHaveCount(0);
    if (width < 640) {
      // Collapse pull sheet from level 1 -> 2 -> 0 and check compact peek bar + slim strip together.
      await page.getByTestId("sheet-grip").click();
      await page.getByTestId("sheet-grip").click();
      await expect(page.getByTestId("station-schematic-sheet")).toHaveAttribute("data-level", "0");
      await expect(page.getByTestId("depth-strip-toggle")).toBeVisible();
      await expect(page.getByTestId("schematic-mta-notice")).toBeVisible();
      await expect(page.getByTestId("schematic-platform-wait")).toBeVisible();
    }
    await expectLayout(page);
  });
}

for (const { name, width, height } of [
  { name: "small phone", width: 320, height: 568 },
  { name: "tall phone", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 800 },
]) {
  test(`Multi-turn sidewalk approach stays on real streets before entering 3D station on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockNetwork(page);
    await page.route("**/route/v1/foot/**", (r) =>
      r.fulfill({
        json: {
          code: "Ok",
          routes: [
            {
              distance: 215,
              duration: 165,
              geometry: {
                type: "LineString",
                coordinates: [
                  [-73.9895, 40.7336],
                  [-73.9895, 40.7341],
                  [-73.9899, 40.7341],
                  [-73.9899, 40.7347],
                  [-73.9901, 40.7347],
                ],
              },
            },
          ],
        },
      }),
    );
    await page.goto("/station-map?station=union-sq&stepFree=1&near=-73.9895,40.7336");
    await expect(page.getByTestId("station-schematic-sheet")).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("schematic-rider-marker")).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole("heading", { name: /Walk from/i })).toBeVisible({ timeout: 15000 });
    if (width < 640) {
      await expect(page.getByTestId("active-line-badge")).toBeVisible();
      await expect(page.getByTestId("active-stepfree-badge")).toBeVisible();
    }
    await expectLayout(page);

    // Advance from the multi-corner street walk into the station entrance cutaway.
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(page.getByRole("heading", { name: /Walk from/i })).toHaveCount(0);
    await expectLayout(page);
  });
}

for (const { name, width, height } of [
  { name: "desktop", width: 1280, height: 800 },
  { name: "tall phone", width: 390, height: 844 },
]) {
  test(`Opening a 3D station walk from Street View closes Street View cleanly on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockNetwork(page);
    await page.goto("/?at=-73.91333,40.75631,1");
    await page.waitForFunction(() => Boolean((window as unknown as { __map?: unknown }).__map), null, { timeout: 15000 });
    await page.getByTestId("map-style-button").click();
    await page.getByTestId("map-view-switch").getByRole("radio", { name: "Street", exact: true }).click();
    await expect(page.getByTestId("street-minimap")).toBeVisible({ timeout: 15000 });

    type TestWindow = Window & {
      __openStation: (system: string, id: string, name: string) => void;
    };
    await page.waitForFunction(() => typeof (window as unknown as TestWindow).__openStation === "function");
    await page.evaluate(() => (window as unknown as TestWindow).__openStation("subway", "G18", "46 St"));
    await expect(page.getByTestId("schematic-inside")).toBeVisible({ timeout: 10000 });
    await page.getByTestId("schematic-inside").click();

    await expect(page.getByTestId("station-schematic-sheet")).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("schematic-banner")).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("street-minimap")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Leave", exact: true })).toHaveCount(0);
    await expectLayout(page);
  });
}

test("St George uses Staten Island Railway blue on collapsed phone badge", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockNetwork(page);
  await page.goto("/station-map?station=st-george");

  const badge = page.getByTestId("active-line-badge");
  await expect(badge).toBeVisible({ timeout: 15000 });
  await expect(badge).toHaveCSS("background-color", "rgb(0, 57, 166)");
  await expectLayout(page);
});

test("Deep shaft and multi-line transfer views pass layout checks on phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockNetwork(page);
  await page.goto("/station-map?station=34-st-hudson-yards");
  await expect(page.getByTestId("station-schematic-sheet")).toBeVisible({ timeout: 15000 });
  await expectLayout(page);

  await page.goto("/station-map?station=broadway-junction&mode=transfer&route=J");
  await expect(page.getByTestId("station-schematic-sheet")).toBeVisible({ timeout: 15000 });
  await expectLayout(page);
});

for (const { label, station, width, height } of [
  { label: "LaGuardia Terminal B desktop", station: "laguardia-terminal-b", width: 1280, height: 800 },
  { label: "LaGuardia Terminal B phone", station: "laguardia-terminal-b", width: 390, height: 844 },
  { label: "JFK Terminal 4 desktop", station: "jfk-terminal-4", width: 1280, height: 800 },
  { label: "JFK Terminal 4 phone", station: "jfk-terminal-4", width: 390, height: 844 },
]) {
  test(`Airport 3D cutaway renders cleanly for ${label}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockNetwork(page);
    await page.goto(`/station-map?station=${station}&stepFree=1`);

    await expect(page.getByTestId("station-schematic-sheet")).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("schematic-rider-marker")).toBeVisible({ timeout: 15000 });
    await expectLayout(page);
  });
}
