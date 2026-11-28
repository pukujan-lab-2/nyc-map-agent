import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { expectLayout, SIZES } from "./layout";
import { mockNetwork } from "./mocks";
import { slow } from "./slow";
import { PERIODS, occurrence, periodAt } from "../src/lib/transit/periods";
import { slimOutages } from "../server/features/transit/outages";

// The 2 line with one elevator outage at Times Sq-42 St (captured from /api/transit-live, trimmed).
const FIXTURE = JSON.parse(readFileSync(new URL("./fixtures/transit-live-2-line.json", import.meta.url), "utf8")) as {
  at: number; systems: { subway: { at: number; trips: Array<{ stops: Array<[string, number]>; vt: number }> } }; alerts: { at: number };
};

/** The fixture's times moved to now, so the trains are live and the feed is fresh. */
function liveNow(): string {
  const now = Math.floor(Date.now() / 1000);
  const shift = now - Math.min(...FIXTURE.systems.subway.trips.map((t) => t.vt));
  const d = structuredClone(FIXTURE);
  d.at = d.systems.subway.at = d.alerts.at = now;
  for (const t of d.systems.subway.trips) { t.vt += shift; t.stops = t.stops.map(([s, at]) => [s, at + shift]); }
  return JSON.stringify(d);
}

for (const [width, height] of [[375, 667], [320, 568]]) {
  test(`tapping an elevator notice takes the map to its station, above the line sheet, at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockNetwork(page);
    await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: liveNow() }));
    await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
    await page.goto("/");
    await page.getByRole("button", { name: "My train" }).click({ timeout: slow(15_000) });
    await page.getByRole("button", { name: /^7 Avenue Express/ }).first().click({ timeout: slow(15_000) });
    const sheet = page.getByTestId("line-panel");
    await expect(sheet).toBeVisible();

    // Fully up, the sheet covers most of a small phone: the station must still come into view above it.
    await page.getByTestId("sheet-grip").click();
    await expect(sheet).toHaveAttribute("data-level", "2");
    const notice = page.locator("[data-notice]", { hasText: "Elevator out at Times Sq-42 St" });
    await notice.scrollIntoViewIfNeeded();
    const zoom = () => page.evaluate(() => (window as unknown as { __map: { getZoom(): number } }).__map.getZoom());
    // The whole line is in view: far out, so a station is a dot among many.
    expect(await zoom()).toBeLessThan(13);
    await notice.click();

    const ring = page.locator(".maplibregl-marker", { hasText: "No elevator" });
    await expect(ring).toBeVisible();
    // Tapping the notice is asking where it is: the map goes in close on the station.
    await expect.poll(zoom, { timeout: slow(5_000) }).toBeGreaterThan(14);
    // Then the ring sits in the open map: on screen and above the sheet.
    await expect.poll(async () => {
      const r = (await ring.boundingBox())!;
      const s = (await sheet.boundingBox())!;
      return r.y >= 0 && r.x >= 0 && r.x + 34 <= width && r.y + 34 <= s.y;
    }, { timeout: slow(5_000) }).toBe(true);
  });
}

test("escalators out at one station are one card, and the Lines list counts what the sheet shows", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await mockNetwork(page);
  // Two more units at 34 St-Penn Station: one up, one down, listed separately by the MTA.
  const esc = (id: string, serving: string) => ({ id, station: "34 St-Penn Station", routes: ["1", "2", "3"], stops: ["128"], equipment: "Escalator", serving, reason: "Capital Replacement", since: "", back: "12/31/2099 11:00:00 PM", ada: "not-ada", alternative: "" });
  const body = JSON.parse(liveNow()) as { alerts: { outages: unknown[] } };
  body.alerts.outages.push(esc("ES1", "mezzanine to 7 Av & 34 St (NE corner)"), esc("ES2", "7 Av & 34 St (NE corner) to mezzanine"));
  await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(body) }));
  await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
  await page.goto("/");
  await page.getByRole("button", { name: "My train" }).click({ timeout: slow(15_000) });
  const row = page.locator('[data-line="2"] button');
  // Only elevators and escalators: the line is in good service, and the count says what the two notices are.
  await expect(row).toContainText("Good service", { timeout: slow(15_000) });
  await expect(row).toContainText("2 outages");
  await row.click();
  const sheet = page.getByTestId("line-panel");
  await expect(sheet.locator("[data-notice]")).toHaveCount(2);
  const card = sheet.locator("[data-notice]", { hasText: "2 escalators out at 34 St-Penn Station" });
  await card.scrollIntoViewIfNeeded();
  await card.click();
  // Opened, the card is a walk: what is out, then where the rider is going.
  await expect(sheet.getByTestId("outage-step").first()).toContainText("Two escalators are out at 34 St-Penn Station.");
});

// Plan step 6: an elevator outage opens as a walk. 161 St-Yankee Stadium on 2026-11-27, both elevators out.
const ENE = JSON.parse(readFileSync(new URL("../src/features/transit/elevatorWalk.fixtures.json", import.meta.url), "utf8")) as { current: Array<Record<string, string>>; equipment: Array<Record<string, string>> };
for (const size of SIZES) {
  test(`an elevator outage walks from what is broken to the step-free way at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    // A voice that records what it is asked to say and never finishes, so the walk holds on the step it is on.
    await page.addInitScript(() => {
      const said: string[] = [];
      Object.assign(window, { __said: said });
      Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
        speaking: false, paused: false, pending: false, getVoices: () => [], addEventListener: () => undefined, removeEventListener: () => undefined,
        speak: (u: SpeechSynthesisUtterance) => said.push(u.text), cancel: () => undefined, pause: () => undefined, resume: () => undefined,
      } });
    });
    await mockNetwork(page);
    const body = JSON.parse(liveNow()) as { alerts: { outages: unknown[] } };
    body.alerts.outages = slimOutages(ENE.current, ENE.equipment).filter((o) => o.station === "161 St-Yankee Stadium");
    await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(body) }));
    await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
    await page.goto("/");
    await page.getByRole("button", { name: "My train" }).click({ timeout: slow(15_000) });
    await page.locator('[data-line="4"] button').first().click({ timeout: slow(15_000) });
    const panel = page.getByTestId("line-panel");
    await expect(panel).toBeVisible();
    const notice = panel.locator("[data-notice]", { hasText: "2 elevators out at 161 St-Yankee Stadium" });
    await notice.scrollIntoViewIfNeeded();
    await notice.click();

    const walk = panel.getByTestId("outage-walk");
    await expect(walk).toBeVisible();
    const steps = walk.getByTestId("outage-step");
    // What is broken and where, then the first question.
    await expect(steps.nth(0)).toContainText("Two elevators are out at 161 St-Yankee Stadium. The street elevator, at the northeast corner of 161 St and River Av,");
    await expect(steps.nth(1)).toHaveText("Do you need an elevator?");
    // The tap started it, in full words, and the map went in close on the broken elevator.
    await expect(walk).toHaveAttribute("data-step", "0");
    // The voice gets a sentence at a time; this one never ends, so only the first is asked for.
    await expect.poll(() => page.evaluate(() => (window as unknown as { __said: string[] }).__said.join(" "))).toContain("Two elevators are out at 161st Street, Yankee Stadium.");
    const zoom = () => page.evaluate(() => (window as unknown as { __map: { getZoom(): number } }).__map.getZoom());
    await expect.poll(zoom, { timeout: slow(5_000) }).toBeGreaterThan(14);
    await expectLayout(page);

    // The answers show once it has asked (here the voice holds, so Stop first).
    await walk.getByRole("button", { name: "Stop", exact: true }).click();
    const ways = walk.getByTestId("outage-journey");
    await expect(ways.getByRole("button")).toHaveText(["I need step-free", "Stairs are fine"]);
    await ways.getByRole("button", { name: "I need step-free" }).click();
    await expect(steps).toHaveText(["Where are you going, step-free?"]);
    await expect(ways.getByRole("button")).toHaveText(["To the street", "To the B or D", "To the 4", "To Manhattan", "Stairs are fine"]);
    // Heading for the B or D: only that way plays, and names the elevator to use at Tremont Av.
    await ways.getByRole("button", { name: "To the B or D" }).click();
    await expect(steps.nth(0)).toHaveText("If you need an elevator, here is the MTA's step-free way around it.");
    await expect(steps.nth(1)).toHaveText("Step-free from the street to the B or D: the street elevator is out, so you can't get down to the trains here. Walk east along 161 St to Grand Concourse.");
    await expect(steps.nth(2)).toHaveText("Take a Riverdale-bound Bx1 or a Kingsbridge Heights-bound Bx2 to Tremont Av, where the B and D stop. There, use the elevator at East Tremont Av and Grand Concourse.");
    await expect(steps.last()).toHaveText("Anywhere else?");
    await expect(walk).toHaveAttribute("data-step", "0");
    await walk.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(walk).not.toHaveAttribute("data-step");
    // The MTA's own words sit behind (i).
    await walk.getByRole("button", { name: "The MTA's words" }).click();
    await expect(walk.getByTestId("outage-mta")).toContainText("Take a Woodlawn-bound 4 to 170 St.");
    await expectLayout(page);
  });
}

