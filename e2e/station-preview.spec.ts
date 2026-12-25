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
    await expect(page.getByTestId("station-schematic-sheet")).toBeVisible({ timeout: 15000 });
    await expect(page.getByPlaceholder("Ask anything…")).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole("button", { name: "Back to map" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Explore" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Step-free route" })).toBeVisible();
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
  await btn.click();
  await expect(page.getByTestId("schematic-banner")).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId("station-schematic-sheet")).toBeVisible({ timeout: 15000 });
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  await expectLayout(page);
  await page.getByRole("button", { name: "Back to map" }).click();
  await expect(page.getByTestId("schematic-banner")).toHaveCount(0);
});
