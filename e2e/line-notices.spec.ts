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
      // The outage opened as its own smaller sheet over the line's.
      const s = (await page.getByTestId("notice-sheet").boundingBox())!;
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
  await expect(page.getByTestId("notice-sheet").getByTestId("outage-say")).toContainText("Two escalators are out at 34 Street-Penn Station.", { timeout: slow(15_000) });
});

// A notice opens as a walk (owner, 2026-11-29, docs/design/notice-ask-preview.html): in a smaller sheet, it reads its
// overview once, then, with no question, plays each stop's chip in turn; a tap plays only that stop and stops.

/**
 * A silent voice that records each line. "all" keeps every line until the test ends it (`__endLine`), "none" ends
 * each at once, and any other value holds only the lines that match it (a RegExp source).
 */
async function silentVoice(page: import("@playwright/test").Page, hold: string) {
  await page.addInitScript((h) => {
    const said: Array<{ text: string; lang: string }> = [];
    let current: SpeechSynthesisUtterance | null = null;
    const end = (u: SpeechSynthesisUtterance) => { u.onend?.(new Event("end") as SpeechSynthesisEvent); u.dispatchEvent(new Event("end")); };
    Object.assign(window, { __said: said, __endLine: () => { const u = current; current = null; if (u) end(u); } });
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
      speaking: false, paused: false, pending: false, getVoices: () => [], addEventListener: () => undefined, removeEventListener: () => undefined,
      speak: (u: SpeechSynthesisUtterance) => {
        said.push({ text: u.text, lang: u.lang });
        if (h === "all" || (h !== "none" && new RegExp(h).test(u.text))) current = u;
        else setTimeout(() => end(u), 20);
      },
      cancel: () => { current = null; }, pause: () => undefined, resume: () => undefined,
    } });
  }, hold);
}
const saidLines = (page: import("@playwright/test").Page) => page.evaluate(() => (window as unknown as { __said: Array<{ text: string }> }).__said.map((s) => s.text));
/** End the held line again and again (the voice gets a step a sentence at a time) until `done` holds. */
async function endLinesUntil(page: import("@playwright/test").Page, done: () => Promise<boolean>) {
  await expect.poll(async () => {
    if (await done()) return true;
    await page.evaluate(() => (window as unknown as { __endLine: () => void }).__endLine());
    return done();
  }, { timeout: slow(15_000) }).toBe(true);
}
/** Open `line`'s panel with `body` as the live feed and tap the notice that says `hasText`: the notice's own sheet. */
async function openNotice(page: import("@playwright/test").Page, body: unknown, line: string, hasText: string | RegExp, routes?: () => Promise<void>) {
  await mockNetwork(page);
  // Added after mockNetwork's catch-all, so they answer first.
  await routes?.();
  await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(body) }));
  await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
  await page.goto("/");
  await page.getByRole("button", { name: /Mi tren|My train/ }).click({ timeout: slow(15_000) });
  await page.locator(`[data-line="${line}"] button`).first().click({ timeout: slow(15_000) });
  const panel = page.getByTestId("line-panel");
  await expect(panel).toBeVisible();
  const notice = panel.locator("[data-notice]", { hasText });
  await notice.scrollIntoViewIfNeeded();
  await notice.click();
  const sheet = page.getByTestId("notice-sheet");
  await expect(sheet).toBeVisible();
  // The walk's chunk loads with the first notice opened.
  await expect(sheet.locator('[data-testid$="-walk"]')).toBeVisible({ timeout: slow(15_000) });
  return { panel, sheet };
}
/**
 * Waits for the live feed's own 30-second refresh, answered with the same notices in a feed with new train times, as
 * on main. The line panel rebuilds its notices from it.
 */
async function refreshFeed(page: import("@playwright/test").Page, body: { alerts: unknown }) {
  const fresh = JSON.parse(liveNow()) as { at: number; alerts: { at: number } };
  for (const t of (fresh as unknown as typeof FIXTURE).systems.subway.trips) { t.vt += 30; t.stops = t.stops.map(([id, at]) => [id, at + 30]); }
  const next = { ...fresh, at: fresh.at + 30, alerts: { ...(body.alerts as object), at: fresh.at + 30 } };
  await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(next) }));
  await page.waitForResponse("**/api/transit-live*", { timeout: 45_000 });
}
const DESC_36214 = "[4] runs between Brooklyn and 161 St-Yankee Stadium, the last stop.\n\n[shuttle bus icon] Free shuttle buses run between Bedford Park Blvd [D] and Woodlawn, stopping at Mosholu Pkwy and Bedford Park Blvd-Lehman College.\n\nTravel alternatives:\nFor service between 161 St-Yankee Stadium and Bedford Park Blvd-Lehman College, use nearby [D] stations along Grand Concourse instead.\n\nFor Mosholu Pkwy and Woodlawn, take a [shuttle bus icon] shuttle bus.\n\nTransfer stations:\n161 St-Yankee Stadium [4][D]\nBedford Park Blvd [accessibility icon] | [D] [shuttle bus icon]\nWhat's happening?\nWe're making accessibility improvements";
const NO_PLAYER = /^(?:Read it to me|Walk through|Stop|Voice on: turn off|Voice off: turn on)$/;

