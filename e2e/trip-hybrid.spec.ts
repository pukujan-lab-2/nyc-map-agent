import { expect, test, type Page } from "@playwright/test";
import { expectLayout, SIZES } from "./layout";
import { mockNetwork } from "./mocks";
import { slow } from "./slow";

/**
 * A trip in the Auto view (owner, 2026-11-28, docs/design/hybrid-walk-preview.html): uptown 4 trains end at
 * Bedford Park Blvd, the Bx95 shuttle goes on up Jerome Av. The ride and the way out are 3D, the walk to the
 * stop is Street, the bus is 3D behind it, and the end zooms out to the whole trip. Map keeps one flat view.
 * It plays from the Preview button; the arrows step it, and at 2× each step lasts long enough to look at. Speech is the
 * silent stub from mockNetwork and Chromium runs muted.
 */
const station = { id: "405", name: "Bedford Park Blvd-Lehman College", lon: -73.8901, lat: 40.8734 };
const stair: [number, number] = [-73.8903, 40.8735];
const stop: [number, number] = [-73.89, 40.8737];
const woodlawn: [number, number] = [-73.8785, 40.8866];
const trip = {
  id: "hybrid-e2e", mode: "transit", origin: { label: "Burnside Av", at: [-73.9076, 40.8534] }, destination: { label: "Woodlawn", at: [-73.879, 40.887] },
  departIso: "2026-11-28T10:00", arriveIso: "2026-11-28T10:40", routes: ["4", "Bx95"], alerts: [], elevators: [], hazards: [], context: [], stubbed: [],
  legs: [
    { kind: "ride", mode: "subway", route: "4", label: "4 train Burnside Av → Bedford Park Blvd-Lehman College", fromStop: "Burnside Av", toStop: "Bedford Park Blvd-Lehman College",
      coords: [[-73.9076, 40.8534], [-73.9008, 40.8622], [station.lon, station.lat]], durationS: 420, stops: [{ at: [-73.9008, 40.8622], text: "Kingsbridge Rd" }], underground: false, geometrySource: "gtfs-shape" },
    { kind: "exit", station, portal: { lon: stair[0], lat: stair[1], label: "SW exit on Jerome Av", type: "Stair", elevatorOnly: false, outage: null, note: null }, label: "Use the SW exit on Jerome Av at Bedford Park Blvd-Lehman College" },
    { kind: "walk", label: "Walk to the Bx95 stop at Jerome Av/Bedford Park Blvd. Cross Jerome Av at Bedford Park Blvd. The Bx95 stop is on the east side.",
      coords: [stair, [-73.89015, 40.87365], stop], durationS: 90, distanceM: 40, turns: [] },
    { kind: "ride", mode: "bus", route: "Bx95", label: "Bx95 bus Jerome Av/Bedford Park Blvd → Jerome Av/Bainbridge Av (toward Woodlawn)", fromStop: "Jerome Av/Bedford Park Blvd", toStop: "Jerome Av/Bainbridge Av",
      coords: [stop, [-73.8862, 40.8801], woodlawn], durationS: 600, stops: [{ at: [-73.8862, 40.8801], text: "Mosholu Pkwy" }], underground: false, geometrySource: "gtfs-shape" },
    { kind: "walk", label: "Walk from Jerome Av/Bainbridge Av to Woodlawn", coords: [woodlawn, [-73.879, 40.887]], durationS: 60, distanceM: 60, turns: [] },
  ],
};
const stream = (events: unknown[]) => events.map((e) => JSON.stringify(e)).join("\n") + "\n";
type TestMap = { getPitch: () => number; getBounds: () => { contains: (p: [number, number]) => boolean } };
const pitch = (page: Page) => page.evaluate(() => (window as unknown as { __map?: TestMap }).__map?.getPitch() ?? -1);
/** Every point of the trip on screen. */
const allInView = (page: Page) => page.evaluate((pts) => pts.every((p) => (window as unknown as { __map?: TestMap }).__map?.getBounds().contains(p)), trip.legs.flatMap((l) => ("coords" in l ? l.coords : [])) as Array<[number, number]>);
/** The 3D view rides behind and above (Chase); Street is the rider's eyes, nearly level; Map is flat. */
const THREE_D = [25, 74] as const;
const STREET = 75;

