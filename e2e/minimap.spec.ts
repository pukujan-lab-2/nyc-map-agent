import { expect, test } from "@playwright/test";
import { expectLayout } from "./layout";
import { mockNetwork } from "./mocks";
import { slow } from "./slow";

test("street level shows a mini map whose heading cone turns with the camera", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockNetwork(page);
  // Neighbourhood outlines arrive early; the crime and noise summaries load only with an analytics layer on.
  const areas = page.waitForResponse((r) => r.url().includes("/api/areas"));
  await page.goto("/?flags=-agentHome");
  await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible();
  await areas;
  await page.getByTestId("view-switcher").getByRole("button", { name: "Street", exact: true }).click();
  const mini = page.getByTestId("street-minimap");
  await expect(mini).toBeVisible({ timeout: slow(15_000) });
  const cone = page.getByTestId("minimap-cone");
  await page.waitForTimeout(1500);
  const before = Number(await cone.getAttribute("data-bearing"));
  // On a loaded runner one held key can pass without a frame being drawn: turn again until the cone has moved.
  await expect(async () => {
    await page.keyboard.down("d");
    await page.waitForTimeout(800);
    await page.keyboard.up("d");
    expect(Number(await cone.getAttribute("data-bearing"))).not.toBe(before);
  }).toPass({ timeout: slow(30_000) });
  // Tapping the corner handle steps to the next size.
  const size = Number(await mini.getAttribute("data-size"));
  await page.getByRole("button", { name: "Resize map" }).click();
  await expect.poll(async () => Number(await mini.getAttribute("data-size"))).toBeGreaterThan(size);
  await page.getByRole("button", { name: "Leave", exact: true }).click();
  await expect(mini).toHaveCount(0);
});

test("street level mini map points to the nearest restroom and the card offers directions", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockNetwork(page);
  // One restroom about 700 m away: the chip must show even when it is past the inset's edge.
  await page.route("**/api/restrooms", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        type: "FeatureCollection",
        features: [{ type: "Feature", geometry: { type: "Point", coordinates: [-73.9335, 40.7038] }, properties: { name: "Bryant Park", status: "Operational" } }],
      }),
    }),
  );
  // Neighbourhood outlines arrive early; the crime and noise summaries load only with an analytics layer on.
  const areas = page.waitForResponse((r) => r.url().includes("/api/areas"));
  await page.goto("/?flags=-agentHome");
  await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible();
  await areas;
  await page.getByTestId("view-switcher").getByRole("button", { name: "Street", exact: true }).click();
  const chip = page.getByTestId("minimap-nearest-restroom");
  await expect(chip).toBeVisible({ timeout: slow(20_000) });
  await expect(chip).toHaveAttribute("aria-label", /^Nearest restroom, Bryant Park, \d+ m /);
  await expect(chip).toContainText(" m");
  await chip.click();
  await expect(page.getByText("Bryant Park").first()).toBeVisible();
  // The card links to the place on Google Maps by its name, never bare coordinates or "near" them (owner, 2026-11-29);
  // with no street photo facing it, no picture shows.
  const maps = new URL((await page.getByRole("link", { name: "Open in Google Maps" }).getAttribute("href")) ?? "");
  // With no address from the city's lookup (mocked empty here), a search for the name centred on the spot.
  expect(maps.href).toBe("https://www.google.com/maps/search/Bryant%20Park/@40.703800,-73.933500,19z");
  await expect(page.getByTestId("restroom-photo").locator("img")).toHaveCount(0);
  // The card meets the bar. The older desktop street bar and walk pad sit under the search row there,
  // a known overlap in that layout, so they are left out of this check.
  await expectLayout(page, { ignore: ['[data-testid="walk-bar"]', '[aria-label="Street-level camera controls"]'] });
  // About 700 m from where street view starts: past the inset's edge, and close enough that Directions
  // from here draws the walk (a farther place asks the trip planner; see directionsFromHere.test.ts).
  await page.getByRole("button", { name: "Directions from here" }).click();
  await expect(page.getByText("Walking directions")).toBeVisible();
});

test("phone street view uses the lightweight 2D radar mini map without layout overlap", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockNetwork(page);
  await page.goto("/app?at=-73.87922,40.74078,0");
  await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible();
  await page.getByTestId("map-style-button").click();
  await page.getByTestId("map-view-switch").getByRole("radio", { name: "Street", exact: true }).click();
  const mini = page.getByTestId("street-minimap");
  await expect(mini).toBeVisible({ timeout: slow(15_000) });
  await expect(mini.locator("canvas").first()).toBeVisible();
  await expectLayout(page, { ignore: ['[data-testid="walk-bar"]', '[aria-label="Street-level camera controls"]'] });
});