// Plan step 6: an elevator outage opens as a walk. 161 St-Yankee Stadium on 2026-11-27, both elevators out.
const ENE = JSON.parse(readFileSync(new URL("../src/features/transit/elevatorWalk.fixtures.json", import.meta.url), "utf8")) as { current: Array<Record<string, string>>; equipment: Array<Record<string, string>> };
for (const size of SIZES) {
  test(`an elevator outage says what is broken once, then asks if you need an elevator, at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await silentVoice(page, "all");
    const body = JSON.parse(liveNow()) as { alerts: { outages: unknown[] } };
    body.alerts.outages = slimOutages(ENE.current, ENE.equipment).filter((o) => o.station === "161 St-Yankee Stadium");
    const { sheet } = await openNotice(page, body, "4", "2 elevators out at 161 St-Yankee Stadium");
    const walk = sheet.getByTestId("outage-walk");
    const line = walk.getByTestId("outage-say");
    const ask = walk.getByTestId("outage-ask");
    // What is broken and where, said by itself on the tap, and the map in close on the broken elevator.
    await expect(line).toContainText("Two elevators are out at 161 Street-Yankee Stadium. The street elevator, at the northeast corner of 161 Street and River Avenue,");
    await expect.poll(async () => (await saidLines(page)).join(" ")).toContain("Two elevators are out at 161st Street, Yankee Stadium.");
    const zoom = () => page.evaluate(() => (window as unknown as { __map: { getZoom(): number } }).__map.getZoom());
    await expect.poll(zoom, { timeout: slow(5_000) }).toBeGreaterThan(14);
    await expect(walk.getByRole("button", { name: NO_PLAYER })).toHaveCount(0);
    await expectLayout(page);
    // Owner, 2026-11-28: first "Do you need an elevator?".
    await endLinesUntil(page, async () => (await walk.getAttribute("data-ask")) === "true");
    await expect(line).toHaveText("Do you need an elevator?");
    await expect(ask.getByRole("button")).toHaveText(["I need step-free", "Stairs are fine"]);
    await expectLayout(page);
    // Stairs are fine: nothing changes, then "Anywhere else?".
    await ask.getByRole("button", { name: "Stairs are fine" }).click();
    await expect(line).toHaveText("If you can use the stairs, nothing changes for you.");
    await endLinesUntil(page, async () => (await line.textContent()) === "Anywhere else?");
    // The MTA's own words sit behind (i).
    await walk.getByRole("button", { name: "The MTA's words" }).click();
    await expect(walk.getByTestId("outage-mta")).toContainText("Take a Woodlawn-bound 4 to 170 St.");
    await walk.getByRole("button", { name: "The MTA's words" }).click();
    // Step-free plays every detour in a row, each opening with going in, coming out or changing trains, with no
    // "Where are you going?" and no buttons for a direction (owner, 2026-11-29). Some of these never leave the
    // station, so the card reads them all on this map rather than skipping any in the trip player.
    await ask.getByRole("button", { name: "I need step-free" }).click();
    await expect(line).toHaveText("Going in, for the B or D: walk east along 161 Street to Grand Concourse.");
    await expect(ask.getByRole("button")).toHaveText(["I need step-free", "Stairs are fine"]);
    await expect(page.getByRole("region", { name: "Trip preview" })).toHaveCount(0);
    await endLinesUntil(page, async () => /^Coming out:/.test((await line.textContent()) ?? ""));
    expect(await saidLines(page)).not.toContain("Where are you going, step-free?");
    expect((await saidLines(page)).filter((t) => /^Two elevators are out/.test(t))).toHaveLength(1);
    await expectLayout(page);
  });
}

// 231 St on 2026-11-29: a step-free detour once jumped back to "Do you need an elevator?" when the next live update
// came in (owner, 2026-11-29). It must play its steps, and keep playing them through a live update.
const LIVE_OUT = JSON.parse(readFileSync(new URL("../src/features/transit/outageWalk.live.fixtures.json", import.meta.url), "utf8")) as { current: Array<Record<string, string>>; equipment: Array<Record<string, string>> };
for (const size of SIZES) {
  test(`a step-free detour keeps playing through a live update at ${size.width}×${size.height}`, async ({ page }) => {
    test.slow(); // waits for a live update, which comes every 30 s
    await page.setViewportSize({ width: size.width, height: size.height });
    await silentVoice(page, "all");
    const body = JSON.parse(liveNow()) as { alerts: { outages: unknown[] } };
    body.alerts.outages = slimOutages(LIVE_OUT.current, LIVE_OUT.equipment).filter((o) => o.station === "231 St");
    const { sheet } = await openNotice(page, body, "1", "Elevator out at 231 St");
    const walk = sheet.getByTestId("outage-walk");
    const line = walk.getByTestId("outage-say");
    const ask = walk.getByTestId("outage-ask");
    await endLinesUntil(page, async () => (await walk.getAttribute("data-ask")) === "true");
    await expect(line).toHaveText("Do you need an elevator?");
    // Step-free asks nothing more: its detours play in a row (owner, 2026-11-29).
    await ask.getByRole("button", { name: "I need step-free" }).click();
    const first = "Going in: ride an uptown 1 train to Van Cortlandt Park-242 Street.";
    await expect(line).toHaveText(first);
    // The next live update moves the trains, so the line panel builds its notices again: the walk stays on its step.
    await page.route("**/api/transit-live*", (r) => {
      const next = JSON.parse(liveNow()) as typeof body & { at: number };
      next.alerts.outages = body.alerts.outages;
      next.at += 1;
      return r.fulfill({ contentType: "application/json", body: JSON.stringify(next) });
    });
    await page.waitForResponse("**/api/transit-live*", { timeout: slow(40_000) });
    await page.waitForTimeout(500);
    await expect(line).toHaveText(first);
    await expectLayout(page);
    await endLinesUntil(page, async () => (await line.textContent()) === "Take a downtown 1 train.");
  });
}

// An escalator out at 125 St on the 1 (2026-11-28): what is out, then the other ways in and out by corner, asking
// nothing (owner, 2026-11-29: no direction buttons).
const ESC = JSON.parse(readFileSync(new URL("../src/features/transit/escalatorWalk.fixtures.json", import.meta.url), "utf8")) as { current: Array<Record<string, string>>; equipment: Array<Record<string, string>> };
for (const size of SIZES) {
  test(`an escalator outage names the other ways in and out by corner at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await silentVoice(page, "all");
    const body = JSON.parse(liveNow()) as { alerts: { outages: unknown[] } };
    body.alerts.outages = slimOutages(ESC.current, ESC.equipment).filter((o) => o.id === "ES102");
    const { sheet } = await openNotice(page, body, "1", "Escalator out at 125 St");
    const walk = sheet.getByTestId("outage-walk");
    const line = walk.getByTestId("outage-say");
    await expect(line).toHaveText("The escalator from the southwest corner of 125 Street and Broadway to the fare gates at 125 Street is out. It should be back on December 21.");
    await expect.poll(async () => (await saidLines(page)).join(" ")).toContain("The escalator from the southwest corner of 125th Street and Broadway");
    const zoom = () => page.evaluate(() => (window as unknown as { __map: { getZoom(): number } }).__map.getZoom());
    await expect.poll(zoom, { timeout: slow(5_000) }).toBeGreaterThan(14);
    await expectLayout(page);
    await endLinesUntil(page, async () => (await line.textContent()) === "Use the escalator at the northwest corner of West 125 Street and Old Broadway.");
    await endLinesUntil(page, async () => (await line.textContent()) === "Or the stairs at West 125 Street and Broadway.");
    await expect(walk.getByTestId("outage-ask")).toHaveCount(0);
    expect(await saidLines(page)).not.toContain("Going in or coming out?");
    expect(await saidLines(page)).not.toContain("Anywhere else?");
    await expectLayout(page);
  });
}