for (const size of SIZES) {
  test(`a train, walk, bus trip plays in 3D, then Street, then 3D, and ends on the whole trip at ${size.name} ${size.width}×${size.height}`, async ({ page }) => {
    // Five steps, each looked at in turn: longer than one default test timeout on a busy machine.
    test.slow();
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await mockNetwork(page);
    await page.route("**/api/agent", (r) => r.fulfill({ contentType: "application/x-ndjson", body: stream([
      { type: "command", command: { type: "showRoute", trip } }, { type: "command", command: { type: "openPanel", trip } },
      { type: "text", text: "Take the 4, then the Bx95 shuttle." }, { type: "done" },
    ]) }));
    await page.goto("/");
    await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible();
    await page.getByLabel("Ask the assistant").fill("To Woodlawn");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    const preview = page.getByRole("region", { name: "Trip preview" });
    // Preview starts it; then back and next arrows, no Play, Pause or voice button.
    await preview.getByRole("button", { name: "Preview", exact: true }).click();
    await expect(preview.getByLabel("Next step")).toBeVisible();
    await expect(preview.getByLabel("Play preview", { exact: true })).toHaveCount(0);
    const details = page.getByRole("button", { name: "Trip details", exact: true });
    await details.click();
    await preview.getByRole("button", { name: "2×", exact: true }).click();
    const step = async () => Number((await page.getByTestId("trip-step").textContent())?.split("/")[0]);
    await details.click();
    const back = preview.getByLabel("Previous step"), next = preview.getByLabel("Next step");
    const goTo = async (n: number) => {
      await details.click();
      for (let i = 0; i < 8 && (await step()) !== n; i++) await ((await step()) < n ? next : back).click();
      await expect.poll(step).toBe(n);
      await details.click();
    };

    // 1. The train: 3D, riding behind it.
    await goTo(1);
    await expect.poll(() => pitch(page), { timeout: slow(10_000) }).toBeGreaterThan(THREE_D[0]);
    expect(await pitch(page)).toBeLessThan(THREE_D[1]);
    await expectLayout(page);

    // 2. Off the train and up the stairs: still 3D, since this station's inside is not drawn.
    await goTo(2);
    await page.waitForTimeout(1200);
    expect(await pitch(page)).toBeGreaterThan(THREE_D[0]);
    expect(await pitch(page)).toBeLessThan(THREE_D[1]);

    // 3. The walk to the stop: Street, through the rider's eyes, told where to cross.
    await goTo(3);
    await expect.poll(() => pitch(page), { timeout: slow(10_000) }).toBeGreaterThan(STREET);
    await details.click();
    await expect(preview).toContainText("Cross Jerome Av at Bedford Park Blvd");
    // On a phone the pulled-up sheet covers the corner the mini map shares with the map buttons, so it steps aside.
    if (size.width < 640) { await expect(page.getByTestId("follow-minimap")).toBeHidden(); await expectLayout(page); }
    await details.click();
    await expect(page.getByTestId("follow-minimap")).toBeVisible();
    await expectLayout(page);

    // 4. The bus, once the rider is on: 3D again, following it up Jerome Av.
    await goTo(4);
    const seek = preview.getByLabel("Preview progress");
    const from = Number(await seek.inputValue());
    await goTo(5);
    const to = Number(await seek.inputValue());
    await back.click();
    await seek.fill(String(Math.round(from + (to - from) * 0.85)));
    await expect.poll(() => pitch(page), { timeout: slow(10_000) }).toBeLessThan(THREE_D[1]);
    await expect.poll(() => pitch(page), { timeout: slow(10_000) }).toBeGreaterThan(THREE_D[0]);
    await expectLayout(page);

    // Map keeps one flat view the whole way, the walk included.
    await page.getByTestId("map-style-button").click();
    await expect(page.getByRole("radio", { name: "Auto", exact: true })).toHaveAttribute("aria-checked", "true");
    await page.getByRole("radio", { name: "Map", exact: true }).click();
    await expect.poll(() => pitch(page), { timeout: slow(10_000) }).toBeLessThan(5);
    await goTo(5);
    await page.waitForTimeout(1200);
    expect(await pitch(page)).toBeLessThan(5);
    await expectLayout(page);

    // Back to Auto, and at the end the camera zooms out to the whole trip, flat.
    await page.getByTestId("map-style-button").click();
    await page.getByRole("radio", { name: "Auto", exact: true }).click();
    // The last walk may have ended, in Map, while the menu was open. Step back to the bus and tap through to the end,
    // so the trip ends in Auto however long the menu took.
    await goTo(4);
    await goTo(5);
    await next.click();
    await expect(page.getByTestId("trip-arrived")).toBeVisible({ timeout: slow(10_000) });
    await expect.poll(() => pitch(page), { timeout: slow(10_000) }).toBeLessThan(5);
    await expect.poll(() => allInView(page), { timeout: slow(10_000) }).toBe(true);
    await expectLayout(page);
  });
}