// An escalator out at 125 St on the 1 (2026-11-28): what is out, then "Where are you going?", then the other ways.
const ESC = JSON.parse(readFileSync(new URL("../src/features/transit/escalatorWalk.fixtures.json", import.meta.url), "utf8")) as { current: Array<Record<string, string>>; equipment: Array<Record<string, string>> };
for (const size of SIZES) {
  test(`an escalator outage names the other ways in and out by corner at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    // A voice that records what it is asked to say and never finishes, so the walk holds on the step it is on.
    await page.addInitScript(() => {
      const said: string[] = [];
      Object.assign(window, { __said: said });
      Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
        speaking: false, paused: false, pending: false, getVoices: () => [], addEventListener: () => undefined, removeEventListener: () => undefined,
        speak: (u: SpeechSynthesisUtterance) => said.push(u.text), cancel: () => undefined, pause: () => undefined, resume: () => undefined,
      } });
    });
    await mockNetwork(page);
    const body = JSON.parse(liveNow()) as { alerts: { outages: unknown[] } };
    body.alerts.outages = slimOutages(ESC.current, ESC.equipment).filter((o) => o.id === "ES102");
    await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(body) }));
    await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
    await page.goto("/");
    await page.getByRole("button", { name: "My train" }).click({ timeout: slow(15_000) });
    await page.locator('[data-line="1"] button').first().click({ timeout: slow(15_000) });
    const panel = page.getByTestId("line-panel");
    await expect(panel).toBeVisible();
    const notice = panel.locator("[data-notice]", { hasText: "Escalator out at 125 St" });
    await notice.scrollIntoViewIfNeeded();
    await notice.click();

    const walk = panel.getByTestId("outage-walk");
    const steps = walk.getByTestId("outage-step");
    await expect(steps.nth(0)).toContainText("The escalator from the southwest corner of 125 St and Broadway to the mezzanine at 125 St is out.");
    await expect(steps.nth(1)).toHaveText("Where are you going?");
    await expect(walk).toHaveAttribute("data-step", "0");
    await expect.poll(() => page.evaluate(() => (window as unknown as { __said: string[] }).__said.join(" "))).toContain("The escalator from the southwest corner of 125th Street and Broadway");
    const zoom = () => page.evaluate(() => (window as unknown as { __map: { getZoom(): number } }).__map.getZoom());
    await expect.poll(zoom, { timeout: slow(5_000) }).toBeGreaterThan(14);
    await expectLayout(page);

    await walk.getByRole("button", { name: "Stop", exact: true }).click();
    await walk.getByTestId("outage-journey").getByRole("button", { name: "Into the station" }).click();
    await expect(steps).toHaveText([
      "Use the escalator at the northwest corner of West 125 St and Old Broadway.",
      "Or the stairs at West 125 St and Broadway.",
      "Anywhere else?",
    ]);
    await expect(walk).toHaveAttribute("data-step", "0");
    await expectLayout(page);
  });
}

// Owner, 2026-11-07: notices read as paragraphs, and "Other ways" was no use. A tapped notice is its stretch
// of line, read aloud a step at a time, with Stop and the MTA's words one tap away.
for (const size of SIZES) {
  test(`a skip notice opens as a line diagram that walks its steps at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    // A voice that records what it is asked to say and never finishes, so the walk holds on its first step.
    await page.addInitScript(() => {
      const said: string[] = [];
      Object.assign(window, { __said: said });
      Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
        speaking: false, paused: false, pending: false, getVoices: () => [], addEventListener: () => undefined, removeEventListener: () => undefined,
        speak: (u: SpeechSynthesisUtterance) => said.push(u.text), cancel: () => undefined, pause: () => undefined, resume: () => undefined,
      } });
    });
    await mockNetwork(page);
    const body = JSON.parse(liveNow()) as { alerts: { alerts: unknown[] } };
    const names = ["Christopher St-Stonewall", "Houston St"];
    body.alerts.alerts.push({
      id: "lmm:planned_work:e2e", kind: "planned", type: "Planned - Stops Skipped", reroute: true, agency: "MTASBWY", routes: ["2"], stops: ["133S", "134S"],
      text: "In Manhattan, downtown [2] skips Christopher St-Stonewall and Houston St",
      description: "For service to these stations, take the [2] to Canal St and transfer to an uptown [1].\n\nFor service from these stations, take the [2] to 14 St and transfer to a downtown [1].",
      changes: [{ alertId: "lmm:planned_work:e2e", route: "2", kind: "skip", names, toward: "Downtown", notice: "Skipped Downtown-bound" }], skipNames: names,
    });
    await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(body) }));
    await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
    await page.goto("/");
    await page.getByRole("button", { name: "My train" }).click({ timeout: slow(15_000) });
    await page.getByRole("button", { name: /^7 Avenue Express/ }).first().click({ timeout: slow(15_000) });
    const panel = page.getByTestId("line-panel");
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("button", { name: "Other ways" })).toHaveCount(0);
    const notice = panel.locator("[data-notice]", { hasText: "skips" });
    await notice.scrollIntoViewIfNeeded();
    await notice.click();

    const diagram = panel.getByTestId("notice-diagram");
    await expect(diagram).toBeVisible();
    // Downtown, top to bottom: 14 St, the two skipped stops, Canal St.
    await expect(diagram.locator("[data-stop]")).toHaveText([/14 Street/, /Christopher Street-Stonewall.*Skipped/, /Houston Street.*Skipped/, /Canal Street/]);
    // Step one says what changes and who it does not touch; then only the rider's own case, one action a step.
    await expect(panel.getByTestId("notice-step")).toHaveText([
      "Downtown 2 trains skip Christopher Street-Stonewall and Houston Street. Uptown 2 trains still stop there. If you aren't getting on or off at Christopher Street-Stonewall or Houston Street, nothing changes for you.",
      // One step per skipped station, the map close on each (owner, 2026-11-28).
      "Downtown 2 trains don't stop at Christopher Street-Stonewall.",
      "Downtown 2 trains don't stop at Houston Street.",
      "Getting off at Christopher Street-Stonewall: your train won't stop there. Stay on to Canal Street.",
      "There, change to an uptown 1.",
      "Ride it to Christopher Street-Stonewall.",
    ]);
    // The tap started the walk: the first step's stations are lit, and Stop ends it.
    const walk = panel.getByTestId("notice-walk");
    await expect(walk).toHaveAttribute("data-step", "0");
    await expect(diagram.locator("[data-lit]")).toHaveCount(4);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __said: string[] }).__said.join(" "))).toContain("Christopher Street, Stonewall");
    await expectLayout(page);
    await walk.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(walk).not.toHaveAttribute("data-step");
    await expect(walk.getByRole("button", { name: "Read it to me" })).toBeVisible();
    // Starting at Houston St instead: board the other way to 14 St and change back (plan step 3).
    const trip = walk.getByTestId("notice-trip");
    await trip.getByRole("button", { name: "Houston Street", exact: true }).click();
    await trip.getByRole("button", { name: "Getting on at Houston Street" }).click();
    await expect(trip.getByRole("button", { name: "Getting on at Houston Street" })).toHaveAttribute("aria-pressed", "true");
    await expect(panel.getByTestId("notice-step").nth(3)).toHaveText("Getting on at Houston Street: board an uptown 2 and ride to 14 Street.");
    await expect(panel.getByTestId("notice-step").nth(4)).toHaveText("There, change to a downtown 1.");
    await expect(panel.getByTestId("notice-step")).toHaveCount(5);
    // The MTA's own words sit behind (i); there is no Full notice button.
    await expect(walk.getByRole("button", { name: "Full notice" })).toHaveCount(0);
    await walk.getByRole("button", { name: "The MTA's words" }).click();
    await expect(walk.getByTestId("notice-mta")).toContainText("transfer to an uptown 1");
    await expectLayout(page);
  });
}