// Owner, 2026-11-29: after the 125 St escalator's "Coming out" the walk started again from the overview. The line
// panel rebuilds its notices on each live refresh, and the walk took the rebuilt one for a new walk. One size, the
// phone it was seen on: the refresh takes 30 s of real time.
for (const size of SIZES.filter((x) => x.width === 390)) {
  test(`a walk played to its end stays there through a live refresh, with no overview again, at ${size.width}×${size.height}`, async ({ page }) => {
    test.setTimeout(slow(120_000));
    await page.setViewportSize({ width: size.width, height: size.height });
    await silentVoice(page, "none");
    const body = JSON.parse(liveNow()) as { alerts: { outages: unknown[] } };
    body.alerts.outages = slimOutages(ESC.current, ESC.equipment).filter((o) => o.id === "ES102");
    const { sheet } = await openNotice(page, body, "1", "Escalator out at 125 St");
    const walk = sheet.getByTestId("outage-walk");
    const line = walk.getByTestId("outage-say");
    const overview = /^The escalator from the southwest corner of 125(?:th)? Street/;
    const overviews = async () => (await saidLines(page)).filter((t) => overview.test(t)).length;
    // The walk reads the other ways in and out, then ends on its last step and waits.
    await expect(walk).not.toHaveAttribute("data-playing", "true", { timeout: slow(30_000) });
    const end = await line.textContent();
    const at = await walk.getAttribute("data-step");
    expect(await overviews()).toBe(1);
    await refreshFeed(page, body);
    await page.waitForTimeout(3_000);
    await expect(line).toHaveText(end ?? "");
    await expect(walk).toHaveAttribute("data-step", at ?? "");
    await expect(walk).not.toHaveAttribute("data-playing", "true");
    expect(await overviews()).toBe(1);
    expect(await saidLines(page)).not.toContain("Anywhere else?");
    await expectLayout(page);
  });
}

/** A downtown 2 skip at Christopher St and Houston St, with the MTA's advice both ways. */
function skipFeed(id = "lmm:planned_work:e2e", description = "For service to these stations, take the [2] to Canal St and transfer to an uptown [1].\n\nFor service from these stations, take the [2] to 14 St and transfer to a downtown [1].") {
  const body = JSON.parse(liveNow()) as { alerts: { alerts: unknown[] } };
  const names = ["Christopher St-Stonewall", "Houston St"];
  body.alerts.alerts.push({
    id, kind: "planned", type: "Planned - Stops Skipped", reroute: true, agency: "MTASBWY", routes: ["2"], stops: ["133S", "134S"],
    text: "In Manhattan, downtown [2] skips Christopher St-Stonewall and Houston St", description,
    changes: [{ alertId: id, route: "2", kind: "skip", names, toward: "Downtown", notice: "Skipped Downtown-bound" }], skipNames: names,
  });
  return body;
}