/**
 * A notice's alternative that leaves the station plays the same way (owner, 2026-11-28): the 161 St elevator outage,
 * step-free to the B or D. The notice sheet hands its steps to the trip player (src/features/transit/noticeTrip.ts);
 * the test hands over the same steps the outage walk gives that journey.
 */
const NOTICE_STEPS = [
  { text: "Step-free from the street to the B or D: the street elevator is out, so you can't get down to the trains here. Walk east along 161 St to Grand Concourse.", map: { stations: ["D11"], lines: [] } },
  { text: "Take a Riverdale-bound Bx1 or a Kingsbridge Heights-bound Bx2 to Tremont Av, where the B and D stop. There, use the elevator at East Tremont Av and Grand Concourse.",
    map: { stations: ["D11", "D07"], lines: [], entrances: [{ station: "D07", id: "864", at: [-73.90547, 40.84974], state: "use" }],
      bus: [{ route: "Bx1", shuttle: false, stops: [{ station: "D11", corner: null }, { station: "D07", corner: null }] }] } },
];

for (const size of SIZES) {
  test(`a notice's detour by bus plays as a trip: Street to the stop, 3D on the bus, Street to the elevator at ${size.name} ${size.width}×${size.height}`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await mockNetwork(page);
    await page.goto("/");
    await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible();
    // The subway's stations load with the map; then the notice sheet's hand-off is ready.
    await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __playNoticeTrip?: unknown }).__playNoticeTrip), { timeout: slow(20_000) }).toBe("function");
    const played = await page.evaluate((steps) => (window as unknown as { __playNoticeTrip: (s: unknown, o: unknown) => Promise<boolean> }).__playNoticeTrip(steps, { start: { at: [-73.9254, 40.8282], label: "161 St and River Av" } }), NOTICE_STEPS);
    expect(played).toBe(true);
    const preview = page.getByRole("region", { name: "Trip preview" });
    await expect(preview.getByLabel("Next step")).toBeVisible({ timeout: slow(10_000) });
    await expect(preview).toContainText("To Tremont Av");
    const details = page.getByRole("button", { name: "Trip details", exact: true });
    await details.click();
    await preview.getByRole("button", { name: "2×", exact: true }).click();
    await expect(page.getByTestId("trip-step")).toHaveText(/ \/ 4$/);
    const step = async () => Number((await page.getByTestId("trip-step").textContent())?.split("/")[0]);
    for (let i = 0; i < 4 && (await step()) > 1; i++) await preview.getByLabel("Previous step").click();
    await expect.poll(step).toBe(1);
    await details.click();

    // The walk east to Grand Concourse: Street.
    await expect.poll(() => pitch(page), { timeout: slow(10_000) }).toBeGreaterThan(STREET);
    await expectLayout(page);
    // The Bx1: 3D behind the bus, once it has left the stop.
    // The bus leg's start and end on the progress bar, read once the step counter says the step has
    // changed (the bar itself keeps moving while the preview plays).
    const seek = preview.getByLabel("Preview progress");
    await details.click();
    const stepTo = async (label: "Next step" | "Previous step", n: number) => {
      await preview.getByLabel(label).click();
      await expect(page.getByTestId("trip-step")).toHaveText(new RegExp(`^${n} / 4$`));
      return Number(await seek.inputValue());
    };
    const from = await stepTo("Next step", 2);
    const to = await stepTo("Next step", 3);
    await stepTo("Previous step", 2);
    await details.click();
    // A short bus ride lasts a few seconds at 2×, so a slow poll can land on the walk after it. Watch every
    // frame from the seek on, and look for the 3D view while the bus runs.
    const seen = page.evaluate(() => new Promise<number[]>((done) => {
      const map = (window as unknown as { __map?: TestMap }).__map;
      const out: number[] = [];
      const t0 = performance.now();
      const tick = () => { out.push(map?.getPitch() ?? -1); if (performance.now() - t0 < 4000) requestAnimationFrame(tick); else done(out); };
      requestAnimationFrame(tick);
    }));
    await seek.fill(String(Math.round(from + (to - from) * 0.6)));
    const got = await seen;
    expect(got.some((p) => p > THREE_D[0] && p < THREE_D[1])).toBe(true);
    await expectLayout(page);
    // The walk to the elevator at Tremont Av: Street again.
    await preview.getByLabel("Next step").click();
    await expect.poll(() => pitch(page), { timeout: slow(10_000) }).toBeGreaterThan(STREET);
  });
}