// Owner, 2026-11-28, on "Downtown 1 skips 125 St": the map showed the whole stretch at once. As the walk plays, the
// map flies to each skipped station while its step is said, close enough to read, then back out to the stretch.
for (const size of SIZES) {
  test(`a skip walk flies to each skipped station, then back out, at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    // A voice that holds each line until the test lets it end, so each step can be checked while it is said.
    await page.addInitScript(() => {
      const said: string[] = [];
      let current: SpeechSynthesisUtterance | null = null;
      Object.assign(window, { __said: said, __endLine: () => { const u = current; current = null; u?.onend?.(new Event("end") as SpeechSynthesisEvent); u?.dispatchEvent(new Event("end")); } });
      Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
        speaking: false, paused: false, pending: false, getVoices: () => [], addEventListener: () => undefined, removeEventListener: () => undefined,
        speak: (u: SpeechSynthesisUtterance) => { said.push(u.text); current = u; }, cancel: () => { current = null; }, pause: () => undefined, resume: () => undefined,
      } });
    });
    await mockNetwork(page);
    const body = JSON.parse(liveNow()) as { alerts: { alerts: unknown[] } };
    const names = ["Christopher St-Stonewall", "Houston St"];
    body.alerts.alerts.push({
      id: "lmm:planned_work:e2e-fly", kind: "planned", type: "Planned - Stops Skipped", reroute: true, agency: "MTASBWY", routes: ["2"], stops: ["133S", "134S"],
      text: "In Manhattan, downtown [2] skips Christopher St-Stonewall and Houston St", description: "",
      changes: [{ alertId: "lmm:planned_work:e2e-fly", route: "2", kind: "skip", names, toward: "Downtown", notice: "Skipped Downtown-bound" }], skipNames: names,
    });
    await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(body) }));
    await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
    await page.goto("/");
    await page.getByRole("button", { name: "My train" }).click({ timeout: slow(15_000) });
    await page.getByRole("button", { name: /^7 Avenue Express/ }).first().click({ timeout: slow(15_000) });
    const panel = page.getByTestId("line-panel");
    const notice = panel.locator("[data-notice]", { hasText: "skips" });
    await notice.scrollIntoViewIfNeeded();
    await notice.click();
    const walk = panel.getByTestId("notice-walk");
    await expect(walk).toHaveAttribute("data-step", "0");
    const cam = () => page.evaluate(() => {
      const m = (window as unknown as { __map: { getCenter(): { lng: number; lat: number }; getZoom(): number; isMoving(): boolean } }).__map;
      return { lon: m.getCenter().lng, lat: m.getCenter().lat, zoom: m.getZoom(), moving: m.isMoving() };
    });
    const stationAt = (id: string) => page.evaluate(async (sid) => {
      const sys = (await (await fetch("/transit/subway.json")).json()) as { stations: { features: Array<{ properties: { id: string }; geometry: { coordinates: [number, number] } }> } };
      return sys.stations.features.find((f) => f.properties.id === sid)!.geometry.coordinates;
    }, id);
    // The voice says a step a sentence at a time: end lines until the walk moves on.
    const next = async () => {
      const from = await walk.getAttribute("data-step");
      await expect.poll(async () => { await page.evaluate(() => (window as unknown as { __endLine: () => void }).__endLine()); return walk.getAttribute("data-step"); }, { timeout: slow(10_000) }).not.toBe(from);
    };
    // Step one, the whole stretch: wide enough to hold both skipped stations.
    await expect.poll(async () => (await cam()).moving, { timeout: slow(10_000) }).toBe(false);
    const wide = (await cam()).zoom;
    for (const [i, id] of [[1, "133"], [2, "134"]] as const) {
      await next();
      await expect(walk).toHaveAttribute("data-step", String(i));
      await expect(walk.getByTestId("notice-step").nth(i)).toHaveClass(/font-semibold/);
      const at = await stationAt(id);
      // Close on that station while its step is said: zoomed in past the stretch's frame, and on screen clear of the panel.
      await expect.poll(async () => { const c = await cam(); return !c.moving && c.zoom >= 15; }, { timeout: slow(10_000) }).toBe(true);
      expect((await cam()).zoom).toBeGreaterThan(wide);
      await expectLayout(page, { focus: at });
    }
    // The rider's own steps, then the end: the camera comes back out to the stretch.
    for (let i = 3; i <= 6; i++) await next();
    await expect(walk).not.toHaveAttribute("data-step");
    await expect.poll(async () => { const c = await cam(); return !c.moving && c.zoom < 15; }, { timeout: slow(10_000) }).toBe(true);
    await expectLayout(page);
  });
}

test("with reduced motion, a skip walk's camera jumps to each station instead of flying", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 375, height: 667 });
  await page.addInitScript(() => {
    let current: SpeechSynthesisUtterance | null = null;
    Object.assign(window, { __said: [], __endLine: () => { const u = current; current = null; u?.onend?.(new Event("end") as SpeechSynthesisEvent); u?.dispatchEvent(new Event("end")); } });
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
      speaking: false, paused: false, pending: false, getVoices: () => [], addEventListener: () => undefined, removeEventListener: () => undefined,
      speak: (u: SpeechSynthesisUtterance) => { current = u; }, cancel: () => { current = null; }, pause: () => undefined, resume: () => undefined,
    } });
  });
  await mockNetwork(page);
  const body = JSON.parse(liveNow()) as { alerts: { alerts: unknown[] } };
  const names = ["Christopher St-Stonewall", "Houston St"];
  body.alerts.alerts.push({
    id: "lmm:planned_work:e2e-jump", kind: "planned", type: "Planned - Stops Skipped", reroute: true, agency: "MTASBWY", routes: ["2"], stops: ["133S", "134S"],
    text: "In Manhattan, downtown [2] skips Christopher St-Stonewall and Houston St", description: "",
    changes: [{ alertId: "lmm:planned_work:e2e-jump", route: "2", kind: "skip", names, toward: "Downtown", notice: "Skipped Downtown-bound" }], skipNames: names,
  });
  await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(body) }));
  await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
  await page.goto("/");
  await page.getByRole("button", { name: "My train" }).click({ timeout: slow(15_000) });
  await page.getByRole("button", { name: /^7 Avenue Express/ }).first().click({ timeout: slow(15_000) });
  const panel = page.getByTestId("line-panel");
  await panel.locator("[data-notice]", { hasText: "skips" }).click();
  const walk = panel.getByTestId("notice-walk");
  await expect(walk).toHaveAttribute("data-step", "0");
  await expect.poll(async () => { await page.evaluate(() => (window as unknown as { __endLine: () => void }).__endLine()); return walk.getAttribute("data-step"); }, { timeout: slow(10_000) }).toBe("1");
  // No flight: the map is already there and still the moment the step's frame lands.
  await expect.poll(() => page.evaluate(() => (window as unknown as { __map: { getZoom(): number } }).__map.getZoom()), { timeout: slow(3_000) }).toBeGreaterThanOrEqual(15);
  expect(await page.evaluate(() => (window as unknown as { __map: { isMoving(): boolean } }).__map.isMoving())).toBe(false);
});

// Owner, 2026-11-14: a notice about arrival times said only "What's happening? Technical issue" and the dates,
// "it doesn't say the other part, what train is it, what's affected". The card and the voice say all of it (#198),
// and since it names its stations it is drawn and walked like a skip or a shuttle notice.
for (const size of SIZES) {
  test(`a notice that names its stations draws them and says which train, then when, at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    // A voice that finishes each line at once, so the whole summary is spoken.
    await page.addInitScript(() => {
      const said: string[] = [];
      Object.assign(window, { __said: said });
      Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
        speaking: false, paused: false, pending: false, getVoices: () => [], addEventListener: () => undefined, removeEventListener: () => undefined,
        speak: (u: SpeechSynthesisUtterance) => { said.push(u.text); setTimeout(() => { u.onend?.(new Event("end") as SpeechSynthesisEvent); u.dispatchEvent(new Event("end")); }, 20); },
        cancel: () => undefined, pause: () => undefined, resume: () => undefined,
      } });
    });
    await mockNetwork(page);
    const body = JSON.parse(liveNow()) as { alerts: { alerts: unknown[] } };
    body.alerts.alerts.push({
      id: "lmm:planned_work:e2e-info", kind: "notice", type: "Information Outage", reroute: false, agency: "MTASBWY", routes: ["2"], stops: ["127", "128"],
      text: "Downtown [2] trains are stopping at Times Sq-42 St and 34 St-Penn Station, but real-time arrival information may be unavailable",
      description: "What's happening?\nTechnical issue", period: "Nov 14 - 16, Sat 12:01 AM to Mon 5:00 AM", changes: [], skipNames: [],
    });
    await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(body) }));
    await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
    await page.goto("/");
    await page.getByRole("button", { name: "My train" }).click({ timeout: slow(15_000) });
    await page.getByRole("button", { name: /^7 Avenue Express/ }).first().click({ timeout: slow(15_000) });
    const panel = page.getByTestId("line-panel");
    const notice = panel.locator("[data-notice]", { hasText: "real-time arrival" });
    await notice.scrollIntoViewIfNeeded();
    // Closed, the row carries the dates.
    await expect(notice).toContainText("Nov 14 - 16");
    await notice.click();

    const walk = panel.getByTestId("notice-walk");
    // No "Why" step: walks give guidance, not the MTA's reasons (owner, 2026-11-26).
    const summary = [
      "Downtown 2 trains are stopping at Times Square-42 Street and 34 Street-Penn Station, but real-time arrival information may be unavailable.",
      "When: November 14 to 16, Saturday 12:01 AM to Monday 5:00 AM.",
    ];
    await expect(walk.getByTestId("notice-step")).toHaveText(summary);
    // Its stations on their stretch of line, downtown from the top, each tagged with what the notice is about.
    const diagram = walk.getByTestId("notice-diagram");
    await expect(diagram).toContainText("Downtown 2");
    await expect(diagram.locator('[data-state="noted"]')).toHaveText([/Times Square-42 Street.*No live times/, /34 Street-Penn Station.*No live times/]);
    // Trains still stop there: the map marks no station as skipped.
    await expect.poll(() => page.evaluate(async () => {
      const src = (window as unknown as { __map?: { getSource: (id: string) => { getData: () => Promise<{ features?: unknown[] }> } | undefined } }).__map?.getSource("transit-alert-skipped");
      return src ? ((await src.getData()).features ?? []).length : -1;
    })).toBe(0);
    // "Read it to me" says the same steps, start to end (the browser voice takes it in pieces, cut at each colon).
    const packed = (t: string[]) => t.join("").replace(/\s+/g, "");
    // Said aloud, numbered streets are ordinals and a name's parts get a pause (owner, 2026-11-27).
    const spoken = [
      "Downtown 2 trains are stopping at Times Square, 42nd Street and 34th Street, Penn Station, but real-time arrival information may be unavailable.",
      "When: November 14 to 16, Saturday 12:01 AM to Monday 5:00 AM.",
    ];
    await expect.poll(async () => packed(await page.evaluate(() => (window as unknown as { __said: string[] }).__said)), { timeout: slow(10_000) }).toBe(packed(spoken));
    await expect(walk.getByRole("button", { name: "Read it to me" })).toBeVisible();
    // Open, the row is a one-line label: the card has the dates, and the MTA's words add nothing here.
    await expect(notice).not.toContainText("Nov 14 - 16");
    expect((await notice.locator("span.font-semibold").boundingBox())!.height).toBeLessThan(30);
    await expect(walk.getByRole("button", { name: "Full notice" })).toHaveCount(0);
    await expectLayout(page);
  });
}