for (const size of SIZES) {
  test(`86 St keeps the map and chat in view at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await silentVoice(page, "all");
    const { aSkip } = JSON.parse(readFileSync(new URL("../src/features/transit/alertDiagram.fixtures.json", import.meta.url), "utf8")) as { aSkip: object };
    const body = JSON.parse(liveNow()) as { at: number; alerts: { alerts: unknown[] } };
    body.alerts.alerts = [{ ...aSkip, start: body.at - 3600, end: body.at + 21600 }];
    const { sheet } = await openNotice(page, body, "A", /72 St|skips/i);
    const walk = sheet.getByTestId("notice-walk");
    test.setTimeout(190_000);
    const line = walk.getByTestId("notice-say");
    await expect(walk.getByRole("combobox")).toHaveCount(0);
    await expect(walk.getByTestId("notice-ask")).toHaveCount(0);
    await expect(line).toContainText("skip 7 stops between 59 Street-Columbus Circle and 125 Street");
    await expectLayout(page);
    await walk.getByRole("button", { name: "Pause" }).click();
    await walk.getByRole("button", { name: "Resume" }).click();
    for (const [phrase, action] of [["72 Street", "pass"], ["103 Street", "pass"], ["Ride past your stop", "change"],
      ["back to your station", "exit"], ["the other way first", "board"], ["other platform", "change"]]) {
      await expect.poll(async () => {
        if ((await line.innerText()).includes(phrase)) return true;
        await page.evaluate(() => (window as unknown as { __endLine: () => void }).__endLine());
        return false;
      }, { timeout: 30_000 }).toBe(true);
      const cue = page.getByTestId("notice-passage");
      await expect(cue).toHaveAttribute("data-action", action);
      await expect(cue).toBeVisible();
      if (action === "change") {
        await expect(cue).toContainText("Accessible station");
        await expect(line).toContainText("This station is accessible.");
      } else await expect(cue).not.toContainText("Accessible station");
      await expectLayout(page);
    }
    await endLinesUntil(page, () => walk.getByRole("button", { name: "Replay", exact: true }).isVisible());
    await expect(line).toContainText("other platform");
    expect((await saidLines(page)).join(" ")).not.toContain("Which station");
    await expectLayout(page);
    const input = page.getByLabel("Ask the assistant", { exact: true });
    await input.fill("59 St to 86 St");
    await input.press("Enter");
    await expect(line).toContainText("At 59 Street-Columbus Circle");
    await endLinesUntil(page, async () => (await line.innerText()).includes("Get off at 86 Street"));
    await expect.poll(async () => (await saidLines(page)).join(" ")).toContain("125th Street");
    await expectLayout(page);
  });
}

// Owner, 2026-11-07: notices read as paragraphs, and "Other ways" was no use. Owner, 2026-11-29: the chips are
// "To <stop>" alone, each the ride past and back on this notice's map. Untouched, the walk plays them in turn with
// no question; a tap plays only that stop and stops.
for (const size of SIZES) {
  test(`a skip notice reads its overview once, plays each stop in turn, and a tap plays only that stop at ${size.width}×${size.height}`, async ({ page }) => {
    test.slow(); // each stop now plays getting off, getting on and the nearby stations
    await page.setViewportSize({ width: size.width, height: size.height });
    await silentVoice(page, "all");
    const { panel, sheet } = await openNotice(page, skipFeed(), "2", "skips");
    // The notice is its own smaller view: on a phone the line's list steps under it and the map keeps its room.
    await expect(panel).toBeHidden();
    if (size.width < 640) expect((await sheet.boundingBox())!.height).toBeLessThanOrEqual(size.height * 0.5);
    const walk = sheet.getByTestId("notice-walk");
    const line = walk.getByTestId("notice-say");
    await expect(line).toHaveText("Downtown 2 trains skip Christopher Street-Stonewall and Houston Street. Uptown 2 trains still stop there. If you aren't getting on or off at Christopher Street-Stonewall or Houston Street, nothing changes for you.");
    await expect.poll(async () => (await saidLines(page)).join(" ")).toContain("Christopher Street, Stonewall");
    // It reads by itself: back, next, and replay controls, no Play or voice buttons.
    await expect(walk.getByRole("button", { name: NO_PLAYER })).toHaveCount(0);
    await expect(walk.getByRole("button", { name: "Next step" })).toBeVisible();
    await expect(walk.getByRole("button", { name: "Replay step" })).toBeVisible();
    await expectLayout(page);
    // No question: a chip per skipped stop, and the first plays by itself, lit: ride past to Canal St, cross over and
    // ride back, on this map.
    const ask = walk.getByTestId("notice-ask");
    const christopher = "Getting off at Christopher Street-Stonewall: your train won't stop there. Stay on to the next stop, Canal Street.";
    const houston = "Getting off at Houston Street: your train won't stop there. Stay on to the next stop, Canal Street.";
    await endLinesUntil(page, async () => (await line.textContent()) === christopher);
    await walk.getByRole("button", { name: /^All steps/ }).click();
    await expect(walk.getByTestId("notice-steps")).toBeVisible();
    await expect(walk.getByTestId("notice-steps").locator("button").first()).toHaveAttribute("aria-current", "step");
    await walk.getByRole("button", { name: "Hide steps" }).click();
    await expect(ask.getByRole("button")).toHaveText(["Christopher St", "Houston St"]);
    await expect(ask.getByRole("button", { name: "Christopher St" })).toHaveAttribute("aria-pressed", "true");
    await expect(walk).not.toHaveAttribute("data-ask", "true");
    await expect(page.getByTestId("notice-sheet")).toBeVisible();
    await expectLayout(page);
    await endLinesUntil(page, async () => (await line.textContent()) === "At Canal Street, go to the platform for uptown 2 trains.");
    // Then Houston St by itself, with Christopher St dimmed as heard.
    await endLinesUntil(page, async () => (await line.textContent()) === houston);
    await expect(ask.getByRole("button", { name: "Houston St" })).toHaveAttribute("aria-pressed", "true");
    await expect(ask.getByRole("button", { name: "Christopher St" })).toHaveAttribute("data-heard", "true");
    // It ends after the last stop, and never asked anything.
    await endLinesUntil(page, async () => (await walk.getAttribute("data-playing")) === null);
    expect(await saidLines(page)).not.toContain("Where are you going?");
    expect(await saidLines(page)).not.toContain("Anywhere else?");
    // A tap plays only that stop, then stops: Houston St does not follow.
    await ask.getByRole("button", { name: "Christopher St" }).click();
    await expect(line).toHaveText(christopher);
    await endLinesUntil(page, async () => (await walk.getAttribute("data-playing")) === null);
    await expect(ask.getByRole("button", { name: "Christopher St" })).toHaveAttribute("aria-pressed", "true");
    expect((await saidLines(page)).filter((t) => t.startsWith("Getting off at Houston"))).toHaveLength(1);
    // The overview was said once only.
    expect((await saidLines(page)).filter((t) => /^Downtown 2 trains skip/.test(t))).toHaveLength(1);
    await expectLayout(page);
    // The MTA's own words sit behind (i); Back returns to the line and its notices.
    await walk.getByRole("button", { name: "The MTA's words" }).click();
    await expect(walk.getByTestId("notice-mta")).toContainText("transfer to an uptown 1");
    await expectLayout(page);
    await sheet.getByTestId("sheet-back").click();
    await expect(page.getByTestId("notice-sheet")).toHaveCount(0);
    await expect(panel).toBeVisible();
  });
}

// Owner, 2026-11-29, on the live "Downtown 1 skips 125 St" (alert 35124, all times until 1st Quarter 2027): its walk read
// the note's December weekends, which have nothing to do with today. Those weekends are their own notice (35318).
for (const size of SIZES) {
test(`a notice's walk says only today's change, not the dates in its note, at ${size.width}×${size.height}`, async ({ page }) => {
  await page.setViewportSize({ width: size.width, height: size.height });
  await silentVoice(page, "none");
  const body = JSON.parse(liveNow()) as { alerts: { alerts: unknown[] } };
  body.alerts.alerts.push({
    id: "lmm:planned_work:e2e-35124", kind: "planned", type: "Planned - Stops Skipped", reroute: true, agency: "MTASBWY", routes: ["1"], stops: ["116S"],
    text: "Downtown [1] skips 125 St", period: "All times, until 1st Quarter 2027",
    description: "Use nearby 137 St-City College or 116 St-Columbia University stations.\n\nAdditional travel alternatives:\nFor service to this station, take the [1] 116 St-Columbia University and transfer to an uptown train.\n\nFor service from this station, take an uptown [1] 168 St-Washington Hts and transfer to a downtown train.\n\nNote: Downtown [1] skips 125 St, 116 St-Columbia University, Cathedral Pkwy (110 St) and 103 St, Dec 4 - 7, Dec 11 - 14, and Dec 18 - 21, Fri 11:45 PM to Mon 5:00 AM.\n\nWhat's happening?\nWe're making station improvements",
    changes: [{ alertId: "lmm:planned_work:e2e-35124", route: "1", kind: "skip", names: ["125 St"], toward: "Downtown", notice: "Skipped Downtown-bound" }], skipNames: ["125 St"],
  });
  const { sheet } = await openNotice(page, body, "1", "skips 125 St");
  const walk = sheet.getByTestId("notice-walk");
  await expect(walk.getByTestId("notice-say")).toHaveText(/^Downtown 1 trains skip 125 Street\. Uptown 1 trains still stop there\./);
  // One stop (owner, 2026-11-29): after the overview its chip plays by itself, with no question, and the walk ends.
  const ask = walk.getByTestId("notice-ask");
  // Its chip is up from the first second (owner, 2026-11-29), named by the stop alone.
  await expect(ask.getByRole("button")).toHaveText(["125 St"], { timeout: slow(15_000) });
  await expect(ask.getByRole("button", { name: "125 St" })).toHaveAttribute("aria-pressed", "true", { timeout: slow(20_000) });
  await expect(walk).not.toHaveAttribute("data-playing", "true", { timeout: slow(30_000) });
  await expect(walk.getByTestId("notice-say")).toHaveText("Or walk to 137 Street-City College, about 10 minutes away, or to 116 Street-Columbia University, about 12 minutes away.");
  // The overview was today's skip and when: nothing about December, or the note's other stops.
  const said = (await saidLines(page)).join(" ");
  expect(said).toMatch(/^Downtown 1 trains skip 125th Street\./);
  expect(said).not.toMatch(/December|Cathedral Parkway|103rd Street/);
  // The nearby stations come after why: with the stop's own part, as a walk with its time (owner, 2026-11-29).
  expect(said).not.toMatch(/Use 137th Street, City College or 116th Street, Columbia University instead\./);
  // It played today's skipped stop: getting off, then getting on, the line's number kept apart from the count.
  expect(said).toContain("Getting off at 125th Street: your train won't stop there.");
  expect(said).toContain("Take an uptown 1 train one stop back, to 125th Street.");
  expect(said).toContain("Getting on at 125th Street toward downtown:");
  expect(said).not.toMatch(/Where are you going\?|Anywhere else\?/);
  expect((await saidLines(page)).filter((t) => /^Downtown 1 trains skip 125th Street\./.test(t))).toHaveLength(1);
  await expect(page.getByTestId("notice-sheet")).toBeVisible();
  await expectLayout(page);
  // A tap plays it again, alone, then stops.
  await ask.getByRole("button", { name: "125 St" }).click();
  await expect(walk.getByTestId("notice-say")).toHaveText("Getting off at 125 Street: your train won't stop there. Stay on to the next stop, 116 Street-Columbia University.");
  await expect(walk).not.toHaveAttribute("data-playing", "true", { timeout: slow(20_000) });
  await expect(page.getByRole("region", { name: "Trip preview" })).toHaveCount(0);
  await expectLayout(page);
});
}

// Owner, 2026-11-29, on the 4's Bronx shuttle notice (alert 36214): follow the MTA's plan. The shuttle runs only from
// Bedford Park Blvd on the D to Woodlawn; between 161 St and Bedford Park Blvd-Lehman College, use the D.
for (const size of SIZES) {
  test(`the 4's shuttle notice follows the MTA's plan, at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await silentVoice(page, "none");
    const body = JSON.parse(liveNow()) as { alerts: { alerts: unknown[] } };
    body.alerts.alerts.push({
      id: "lmm:planned_work:e2e-36214", kind: "planned", type: "Planned - Part Suspended", reroute: true, agency: "MTASBWY", routes: ["4"], stops: ["413", "412", "411", "410", "409", "408", "407", "406", "405", "402", "401"],
      text: "In the Bronx, no [4] service between 161 St-Yankee Stadium and Woodlawn", period: "Dec 4 - 7 and Dec 11 - 14, Fri 9:30 PM to Mon 5:00 AM",
      description: DESC_36214,
      changes: [{ alertId: "lmm:planned_work:e2e-36214", route: "4", kind: "suspended", names: ["161 St-Yankee Stadium", "Woodlawn"], notice: "No trains" }],
      alternatives: [
        { stop: "401", notes: "[shuttle bus icon] Jerome Av at Bainbridge Av" },
        { stop: "402", notes: "[shuttle bus icon] Jerome Av at Mosholu Pkwy" },
        { stop: "405", notes: "[shuttle bus icon] Bedford Park Blvd at Jerome Av" },
        { stop: "D03", notes: "[accessibility icon] | [D]\n[shuttle bus icon] Grand Concourse at Bedford Pk Blvd" },
      ],
    });
    const { sheet } = await openNotice(page, body, "4", "no 4 service");
    const walk = sheet.getByTestId("notice-walk");
    // After the overview the chips come up with no question, and the first plays by itself.
    const ask = walk.getByTestId("notice-ask");
    await expect(ask.getByRole("button", { name: "167 St" })).toHaveAttribute("aria-pressed", "true", { timeout: slow(20_000) });
    await expect(walk).not.toHaveAttribute("data-ask", "true");
    const said = (await saidLines(page)).join(" ");
    expect(said).toContain("Free shuttle buses run only between Bedford Park Boulevard and Woodlawn");
    expect(said).toContain("use the nearby D stations instead");
    // Eleven chips: one row that swipes, so the sheet stays short.
    await expect(ask.getByRole("button")).toHaveCount(11);
    await expect(ask.getByRole("button").first()).toHaveText("167 St");
    await expectLayout(page);
    // Woodlawn, tapped: the D to Bedford Park Blvd, then the shuttle from the MTA's corner there, and only that.
    await ask.getByRole("button", { name: "Woodlawn" }).click();
    await expect(walk.getByTestId("notice-say")).toHaveText("Getting off at Woodlawn: ride the 4 to 161 Street-Yankee Stadium, the last stop.");
    const before = (await saidLines(page)).length;
    await expect(walk).not.toHaveAttribute("data-playing", "true", { timeout: slow(30_000) });
    const after = (await saidLines(page)).slice(before - 1).join(" ");
    expect(after).toContain("Take the free shuttle bus from Grand Concourse at Bedford Park Boulevard.");
    // Getting off at Woodlawn rides the shuttle from Bedford Park Blvd; only getting on there boards at Bainbridge Av.
    const off = after.split("Getting on at Woodlawn")[0];
    expect(off).not.toMatch(/shuttle bus from Jerome Avenue at Bainbridge Avenue|170th Street/);
    expect(after).toContain("Getting on at Woodlawn: take the free shuttle bus from Jerome Avenue at Bainbridge Avenue.");
    await expect(ask.getByRole("button", { name: "Woodlawn" })).toHaveAttribute("aria-pressed", "true");
    // A shuttle chip leaves the station, but it stays on this map: no trip player, played or tapped.
    await expect(page.getByRole("region", { name: "Trip preview" })).toHaveCount(0);
    await expectLayout(page);
  });
}

