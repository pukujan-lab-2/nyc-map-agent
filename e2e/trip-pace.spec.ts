import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { mockNetwork } from "./mocks";
import { slow } from "./slow";

/**
 * Measures the trip preview at its default speed (owner, 2026-11-29: "simulation too fast"): how long the
 * whole preview plays, and how fast the ground slides across the screen under the camera on the ride.
 * Two trips: Elmhurst Hospital to Luna Park on the F (46 min on the train) and Union Sq to Grand Central
 * (13 min). It plays each trip end to end, so it runs only when asked:
 *
 *   TRIP_PACE=1 pnpm e2e trip-pace
 *
 * Speech is the silent stub from mockNetwork and Chromium runs muted.
 */
type FixtureTrip = { destination: { label: string }; legs: Array<{ kind: string }> };
const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8")) as FixtureTrip;
const trips = [
  { name: "Elmhurst to Coney Island", trip: load("agent-trip-elmhurst-coney") },
  { name: "Union Sq to Grand Central", trip: load("agent-trip") },
];
const stream = (events: unknown[]) => events.map((e) => JSON.stringify(e)).join("\n") + "\n";

type Sample = { t: number; lng: number; lat: number; zoom: number; bearing: number; step: string };

/** Record the camera every frame, with the step the preview is on. */
async function record(page: Page) {
  await page.evaluate(() => {
    type M = { getCenter: () => { lng: number; lat: number }; getZoom: () => number; getBearing: () => number };
    const w = window as unknown as { __map?: M; __samples: Sample[] };
    w.__samples = [];
    const tick = () => {
      const m = w.__map;
      const step = document.querySelector("[data-testid=trip-step]")?.textContent ?? "";
      if (m) { const c = m.getCenter(); w.__samples.push({ t: performance.now(), lng: c.lng, lat: c.lat, zoom: m.getZoom(), bearing: m.getBearing(), step }); }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/** Screen pixels the ground under the map's centre moved each second, frame to frame. */
function screenSpeeds(s: Sample[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1], b = s[i], dt = (b.t - a.t) / 1000;
    if (dt <= 0.004) continue;
    const k = Math.PI / 180;
    const m = Math.hypot((b.lng - a.lng) * k * Math.cos(((a.lat + b.lat) / 2) * k), (b.lat - a.lat) * k) * 6371000;
    const mpp = (40075016.686 * Math.cos(b.lat * k)) / (512 * 2 ** b.zoom);
    out.push(m / mpp / dt);
  }
  return out;
}
const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0; };

for (const { name, trip } of trips) {
  test(`${name}: preview time and the ride's camera speed at the default speed`, async ({ page }) => {
    test.skip(!process.env.TRIP_PACE, "measurement: run with TRIP_PACE=1");
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await mockNetwork(page);
    await page.route("**/api/agent", (r) => r.fulfill({ contentType: "application/x-ndjson", body: stream([
      { type: "command", command: { type: "showRoute", trip } }, { type: "command", command: { type: "openPanel", trip } },
      { type: "text", text: "Here is the trip." }, { type: "done" },
    ]) }));
    await page.goto("/");
    await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible({ timeout: slow(10_000) });
    await page.getByLabel("Ask the assistant").fill(`To ${trip.destination.label}`);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    const preview = page.getByRole("region", { name: "Trip preview" });
    await preview.getByRole("button", { name: "Preview", exact: true }).click();
    await expect(preview.getByLabel("Next step")).toBeVisible();
    // The step count sits with the details.
    await page.getByRole("button", { name: "Trip details", exact: true }).click();
    await expect(page.getByTestId("trip-step")).toBeVisible();
    await record(page);
    const t0 = await page.evaluate(() => performance.now());
    await expect(page.getByTestId("trip-arrived")).toBeVisible({ timeout: 280_000 });
    const t1 = await page.evaluate(() => performance.now());
    const samples = await page.evaluate(() => (window as unknown as { __samples: Sample[] }).__samples);
    const rideStep = String(trip.legs.findIndex((l) => l.kind === "ride") + 1);
    const ride = samples.filter((s) => s.step.trim().startsWith(`${rideStep} /`));
    const v = screenSpeeds(ride);
    const turn = ride.slice(1).map((b, i) => { const d = Math.abs(((b.bearing - ride[i].bearing + 540) % 360) - 180); return d / Math.max(0.004, (b.t - ride[i].t) / 1000); });
    const result = {
      trip: name, totalS: Math.round((t1 - t0) / 100) / 10, rideFrames: ride.length,
      rideScreenPxPerS: { median: Math.round(pct(v, 0.5)), p95: Math.round(pct(v, 0.95)), max: Math.round(pct(v, 1)) },
      rideTurnDegPerS: { p95: Math.round(pct(turn, 0.95)), max: Math.round(pct(turn, 1)) },
    };
    console.log(`TRIP_PACE ${JSON.stringify(result)}`);
    expect(ride.length).toBeGreaterThan(0);
  });
}

/** Metres between two map points. */
const metres = (a: [number, number], b: [number, number]) => Math.hypot((a[0] - b[0]) * 84_300, (a[1] - b[1]) * 111_320);

// Runs in CI: on the F from Queens, the camera rises over the line, tilted a little, and holds still while the train moves.
test("the ride's camera holds still over the line while the train moves", async ({ page }) => {
  test.slow();
  const { trip } = trips[0];
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await mockNetwork(page);
  await page.route("**/api/agent", (r) => r.fulfill({ contentType: "application/x-ndjson", body: stream([
    { type: "command", command: { type: "showRoute", trip } }, { type: "command", command: { type: "openPanel", trip } },
    { type: "text", text: "Here is the trip." }, { type: "done" },
  ]) }));
  await page.goto("/");
  await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible({ timeout: slow(10_000) });
  await page.getByLabel("Ask the assistant").fill(`To ${trip.destination.label}`);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const preview = page.getByRole("region", { name: "Trip preview" });
  await preview.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(preview.getByLabel("Next step")).toBeVisible();
  // 2×: the ride lasts about two minutes, plenty to watch one stretch of it.
  await preview.getByRole("button", { name: "2×", exact: true }).click();
  await page.getByRole("button", { name: "Trip details", exact: true }).click();
  // Step to the ride, however far the walk has played by now.
  const step = async () => Number((await page.getByTestId("trip-step").textContent())?.split("/")[0]);
  for (let i = 0; i < 6 && (await step()) !== 2; i++) await preview.getByLabel((await step()) < 2 ? "Next step" : "Previous step").click();
  await expect.poll(step).toBe(2);
  type M = { getCenter: () => { lng: number; lat: number }; getPitch: () => number; getZoom: () => number; getBearing: () => number };
  const cam = () => page.evaluate(() => { const m = (window as unknown as { __map: M }).__map; const c = m.getCenter(); return { at: [c.lng, c.lat] as [number, number], pitch: m.getPitch(), zoom: m.getZoom(), bearing: m.getBearing() }; });
  // Past the 1.5 s glide in, the view is up over the line: a little tilt, kilometres in view.
  await page.waitForTimeout(2500);
  const a = await cam();
  expect(a.pitch).toBeGreaterThan(30);
  expect(a.pitch).toBeLessThan(50);
  expect(a.zoom).toBeLessThan(15.6);
  await page.waitForTimeout(1500);
  const b = await cam();
  // Still: the train moves along the line, the camera does not.
  expect(metres(a.at, b.at)).toBeLessThan(5);
  expect(Math.abs(a.bearing - b.bearing)).toBeLessThan(0.5);
  expect(Math.abs(a.zoom - b.zoom)).toBeLessThan(0.01);
  // The stops on the screen are named on the map.
  const named = await page.evaluate(() => {
    const m = (window as unknown as { __map: { querySourceFeatures: (s: string) => Array<{ properties: { name?: string } }> } }).__map;
    return m.querySourceFeatures("agent-ride-stops").map((f) => f.properties.name);
  });
  expect(named).toContain("Roosevelt Island");
});