/** A 2-line shuttle notice with the MTA's station notes, as the feed carries them (#55). */
function shuttleAlert() {
  return {
    id: "lmm:planned_work:e2e-bus", kind: "planned", type: "Planned - Part Suspended", reroute: true, agency: "MTASBWY", routes: ["2"], stops: ["127", "128", "132"],
    text: "No [2] between Times Sq-42 St and 14 St",
    description: "[2] trains run between Wakefield-241 St and Times Sq-42 St.\n\n[shuttle bus icon] Free shuttle buses run between Times Sq-42 St and 14 St.\nTransfer between [2] and [shuttle bus icon] buses at Times Sq-42 St.",
    period: "Nov 14 - 15, Sat 3:45 AM to Sun 10:00 PM",
    changes: [{ alertId: "lmm:planned_work:e2e-bus", route: "2", kind: "suspended", names: ["Times Sq-42 St", "14 St"], notice: "No trains" }],
    alternatives: [
      { stop: "127", notes: "[shuttle bus icon] 7 Av at 42 St" },
      { stop: "128", notes: "[shuttle bus icon] 7 Av at 34 St" },
      { stop: "132", notes: "[1][3]\n[shuttle bus icon] 7 Av at 14 St" },
    ],
  };
}

/** A voice that finishes each line at once, except the one that names the first bus corner: the walk holds there. */
const voiceHoldingAtCorner = () => {
  const said: Array<{ text: string; lang: string }> = [];
  Object.assign(window, { __said: said });
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
    speaking: false, paused: false, pending: false, getVoices: () => [], addEventListener: () => undefined, removeEventListener: () => undefined,
    speak: (u: SpeechSynthesisUtterance) => {
      said.push({ text: u.text, lang: u.lang });
      // The corner as shown ("7 Avenue at 42 Street") or as said ("7th Avenue at 42nd Street").
      if (!/at 42(?:nd)? Street/.test(u.text)) setTimeout(() => { u.onend?.(new Event("end") as SpeechSynthesisEvent); u.dispatchEvent(new Event("end")); }, 20);
    },
    cancel: () => undefined, pause: () => undefined, resume: () => undefined,
  } });
};