// Owner, 2026-11-28, on "Downtown 1 skips 125 St": the map showed the whole stretch at once. As in the approved
// preview (docs/design/notice-walks-preview.html), each step flies to the stations it names while it is said,
// clear of the panel.
async function openFlyWalk(page: import("@playwright/test").Page, id: string) {
  await silentVoice(page, "all");
  const { sheet } = await openNotice(page, skipFeed(id, ""), "2", "skips");
  const walk = sheet.getByTestId("notice-walk");
  // The walk's chunk loads with the first notice opened.
  await expect(walk).toHaveAttribute("data-step", "0", { timeout: slow(15_000) });
  const cam = () => page.evaluate(() => {
    const m = (window as unknown as { __map: { getCenter(): { lng: number; lat: number }; getZoom(): number; isMoving(): boolean } }).__map;
    return { lon: m.getCenter().lng, lat: m.getCenter().lat, zoom: m.getZoom(), moving: m.isMoving() };
  });
  // Give a step's camera move a moment to start, then wait for it to land.
  const still = async () => { await page.waitForTimeout(250); await expect.poll(async () => (await cam()).moving, { timeout: slow(10_000) }).toBe(false); return cam(); };
  const stationAt = (sid: string) => page.evaluate(async (x) => {
    const sys = (await (await fetch("/transit/subway.json")).json()) as { stations: { features: Array<{ properties: { id: string }; geometry: { coordinates: [number, number] } }> } };
    return sys.stations.features.find((f) => f.properties.id === x)!.geometry.coordinates;
  }, sid);
  const next = async () => {
    const from = await walk.getAttribute("data-step");
    await endLinesUntil(page, async () => (await walk.getAttribute("data-step")) !== from);
  };
  // The overview (the skip) ends, and Christopher St, the first stop, plays its steps by itself.
  const pick = async () => {
    await endLinesUntil(page, async () => /^Getting off at Christopher/.test((await walk.getByTestId("notice-say").textContent()) ?? ""));
  };
  return { walk, cam, still, stationAt, next, pick };
}

for (const size of SIZES) {
  test(`a skip walk flies to each step's stations, then back out, at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    const { walk, still, stationAt, next, pick } = await openFlyWalk(page, "lmm:planned_work:e2e-fly");
    const christopher = await stationAt("133"), canal = await stationAt("135");
    // Step one: the stretch, both skipped stations and the stops either side, clear of the panel.
    const lead = await still();
    await expectLayout(page, { focus: christopher });
    // Getting off at Christopher St: ride past to Canal St, framed from the stop before to Canal St, as in the preview.
    await pick();
    await expect(walk.getByTestId("notice-say")).toHaveText(/^Getting off at Christopher Street-Stonewall: .* Stay on to the next stop, Canal Street\.$/);
    await still();
    await expectLayout(page, { focus: christopher });
    await expectLayout(page, { focus: canal });
    // Cross at Canal St: the camera flies in to Canal St and Christopher St alone, still clear of the panel.
    await next();
    const cross = await still();
    expect(cross.zoom).toBeGreaterThan(lead.zoom + 0.05);
    await expectLayout(page, { focus: canal });
    await expectLayout(page, { focus: christopher });
    await next();
    await still();
    await expectLayout(page, { focus: christopher });
    // Then Houston St by itself, and the camera flies to it.
    const houston = await stationAt("134");
    await endLinesUntil(page, async () => /^Getting off at Houston/.test((await walk.getByTestId("notice-say").textContent()) ?? ""));
    await still();
    await expectLayout(page, { focus: houston });
  });
}

test("with reduced motion, a skip walk's camera jumps to each step instead of flying", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 375, height: 667 });
  const { walk, cam, still, next, pick } = await openFlyWalk(page, "lmm:planned_work:e2e-jump");
  await still();
  await pick();
  const ride = await still();
  await next();
  await expect(walk.getByTestId("notice-say")).toHaveText(/^At Canal Street|platform/);
  // No flight: within a moment of the step changing, the camera has landed and is still.
  await expect.poll(async () => { const c = await cam(); return !c.moving && Math.hypot(c.lon - ride.lon, c.lat - ride.lat) + Math.abs(c.zoom - ride.zoom) > 0.0005; }, { timeout: slow(1_500), intervals: [50] }).toBe(true);
});

// Owner, 2026-11-14: a notice about arrival times said only "What's happening? Technical issue" and the dates,
// "it doesn't say the other part, what train is it, what's affected". The walk says all of it (#198). It has no
// stop to ask about, so its overview is the whole walk.
for (const size of SIZES) {
  test(`a notice with nothing to ask says which train, then when, at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await silentVoice(page, "none");
    const body = JSON.parse(liveNow()) as { alerts: { alerts: unknown[] } };
    body.alerts.alerts.push({
      id: "lmm:planned_work:e2e-info", kind: "notice", type: "Information Outage", reroute: false, agency: "MTASBWY", routes: ["2"], stops: ["127", "128"],
      text: "Downtown [2] trains are stopping at Times Sq-42 St and 34 St-Penn Station, but real-time arrival information may be unavailable",
      description: "What's happening?\nTechnical issue", period: "Nov 14 - 16, Sat 12:01 AM to Mon 5:00 AM", changes: [], skipNames: [],
    });
    const { sheet } = await openNotice(page, body, "2", "real-time arrival");
    const walk = sheet.getByTestId("notice-walk");
    // Said aloud, numbered streets are ordinals and a name's parts get a pause (owner, 2026-11-27); no "Why" step.
    const packed = (t: string[]) => t.join("").replace(/\s+/g, "");
    const spoken = [
      "Downtown 2 trains are stopping at Times Square, 42nd Street and 34th Street, Penn Station, but real-time arrival information may be unavailable.",
      "When: November 14 to 16, Saturday 12:01 AM to Monday 5:00 AM.",
    ];
    await expect.poll(async () => packed(await saidLines(page)), { timeout: slow(10_000) }).toBe(packed(spoken));
    await expect(walk).not.toHaveAttribute("data-playing", "true", { timeout: slow(10_000) });
    await expect(walk.getByTestId("notice-say")).toHaveText("When: November 14 to 16, Saturday 12:01 AM to Monday 5:00 AM.");
    await expect(walk.getByTestId("notice-ask")).toHaveCount(0);
    // Trains still stop there: the map marks no station as skipped.
    await expect.poll(() => page.evaluate(async () => {
      const src = (window as unknown as { __map?: { getSource: (id: string) => { getData: () => Promise<{ features?: unknown[] }> } | undefined } }).__map?.getSource("transit-alert-skipped");
      return src ? ((await src.getData()).features ?? []).length : -1;
    })).toBe(0);
    await walk.getByRole("button", { name: "Previous step" }).click();
    await expect(walk.getByTestId("notice-say")).toHaveText(/^Downtown 2 trains are stopping at Times Square-42 Street/);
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

// Owner, 2026-11-08: "guide me on whats going on where to take shuttle bus etc", and the map follows the voice.
for (const size of SIZES) {
  test(`a shuttle notice guides to the bus corner and the map follows at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    // The voice holds on the line that names the first bus corner ("7 Avenue at 42 Street", said "7th Avenue at 42nd Street").
    await silentVoice(page, "at 42(?:nd)? Street");
    const body = JSON.parse(liveNow()) as { alerts: { alerts: unknown[] } };
    body.alerts.alerts.push(shuttleAlert());
    const { sheet } = await openNotice(page, body, "2", "No 2");
    const walk = sheet.getByTestId("notice-walk");
    const line = walk.getByTestId("notice-say");
    // The overview, then the chips with no question: going to 34 St-Penn Station, tapped, takes the train, then the bus.
    const chip34 = walk.getByTestId("notice-ask").getByRole("button", { name: "34 St", exact: true });
    // The chips are up from the first second (owner, 2026-11-29); the overview is said first all the same.
    await expect(chip34).toBeVisible({ timeout: slow(15_000) });
    await expect.poll(() => saidLines(page), { timeout: slow(15_000) }).toEqual(expect.arrayContaining([expect.stringMatching(/^No 2 trains between Times Square, 42nd Street and 14th Street/)]));
    await chip34.click();
    await expect(line).toHaveText("Take the free shuttle bus from 7 Avenue at 42 Street.", { timeout: slow(10_000) });
    // The map marks that corner at Times Sq-42 St (the walk's own shuttle stop).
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
    // Tapped, it plays only 34 St and stops there, and the bus stops stay on the map.
    await endLinesUntil(page, async () => (await walk.getAttribute("data-playing")) === null);
    await expect(chip34).toHaveAttribute("aria-pressed", "true");
    expect(await saidLines(page)).not.toContain("Anywhere else?");
    expect(await source("transit-shuttle-stops")).toHaveLength(6);
    await expectLayout(page);
  });
}

test("a notice is guided in the rider's language", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.addInitScript(() => localStorage.setItem("nma.lang", "es"));
  await silentVoice(page, "all");
  const body = JSON.parse(liveNow()) as { alerts: { alerts: unknown[] } };
  body.alerts.alerts.push(shuttleAlert());
  // The model's part, stood in for: every line comes back marked, names untouched.
  const { sheet } = await openNotice(page, body, "2", "No 2", () => page.route("**/api/agent/translate", async (r) => {
    const { lines } = r.request().postDataJSON() as { lines: string[] };
    await r.fulfill({ contentType: "application/json", body: JSON.stringify({ lines: lines.map((l) => `ES ${l}`) }) });
  }));
  const walk = sheet.getByTestId("notice-walk");
  await expect(walk.getByTestId("notice-say")).toHaveText("ES No 2 trains between Times Square-42 Street and 14 Street. Free shuttle buses run instead. If your trip stays off that stretch, nothing changes for you.");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __said: Array<{ text: string; lang: string }> }).__said[0] ?? null)).toMatchObject({ text: expect.stringMatching(/^ES No 2/), lang: expect.stringMatching(/^es/) });
  // Each stop's steps are translated; a station's name on its chip stays as it is.
  const chip = walk.getByTestId("notice-ask").getByRole("button", { name: "34 St", exact: true });
  await endLinesUntil(page, async () => chip.isVisible());
  await expect(walk.getByTestId("notice-say")).toHaveText(/^ES /);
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

for (const size of SIZES.filter((x) => x.width === 390 || x.width === 1280)) {
  test(`an open skip notice animates its train along the track while keeping the layout at ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await silentVoice(page, "all");
    const { sheet } = await openNotice(page, skipFeed(), "2", "skips");
    await expect(sheet.getByTestId("notice-walk")).toBeVisible();
    await expectLayout(page);

    const trainCoord = () => page.evaluate(async () => {
      const m = (window as unknown as { __map?: { getSource: (id: string) => { getData?: () => Promise<{ features?: Array<{ geometry?: { coordinates?: [number, number] } }> }> } | undefined } }).__map;
      const data = await m?.getSource("notice-train")?.getData?.();
      return data?.features?.[0]?.geometry?.coordinates ?? null;
    });

    await expect.poll(async () => (await trainCoord()) !== null, { timeout: slow(10_000) }).toBe(true);
    const first = (await trainCoord())!;
    await expect.poll(async () => {
      const next = await trainCoord();
      return next ? Math.hypot(next[0] - first[0], next[1] - first[1]) : 0;
    }, { timeout: slow(5_000) }).toBeGreaterThan(1e-4);
  });
}

test("notice camera follows the train and can show all stops in a split window", async ({ page }) => {
  test.setTimeout(65_000);
  await page.setViewportSize({ width: 879, height: 688 });
  await silentVoice(page, "all");
  const { aSkip } = JSON.parse(readFileSync(new URL("../src/features/transit/alertDiagram.fixtures.json", import.meta.url), "utf8")) as { aSkip: object };
  const body = JSON.parse(liveNow()) as { at: number; alerts: { alerts: unknown[] } };
  body.alerts.alerts = [{ ...aSkip, start: body.at - 3600, end: body.at + 21600 }];
  const { sheet } = await openNotice(page, body, "A", /72 St|skips/i);
  const camera = () => page.evaluate(() => {
    const map = (window as unknown as { __map: { getZoom(): number; getCenter(): { lat: number } } }).__map;
    return { zoom: map.getZoom(), lat: map.getCenter().lat };
  });
  await endLinesUntil(page, () => page.getByTestId("notice-passage").isVisible());
  await expect.poll(async () => (await camera()).zoom).toBeGreaterThan(14);
  const first = await camera();
  await expect.poll(async () => (await camera()).lat - first.lat, { timeout: 8500 }).toBeGreaterThan(.003);
  await expectLayout(page);
  await sheet.getByRole("button", { name: "All stops" }).click();
  await expect.poll(async () => (await camera()).zoom).toBeLessThan(13);
  await sheet.getByRole("button", { name: "Follow train" }).click();
  await expect.poll(async () => (await camera()).zoom).toBeGreaterThan(14);
});