// Owner, 2026-11-08: "guide me on whats going on where to take shuttle bus etc", and the map follows the voice.
for (const size of SIZES) {
  test(`a shuttle notice guides to the bus corner and the map follows at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.addInitScript(voiceHoldingAtCorner);
    await mockNetwork(page);
    const body = JSON.parse(liveNow()) as { alerts: { alerts: unknown[] } };
    body.alerts.alerts.push(shuttleAlert());
    await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(body) }));
    await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
    await page.goto("/");
    await page.getByRole("button", { name: "My train" }).click({ timeout: slow(15_000) });
    await page.getByRole("button", { name: /^7 Avenue Express/ }).first().click({ timeout: slow(15_000) });
    const panel = page.getByTestId("line-panel");
    const notice = panel.locator("[data-notice]", { hasText: "No 2" });
    await notice.scrollIntoViewIfNeeded();
    await notice.click();

    const walk = panel.getByTestId("notice-walk");
    // Each station row says where its bus stops, in the notice's own words with the streets spelled out.
    await expect(walk.locator('[data-stop="127"]')).toContainText("7 Avenue at 42 Street");
    // The first stop of the stretch is picked: the walk takes the rider there by train and bus.
    await expect(walk.getByTestId("notice-step")).toHaveText([
      "No 2 trains between Times Square-42 Street and 14 Street. Free shuttle buses run instead. If your trip stays off that stretch, nothing changes for you.",
      "2 trains run only between Wakefield-241 Street and Times Square-42 Street.",
      "Ride the 2 to Times Square-42 Street and go up to the street.",
      "Take the free shuttle bus from 7 Avenue at 42 Street.",
      "Get off the bus at 34 Street-Penn Station, at 7 Avenue at 34 Street.",
      "When: November 14 to 15, Saturday 3:45 AM to Sunday 10:00 PM.",
    ]);
    // The voice reached the corner step; the map marks that corner at Times Sq-42 St (the walk's own shuttle stop).
    await expect(walk).toHaveAttribute("data-step", "3", { timeout: slow(10_000) });
    await expect.poll(() => page.evaluate(async () => {
      const src = (window as unknown as { __map?: { getSource: (id: string) => { getData: () => Promise<{ features?: Array<{ properties?: { label?: string } }> }> } | undefined } }).__map?.getSource("notice-bus-stops");
      return (await src?.getData())?.features?.map((f) => f.properties?.label ?? "").join("|") ?? "";
    })).toContain("7 Avenue at 42 Street");
    // Owner, 2026-11-14: "it did not show the shuttle bus route". The bus has its own line through its
    // stops, each stop is marked with its corner, and Times Sq-42 St is the place to change, not a skipped stop.
    const source = (id: string) => page.evaluate(async (sid) => {
      const src = (window as unknown as { __map?: { getSource: (id: string) => { getData: () => Promise<{ features?: Array<{ geometry: { coordinates: unknown[] }; properties?: { label?: string } }> }> } | undefined } }).__map?.getSource(sid);
      return (await src?.getData())?.features ?? [];
    }, id);
    // Six stations lie on the stretch (the 2's night local stops among them); three have a corner in the notice.
    await expect.poll(async () => (await source("transit-shuttle-route"))[0]?.geometry.coordinates.length ?? 0).toBe(6);
    const labels = (await source("transit-shuttle-stops")).map((f) => f.properties?.label);
    expect(labels).toHaveLength(6);
    expect(labels[0]).toBe("Change here\n7 Avenue at 42 Street");
    expect(labels[1]).toBe("7 Avenue at 34 Street");
    expect(labels[5]).toBe("7 Avenue at 14 Street");
    expect(await source("transit-alert-skipped")).toHaveLength(0);
    await expect(page.locator(".maplibregl-marker", { hasText: /Skipped|Work|Affected/ })).toHaveCount(0);
    await expectLayout(page);
    // With the walk stopped, the map shows the whole stretch the buses cover: both ends are on screen.
    await walk.getByRole("button", { name: "Stop", exact: true }).click();
    await expect.poll(() => page.evaluate(async () => {
      const m = (window as unknown as { __map: { getBounds(): { contains(p: [number, number]): boolean }; getSource(id: string): { getData(): Promise<{ features: Array<{ geometry: { coordinates: [number, number] } }> }> } } }).__map;
      const stops = (await m.getSource("transit-shuttle-stops").getData()).features;
      return stops.length === 6 && stops.every((f) => m.getBounds().contains(f.geometry.coordinates));
    }), { timeout: slow(10_000) }).toBe(true);
    await expectLayout(page);
  });
}

test("a notice is guided in the rider's language", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.addInitScript(() => localStorage.setItem("nma.lang", "es"));
  await page.addInitScript(voiceHoldingAtCorner);
  await mockNetwork(page);
  const body = JSON.parse(liveNow()) as { alerts: { alerts: unknown[] } };
  body.alerts.alerts.push(shuttleAlert());
  await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(body) }));
  await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
  // The model's part, stood in for: every line comes back marked, names untouched.
  await page.route("**/api/agent/translate", async (r) => {
    const { lines } = r.request().postDataJSON() as { lines: string[] };
    await r.fulfill({ contentType: "application/json", body: JSON.stringify({ lines: lines.map((l) => `ES ${l}`) }) });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Mi tren|My train/ }).click({ timeout: slow(15_000) });
  await page.getByRole("button", { name: /^7 Avenue Express/ }).first().click({ timeout: slow(15_000) });
  const panel = page.getByTestId("line-panel");
  const notice = panel.locator("[data-notice]", { hasText: "No 2" });
  await notice.scrollIntoViewIfNeeded();
  await notice.click();
  const walk = panel.getByTestId("notice-walk");
  await expect(walk.getByTestId("notice-step").first()).toHaveText("ES No 2 trains between Times Square-42 Street and 14 Street. Free shuttle buses run instead. If your trip stays off that stretch, nothing changes for you.");
  await expect(walk.locator('[data-stop="128"]')).toContainText("ES Shuttle bus");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __said: Array<{ text: string; lang: string }> }).__said[0] ?? null)).toMatchObject({ text: expect.stringMatching(/^ES No 2/), lang: expect.stringMatching(/^es/) });
  await expectLayout(page);
});

// Owner, 2026-11-14: "skips, trains not available and things like that should be prioritized more and sorted",
// and in the Lines list "symbols up there … to show what trains are having emergencies right now, or skipping stops".
function troubleFeed(): string {
  const body = JSON.parse(liveNow()) as { alerts: { alerts: unknown[] } };
  const base = { agency: "MTASBWY", stops: [], changes: [], skipNames: [], reroute: false };
  body.alerts.alerts.push(
    { ...base, id: "e2e-info", kind: "notice", type: "Information Outage", routes: ["2"], stops: ["127", "128"], text: "Downtown [2] trains are stopping at Times Sq-42 St and 34 St-Penn Station, but real-time arrival information may be unavailable", description: "What's happening?\nTechnical issue" },
    { ...base, id: "e2e-delay", kind: "delay", type: "Delays", routes: ["2", "3"], text: "[2][3] trains are running with delays in both directions." },
    // Many lines slowed at once: the summary's bullets have to wrap on a narrow phone.
    { ...base, id: "e2e-slow", kind: "delay", type: "Delays", routes: ["4", "5", "6", "7", "E", "F", "G", "J", "L", "N", "Q"], text: "Trains are running with delays systemwide because of a power problem." },
    shuttleAlert(),
    { ...base, id: "e2e-skip", kind: "planned", type: "Planned - Stops Skipped", reroute: true, routes: ["A"], text: "In Manhattan, uptown [A] skips 72 St and 86 St", skipNames: ["72 St", "86 St"] },
    { ...base, id: "e2e-via", kind: "planned", type: "Planned - Reroute", reroute: true, routes: ["D"], text: "In Brooklyn, Manhattan-bound [D] runs via the [N] from Coney Island-Stillwell Av to 36 St" },
    { ...base, id: "e2e-board", kind: "notice", type: "Boarding Change", routes: ["M"], text: "In Queens, all [M] trains at Fresh Pond Rd board from the Metropolitan Av-bound platform" },
  );
  return JSON.stringify(body);
}

for (const size of SIZES) {
  test(`the Lines list shows which lines are in trouble and each line's worst status at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await mockNetwork(page);
    await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: troubleFeed() }));
    await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
    await page.goto("/");
    await page.getByRole("button", { name: "My train" }).click({ timeout: slow(15_000) });
    const list = page.getByTestId("lines-drawer");
    // The summary: one row a severity, a symbol and the bullets of the lines in it. No trains first, then skips and reroutes, then delays.
    const summary = list.getByTestId("lines-trouble");
    await expect(summary.locator("li")).toHaveCount(3, { timeout: slow(15_000) });
    await expect(summary.locator('li[data-rank="1"] button')).toHaveText(["2"]);
    await expect(summary.locator('li[data-rank="2"] button')).toHaveText(["A", "D"]);
    await expect(summary.locator('li[data-rank="3"] button')).toHaveText(["3", "4", "5", "6", "7", "E", "F", "G", "J", "L", "N", "Q"]);
    // Twelve bullets do not fit one row of a phone: they wrap inside the summary instead of running off its side.
    const box = (await summary.boundingBox())!;
    const bullets = await summary.locator('li[data-rank="3"] button').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, right: r.right, y: Math.round(r.y) }; }));
    expect(bullets.every((b) => b.x >= box.x && b.right <= box.x + box.width)).toBe(true);
    if (size.width <= 390) expect(new Set(bullets.map((b) => b.y)).size).toBeGreaterThan(1);
    // Each row says the line's worst status, in words with a symbol: the 2 has a delay too, and reads "No trains".
    const chip = (line: string) => list.locator(`[data-line="${line}"] [data-status]`);
    await expect(chip("2")).toHaveText("No trains");
    await expect(chip("2").locator("svg")).toHaveCount(1);
    await expect(chip("A")).toHaveText("Skips stops");
    await expect(chip("D")).toHaveText("Rerouted");
    await expect(chip("3")).toHaveText("Delays");
    await expect(chip("M")).toHaveText("Notice");
    await expect(chip("B")).toHaveText("Good service");
    // The lines keep their usual order.
    await expect(list.locator("[data-line]").first()).toHaveAttribute("data-line", "1");
    await expectLayout(page);
    // A bullet in the summary opens that line on its worst notice.
    await summary.locator('li[data-rank="1"] button').click();
    const panel = page.getByTestId("line-panel");
    await expect(panel).toBeVisible();
    await expect(panel.locator('[data-notice][aria-expanded="true"]')).toContainText("No 2 between");
    // The line's notices, most disruptive first: no trains, the delay, the arrival-times notice, the elevator.
    await expect(panel.locator("[data-notice]")).toHaveText([/No 2 between/, /running with delays/, /real-time arrival/, /Elevator out/]);
    await expectLayout(page);
  });
}

// Owner, 2026-10-27: on a weekday the 7's weekend work was nowhere on the map. Owner, 2026-11-27: four time
// buttons replace Now and This weekend (docs/PLAN-notice-walks.md, step 5). The one for now is picked on open;
// another asks for its next occurrence and lists only the notices in effect in its hours.
for (const [width, height] of [[375, 667], [1280, 800]]) {
  test(`the line panel's time buttons show each period's planned work at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockNetwork(page);
    await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: liveNow() }));
    await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
    const asked: Array<{ from: number; to: number }> = [];
    await page.route("**/api/transit/alerts?from=*", async (r) => {
      const q = new URL(r.request().url()).searchParams;
      const from = Number(q.get("from")), to = Number(q.get("to"));
      asked.push({ from, to });
      const skip = (id: string, text: string, windows: Array<[number, number]>) => ({
        id, kind: "planned", type: "Planned - Stops Skipped", reroute: true, agency: "MTASBWY", routes: ["2"], stops: [], text, description: "",
        start: windows[0][0], end: windows[windows.length - 1][1], windows, period: "", changes: [], skipNames: [] });
      await r.fulfill({ contentType: "application/json", body: JSON.stringify({ at: from, outages: [], alerts: [
        // In effect in the period's first hour, so in every period's own hours.
        skip("lmm:planned_work:in", "In Manhattan, downtown [2] skips Christopher St-Stonewall and Houston St", [[from, from + 3600], [to + 86_400, to + 90_000]]),
        // Its windows all fall after the period: the buttons drop it even if the server sends it.
        skip("lmm:planned_work:out", "In Brooklyn, [2] skips Sterling St", [[to + 3600, to + 7200]]),
      ] }) });
    });
    // The browser's clock picks the button; work out the same one here.
    const now = await page.evaluate(() => Date.now());
    await page.goto("/");
    await page.getByRole("button", { name: "My train" }).click({ timeout: slow(15_000) });
    await page.getByRole("button", { name: /^7 Avenue Express/ }).first().click({ timeout: slow(15_000) });
    await expect(page.getByTestId("line-panel")).toBeVisible();
    const days = page.getByTestId("line-day");
    await expect(days.getByRole("button")).toHaveText(["Day", "Night", "Weekend day", "Weekend night"]);
    const current = periodAt(now);
    await expect(days.locator(`[data-period="${current}"]`)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("line-period")).toHaveText(occurrence(current, now).label);
    const other = PERIODS.map(([k]) => k).find((k) => k !== current)!;
    await days.locator(`[data-period="${other}"]`).click();
    await expect(days.locator(`[data-period="${other}"]`)).toHaveAttribute("aria-pressed", "true");
    await expect(days.locator(`[data-period="${current}"]`)).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-notice]", { hasText: "Christopher St" })).toBeVisible();
    await expect(page.locator("[data-notice]", { hasText: "Sterling St" })).toHaveCount(0);
    const o = occurrence(other, now);
    await expect(page.getByTestId("line-period")).toHaveText(o.label);
    expect(asked).toContainEqual({ from: o.from, to: o.to });
    await expectLayout(page);
    // Back to the period under way: the live notices again, no request.
    const before = asked.length;
    await days.locator(`[data-period="${current}"]`).click();
    await expect(page.locator("[data-notice]", { hasText: "Christopher St" })).toHaveCount(0);
    expect(asked.length).toBe(before);
  });
}

// Owner, 2026-10-28 and 2026-11-27: one sheet. On a desktop the line is the top of the left card, not a panel on the right.
test("a desktop line card sits in the left column", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockNetwork(page);
  await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: liveNow() }));
  await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
  await page.goto("/");
  await page.getByRole("button", { name: "My train" }).click({ timeout: slow(15_000) });
  await page.getByRole("button", { name: /^7 Avenue Express/ }).first().click({ timeout: slow(15_000) });
  const line = page.getByTestId("left-slot").getByTestId("line-panel");
  await expect(line).toBeVisible();
  expect((await line.boundingBox())!.x).toBeLessThan(40);
  await expect(page.getByTestId("agent-home")).toHaveAttribute("data-layout", "column");
  await expectLayout(page);
  await page.getByRole("button", { name: "Close line" }).click();
  await expect(page.getByTestId("line-panel")).toHaveCount(0);
  // The card stays, with the ask box at its foot (#180).
  await expect(page.getByTestId("agent-home")).toHaveAttribute("data-layout", "column");
});

// Owner report, 2026-10-28: in the old layout's street view, picking a line from the Lines list did nothing.
test("the old layout's Lines list opens the picked line from street view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockNetwork(page);
  await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: liveNow() }));
  await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
  await page.goto("/?flags=-agentHome");
  await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible();
  await page.getByTestId("view-switcher").getByRole("button", { name: "Street", exact: true }).click();
  await expect(page.getByTestId("street-minimap")).toBeVisible({ timeout: slow(15_000) });
  await page.getByTestId("lines-button").click();
  await page.getByRole("button", { name: /^7 Avenue Express/ }).first().click({ timeout: slow(15_000) });
  await expect(page.getByTestId("line-panel")).toBeVisible({ timeout: slow(15_000) });
  // Street level goes to the flat map on the line.
  await expect(page.getByTestId("street-minimap")).toHaveCount(0, { timeout: slow(15_000) });
  await expectLayout(page);
});
