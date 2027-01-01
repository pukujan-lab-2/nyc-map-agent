import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { expectLayout, SIZES } from "./layout";
import { mockNetwork } from "./mocks";
import { slow } from "./slow";

/** The trip card shows only where to, where you are and the bar; the rest opens from "Trip details". */
async function tripDetails(page: import("@playwright/test").Page) {
  const b = page.getByRole("button", { name: "Trip details", exact: true });
  // Before Preview the routes, steps and the rest are already in view (owner, 2026-11-29).
  await page.getByRole("region", { name: "Trip preview" }).waitFor();
  if (!(await b.count())) return;
  if ((await b.getAttribute("aria-expanded")) === "false") await b.click();
}

/**
 * Every main screen meets the layout bar in e2e/layout.ts at every size in
 * SIZES: nothing off the side, no tap target under 24 px, nothing covering a
 * control, and the map's focus clear of every panel. A new screen adds a case here.
 */
const trip = JSON.parse(readFileSync(new URL("./fixtures/agent-trip.json", import.meta.url), "utf8")) as Record<string, unknown>;
const stream = (events: unknown[]) => events.map((e) => JSON.stringify(e)).join("\n") + "\n";
const RESTROOM = { name: "Bryant Park", lon: -73.9832, lat: 40.7536, distanceM: 420, hours: "8am-8pm" };


/** Riders' restrooms near Fulton St: a café (closest), a free public one 1 to 3 minutes further, a deli, and a closed park. */
const HERE = { latitude: 40.7105, longitude: -74.009 };
const OPEN_UNTIL = { status: "open", until: new Date(Date.now() + 3 * 3_600_000).toISOString(), opensAt: null, reason: null };
const CLOSED = { status: "closed", until: null, opensAt: "2099-01-01T13:00:00.000Z", reason: null };
const restroomFeature = (id: string, name: string, lon: number, lat: number, open: unknown, extra: Record<string, unknown> = {}) => ({
  type: "Feature", id, geometry: { type: "Point", coordinates: [lon, lat] },
  properties: { id, name, source: "nyc-open-data", asOf: null, status: "Operational", hours: "7am-10pm", accessibility: null, operator: null, location_type: null, fee: false, changingTable: null, unisex: null, osmId: null, osmUrl: null, filledFromOsm: [], fetchedAt: null, open, ...extra },
});
const CAFE = { id: "osm:node/101", lon: -74.0094, lat: 40.7108 };
const FULTON = { lon: -74.0079, lat: 40.7116 };

/** The restroom routes answered from the fixtures above, and the router refused so walking times are estimated. */
async function mockRestrooms(page: Page) {
  await page.route("**/api/restrooms", (r) => r.fulfill({ json: { type: "FeatureCollection", sources: [], features: [
    restroomFeature("nyc:Fulton Center", "Fulton Center", FULTON.lon, FULTON.lat, OPEN_UNTIL),
    restroomFeature("nyc:Battery Park", "Battery Park", -74.0135, 40.7065, CLOSED),
  ] } }));
  await page.route("**/api/v1/place-toilets", (r) => r.fulfill({ json: { type: "FeatureCollection", features: [
    { type: "Feature", id: CAFE.id, geometry: { type: "Point", coordinates: [CAFE.lon, CAFE.lat] }, properties: { id: CAFE.id, name: "Dey St Café", kind: "cafe", access: "customers", accessTagged: false, wheelchair: null, changingTable: null, fee: null, source: "openstreetmap", url: "https://www.openstreetmap.org/node/101", openingHours: "Mo-Su 07:00-19:00", phone: "+1 212 555 0100", website: "https://deystcafe.example", address: "10 Dey St", brandWikidata: null, checkDate: null, fetchedAt: null, open: OPEN_UNTIL, google: { placeId: "ChIJdeyst", hours: null, fetchedAt: new Date().toISOString() } } },
    { type: "Feature", id: "osm:node/102", geometry: { type: "Point", coordinates: [-74.0068, 40.7098] }, properties: { id: "osm:node/102", name: "Pearl St Deli", kind: "restaurant", access: "customers", accessTagged: false, wheelchair: null, changingTable: null, fee: null, source: "openstreetmap", url: "https://www.openstreetmap.org/node/102", openingHours: "24/7", phone: null, website: null, address: null, brandWikidata: null, checkDate: null, fetchedAt: null, open: { status: "open", until: null, opensAt: null, reason: null } } },
  ] } }));
  // Google's photo of the café (the server's Places lookup), and the image itself.
  await page.route("**/api/v1/place-toilets/photo**", (r) => r.fulfill({ json: { url: "https://lh3.googleusercontent.com/p/dey-st-cafe", author: "Ana", authorUrl: null, source: "google" } }));
  await page.route("https://lh3.googleusercontent.com/**", (r) => r.fulfill({ contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") }));
  await page.route("**/api/v1/restroom-answers**", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 204 }) : r.fulfill({ json: { answers: { "nyc:Fulton Center": { confirmedAt: new Date(Date.now() - 2.5 * 86_400_000).toISOString(), free: true, recentNo: 0, warn: false, problem: null } } } })));
}

/** The camera has finished framing you and the picked restroom (a slow runner is still mid-flight after a second). */
async function mapSettled(page: Page) {
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !(window as unknown as { __map?: { isMoving(): boolean } }).__map?.isMoving(), null, { timeout: 15_000 });
}

/**
 * Queens Center, as the owner found it on 2026-11-28: three stores and a
 * playground, none with hours we know (#249).
 */
const QUEENS = { latitude: 40.7343, longitude: -73.8702 };
const NO_HOURS = { status: "unknown", until: null, opensAt: null, reason: "missing" };
async function mockQueensCenter(page: Page) {
  const store = (id: string, name: string, lon: number, lat: number) => ({
    type: "Feature", id, geometry: { type: "Point", coordinates: [lon, lat] },
    properties: { id, name, kind: "shop", access: "customers", accessTagged: false, wheelchair: null, changingTable: null, fee: null, source: "openstreetmap", url: "https://www.openstreetmap.org/", openingHours: null, phone: null, website: null, address: null, brandWikidata: null, checkDate: null, fetchedAt: null, hoursSource: null, google: null, open: NO_HOURS },
  });
  await page.route("**/api/restrooms", (r) => r.fulfill({ json: { type: "FeatureCollection", sources: [], features: [
    restroomFeature("nyc:Newtown Playground", "Newtown Playground", -73.8745, 40.7362, { ...NO_HOURS, reason: "unclear" }, { hours: "8am-4pm, Open later seasonally" }),
  ] } }));
  await page.route("**/api/v1/place-toilets", (r) => r.fulfill({ json: { type: "FeatureCollection", features: [
    store("osm:way/280494567", "Queens Center", -73.8695786, 40.7346304),
    store("osm:way/664473521", "JCPenney", -73.8677833, 40.7349517),
    store("osm:way/664473522", "Macy's", -73.8713563, 40.7345818),
  ] } }));
  await page.route("**/api/v1/restroom-answers**", (r) => r.fulfill({ json: { answers: {} } }));
}

/**
 * Staten Island Mall, which OpenStreetMap maps floor by floor: a public
 * restroom on Level 2 by the food court, in a two-floor building (#249).
 */
const SI_MALL: Array<[number, number]> = [[-74.168, 40.579], [-74.162, 40.579], [-74.162, 40.584], [-74.168, 40.584], [-74.168, 40.579]];
const SI_RESTROOM = { lon: -74.16579, lat: 40.58086 };
const SI_OUTSIDE = { latitude: 40.5775, longitude: -74.169 };
const SI_INSIDE = { latitude: 40.58, longitude: -74.167 };
/** Two floors of rooms, OpenStreetMap's shape for a mall it maps room by room. */
const room = (level: number, x: number, toilets = false) => ({
  type: "Feature", geometry: { type: "Polygon", coordinates: [[[x, 40.5805], [x + 0.0004, 40.5805], [x + 0.0004, 40.5812], [x, 40.5812], [x, 40.5805]]] },
  properties: { kind: "room", level, name: toilets ? "Restrooms" : null, toilets },
});
const SI_PLAN = { type: "FeatureCollection", building: { id: "osm:way/246241924", name: null }, levels: [0, 1], fetchedAt: null,
  features: [0, 1].flatMap((level) => [-74.1672, -74.1666, -74.1660].map((x, i) => room(level, x, level === 1 && i === 1))) };
async function mockStatenIslandMall(page: Page, plan = false) {
  const floor = { level: 1, label: "Level 2", inside: "Staten Island Mall", near: "the food court", building: { id: "osm:way/246241924", name: "Staten Island Mall", levels: [0, 1], outline: SI_MALL, plan } };
  await page.route("**/api/v1/indoor-plan**", (r) => (plan ? r.fulfill({ json: SI_PLAN }) : r.fulfill({ status: 404, json: { error: "no_plan" } })));
  await page.route("**/api/restrooms", (r) => r.fulfill({ json: { type: "FeatureCollection", sources: [], features: [
    restroomFeature("osm:way/904169921", "Public toilet", SI_RESTROOM.lon, SI_RESTROOM.lat, OPEN_UNTIL, { source: "openstreetmap", floor }),
  ] } }));
  await page.route("**/api/v1/place-toilets", (r) => r.fulfill({ json: { type: "FeatureCollection", features: [] } }));
  await page.route("**/api/v1/restroom-answers**", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 204 }) : r.fulfill({ json: { answers: {} } })));
}

const RIGHT_HERE_USER = { latitude: 40.7570, longitude: -73.9875 };
const RIGHT_HERE_SPOT = { lon: -73.98744, lat: 40.75706 };
async function mockRightHere(page: Page) {
  await page.route("**/api/restrooms", (r) => r.fulfill({ json: { type: "FeatureCollection", sources: [], features: [
    restroomFeature("nyc:Alpha Farther", "Alpha Park", -73.9866, 40.7570, OPEN_UNTIL),
  ] } }));
  await page.route("**/api/v1/place-toilets", (r) => r.fulfill({ json: { type: "FeatureCollection", features: [
    { type: "Feature", id: "osm:node/909", geometry: { type: "Point", coordinates: [RIGHT_HERE_SPOT.lon, RIGHT_HERE_SPOT.lat] }, properties: { id: "osm:node/909", name: "Zed Cafe", kind: "cafe", access: "customers", accessTagged: false, wheelchair: null, changingTable: null, fee: null, source: "openstreetmap", url: "https://www.openstreetmap.org/node/909", openingHours: "24/7", phone: null, website: null, address: "1501 Broadway", brandWikidata: null, checkDate: null, fetchedAt: null, open: OPEN_UNTIL } },
  ] } }));
  await page.route("**/api/v1/place-toilets/photo**", (r) => r.fulfill({ json: { url: null } }));
  await page.route("**/api/v1/restroom-answers**", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 204 }) : r.fulfill({ json: { answers: {} } })));
}

const PLACES = { fulton: HERE, queens: QUEENS, "mall-outside": SI_OUTSIDE, "mall-inside": SI_INSIDE, "mall-plan": SI_OUTSIDE, "right-here": RIGHT_HERE_USER } as const;

/** Taps a restroom row (the first, or the one with this name) to open its card. */
async function openRestroomCard(page: Page, name?: string) {
  const rows = page.getByTestId("restroom-row");
  const row = name ? rows.filter({ hasText: name }) : rows.first();
  await row.getByRole("button").first().click();
  await expect(page.getByTestId("restroom-place")).toBeVisible();
}

/** Home with your location shared near Fulton St (or at one of the malls above), then the Restroom button. */
/**
 * The lowest contrast of any text inside the test id's element against the sheet behind it, that sheet laid over
 * white (the palest map). WCAG's formula; the sheet is the nearest ancestor with a background colour.
 */
async function lowestContrast(page: Page, testId: string): Promise<number> {
  return page.getByTestId(testId).evaluate((root) => {
    const rgba = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const c = [r, g, b].map((v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    let lowest = 21;
    for (const el of root.querySelectorAll<HTMLElement>("span, p, b, h2, h3")) {
      if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())) continue;
      if (el.closest("button[class*='rounded-full'], [data-overlap-ok]")) continue;
      let bg: number[] = [255, 255, 255];
      const layers: number[][] = [];
      for (let up: HTMLElement | null = el; up; up = up.parentElement) {
        const c = rgba(getComputedStyle(up).backgroundColor);
        if (c.length >= 3 && (c[3] ?? 1) > 0) layers.unshift(c);
        if (c.length >= 3 && (c[3] ?? 1) >= 1) break;
      }
      for (const [r, g, b, a = 1] of layers) bg = [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)];
      const [r, g, b, a = 1] = rgba(getComputedStyle(el).color);
      const fg = [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)];
      const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x);
      lowest = Math.min(lowest, (hi + 0.05) / (lo + 0.05));
    }
    return lowest;
  });
}

async function openRestroomPick(page: Page, at: keyof typeof PLACES = "fulton") {
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ ...PLACES[at], accuracy: 8 });
  await mockNetwork(page);
  if (at === "queens") await mockQueensCenter(page);
  else if (at === "right-here") await mockRightHere(page);
  else if (at.startsWith("mall")) await mockStatenIslandMall(page, at === "mall-plan");
  else await mockRestrooms(page);
  await page.goto("/");
  await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible();
  await page.getByRole("button", { name: "Restroom", exact: true }).click();
  await expect(page.getByTestId("restroom-pick")).toBeVisible({ timeout: 15_000 });
}

async function ask(page: Page, text: string) {
  await page.getByLabel("Ask the assistant").fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}

/** The You card from the chat bar's person button. */
async function openYou(page: Page) {
  await page.getByTestId("me-button").click();
  const card = page.getByTestId("settings-sheet");
  await expect(card.getByTestId("you-card")).toBeVisible();
  return card;
}

/** A phone's sheet pulled all the way up, as a rider would; from 640 px the card has no grip. */
async function pullUp(card: ReturnType<Page["getByTestId"]>) {
  if (card.page().viewportSize()!.width < 640) await card.getByTestId("sheet-grip").click();
}

/** The You card's Settings view, pulled all the way up so every row is clear of the header. */
async function openSettings(page: Page) {
  const card = await openYou(page);
  await card.getByTestId("you-settings").click();
  await pullUp(card);
  return card.getByTestId("settings-panel");
}

/** The app with the network mocked; `answer` is what the agent says (registered after the mocks, so it wins). */
async function open(page: Page, answer: unknown[] = [], routes?: (page: Page) => Promise<void>) {
  await mockNetwork(page);
  // Added after the mocks, so they win over the catch-all.
  await routes?.(page);
  if (answer.length) await page.route("**/api/agent", (r) => r.fulfill({ contentType: "application/x-ndjson", body: stream([...answer, { type: "done" }]) }));
  await page.goto("/");
  await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible();
}


// The 2 line, live (captured from /api/transit-live, trimmed), with a downtown skip at Christopher St and Houston St.
const LIVE_2 = JSON.parse(readFileSync(new URL("./fixtures/transit-live-2-line.json", import.meta.url), "utf8")) as {
  at: number; systems: { subway: { at: number; trips: Array<{ stops: Array<[string, number]>; vt: number }> } }; alerts: { at: number; alerts: unknown[] };
};
function liveWithSkip(): string {
  const now = Math.floor(Date.now() / 1000);
  const shift = now - Math.min(...LIVE_2.systems.subway.trips.map((t) => t.vt));
  const d = structuredClone(LIVE_2);
  d.at = d.systems.subway.at = d.alerts.at = now;
  for (const t of d.systems.subway.trips) { t.vt += shift; t.stops = t.stops.map(([s, at]) => [s, at + shift]); }
  const names = ["Christopher St-Stonewall", "Houston St"];
  d.alerts.alerts.push({
    id: "lmm:planned_work:layout", kind: "planned", type: "Planned - Stops Skipped", reroute: true, agency: "MTASBWY", routes: ["2"], stops: ["133S", "134S"],
    text: "In Manhattan, downtown [2] skips Christopher St-Stonewall and Houston St",
    description: "For service to these stations, take the [2] to Canal St and transfer to an uptown [1].\n\nFor service from these stations, take the [2] to 14 St and transfer to a downtown [1].",
    period: "Nov 28 - 30, Sat 12:01 AM to Mon 5:00 AM",
    changes: [{ alertId: "lmm:planned_work:layout", route: "2", kind: "skip", names, toward: "Downtown", notice: "Skipped Downtown-bound" }], skipNames: names,
  });
  return JSON.stringify(d);
}
async function openWithSkip(page: Page) {
  await mockNetwork(page);
  await page.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: liveWithSkip() }));
  await page.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
  await page.goto("/");
  await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible();
}

for (const size of SIZES) {
  test.describe(`layout at ${size.name} ${size.width}×${size.height}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
    });

    test("map home at /app", async ({ page }) => {
      await mockNetwork(page);
      await page.goto("/app");
      await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible();
      await expect(page.getByTestId("agent-bar")).toBeVisible();
      await expectLayout(page);
    });

    // The idle map is only about getting around (owner, 2026-11-27): the top-right buttons, the
    // four tasks and the chat bar with its person button. Everything else waits in the You card.
    test("the idle map shows only getting-around controls", async ({ page }) => {
      await open(page);
      await expect(page.getByTestId("me-button")).toBeVisible();
      const tasks = page.getByTestId("home-tasks").getByRole("button");
      await expect(tasks).toHaveCount(4);
      // Tailwind v3 silently drops non-5% arbitrary opacities (/92, /88), turning dark-glass buttons transparent over light maps.
      const taskBg = await tasks.first().evaluate((el) => getComputedStyle(el).backgroundColor);
      const parseRgba = (c: string) => {
        const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        return m ? { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) } : null;
      };
      const parsedTask = parseRgba(taskBg);
      expect(parsedTask, `task button background ${taskBg}`).not.toBeNull();
      expect(parsedTask!.a).toBeGreaterThanOrEqual(0.85);
      expect(parsedTask!.r).toBeLessThan(40);
      if ((page.viewportSize()?.width ?? 0) >= 640) {
        const cardBg = await page.getByTestId("agent-card").evaluate((el) => getComputedStyle(el).backgroundColor);
        const parsedCard = parseRgba(cardBg);
        expect(parsedCard, `desktop agent card background ${cardBg}`).not.toBeNull();
        expect(parsedCard!.a).toBeGreaterThanOrEqual(0.85);
        expect(parsedCard!.r).toBeLessThan(40);
      }
      for (const gone of ["menu-row", "lang-chip", "open-recorder", "qr-button", "settings-chip", "right-now"]) await expect(page.getByTestId(gone)).toHaveCount(0);
      await expectLayout(page);
    });

    test("the You card", async ({ page }) => {
      await open(page);
      const card = await openYou(page);
      for (const id of ["you-settings", "you-language", "you-memory", "open-city-data", "open-presenter", "open-recorder", "open-tracker-health", "open-coming-soon", "qr-button", "open-info", "open-about"]) await expect(card.getByTestId(id)).toBeAttached();
      await expect(card.getByTestId("open-about")).toHaveAttribute("href", "/");
      await expectLayout(page);
      await card.getByTestId("you-memory").click();
      await expect(card.getByTestId("data-panel")).toBeVisible();
      await expectLayout(page);
      await card.getByTestId("you-back").click();
      await card.getByTestId("open-recorder").click();
      await expect(page).toHaveURL(/\/record$/);
    });

    test("city data", async ({ page }) => {
      await mockNetwork(page);
      await page.goto("/city-data");
      await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible();
      await expect(page.getByTestId("city-data-bar")).toBeVisible();
      await expectLayout(page);
      await page.getByTestId("city-data-back").click();
      await expect(page).toHaveURL(/\/app$/);
      await expect(page.getByTestId("me-button")).toBeVisible();
    });

    test("an old analytics link opens city data", async ({ page }) => {
      await mockNetwork(page);
      await page.goto("/?view=noise");
      await expect(page).toHaveURL(/\/city-data\?view=/);
    });

    test("home with local and express trains moving", async ({ page }) => {
      await open(page, [], async (p) => {
        await p.route("**/api/transit-live*", r => {
          const at = Math.floor(Date.now() / 1000);
          const trips = ["7", "7X"].map(route => ({
            route, id: route + "-queens", dir: 0, vt: at, st: 2, at: route === "7" ? "710N" : "707N",
            stops: route === "7" ? [["710N", at+20], ["709N", at+120]] : [["707N", at+130], ["702N", at+340]],
          }));
          return r.fulfill({ json: { at, systems: { subway: { at, trips } }, alerts: { at, alerts: [] } } });
        });
      });
      await expect(page.getByTestId("agent-bar")).toBeVisible();
      await page.evaluate(() => {
        const map = (window as unknown as { __map: import("maplibre-gl").Map }).__map;
        map.jumpTo({ center: [-73.89139, 40.74685], zoom: 14 });
      });
      await page.waitForFunction(async () => {
        const map = (window as unknown as { __map: import("maplibre-gl").Map }).__map;
        const source = map.getSource<import("maplibre-gl").GeoJSONSource>("transit-vehicles");
        const data = await source?.getData();
        return data?.type === "FeatureCollection" && ["7", "7X"].every(route =>
          data.features.some(f => f.properties?.route === route));
      }, undefined, { timeout: 12000 });
      await expectLayout(page);
      await page.evaluate(() => (window as unknown as { __openStation: (system: string, id: string, name: string) => void }).__openStation("subway", "710", "74 St-Broadway"));
      const arrivals = page.getByRole("list", { name: "Next arrivals" });
      await expect(arrivals.getByText("Flushing")).toBeInViewport();
      await expect(arrivals.getByText("1 min", { exact: true })).toBeInViewport({ ratio: 1 });
      await expectLayout(page);
    });

    test("a text answer", async ({ page }) => {
      await open(page, [{ type: "text", text: "Bryant Park has the nearest public restroom, about 6 minutes on foot." }]);
      await ask(page, "Nearest restroom?");
      await expect(page.getByTestId("answer-card")).toBeVisible();
      await expectLayout(page);
    });

    // Station shorthand is spelled out in the answer (#37): "Times Sq-42 St" reads "Times Square-42 Street".
    test("an answer spells out station names", async ({ page }) => {
      await open(page, [{ type: "text", text: "Take the 7 to Times Sq-42 St, then walk to Jackson Hts-Roosevelt Av." }]);
      await ask(page, "How do I get to Times Square?");
      await expect(page.getByText("Take the 7 to Times Square-42 Street, then walk to Jackson Heights-Roosevelt Avenue.")).toBeVisible();
      await expectLayout(page);
    });

    test("a restroom answer keeps the restroom in view", async ({ page }) => {
      await open(page, [
        { type: "text", text: "Bryant Park is the closest open restroom." },
        { type: "actions", actions: [{ kind: "showRestroom", id: "restroom:bp", label: "Show the nearest restroom", restroom: RESTROOM }] },
      ]);
      await ask(page, "Where is the nearest restroom?");
      await expect(page.getByText("Bryant Park is the closest open restroom.")).toBeVisible();
      await expectLayout(page, { focus: [RESTROOM.lon, RESTROOM.lat] });
    });

    // Restroom picks the closest open one; a business also offers the free public one when it is at most 5 minutes further (#249).
    test("the restroom pick", async ({ page }) => {
      await openRestroomPick(page);
      const pick = page.getByTestId("restroom-pick");
      await expect(pick.getByText("Closest")).toBeVisible();
      await expect(pick.getByText("Dey St Café")).toBeVisible();
      // A business on the list says clearly that it has a restroom (owner, 2026-11-30).
      await expect(pick.getByText("Has a restroom · may be customers only")).toBeVisible();
      await expect(pick.getByText(/^Free, \d+ min further$/)).toBeVisible();
      // Three hours from now: after 9 pm that is past midnight, and the time carries the day ("until Sun 12:22 AM").
      await expect(pick.getByText(/^Open now · until (?:[A-Z][a-z]{2} )?\d/).first()).toBeVisible();
      await expect(pick.getByText("Free, confirmed 2 days ago")).toBeVisible();
      // Every line of text reads on the sheet's glass, even over a white map (owner, 2026-11-30: in a light theme the grey
      // lines were unreadable): at least 4.5:1 against the glass laid over white, the worst case.
      expect(await lowestContrast(page, "restroom-pick")).toBeGreaterThanOrEqual(4.5);
      // Each row has two round buttons, as Apple and Google Maps show directions: Preview in Street view and Walk (owner, 2026-11-29).
      for (const name of ["Dey St Café", "Fulton Center"]) {
        for (const label of [`Preview the walk to ${name} in Street view`, `Walk to ${name}`]) {
          const b = pick.getByRole("button", { name: label, exact: true });
          await expect(b).toBeEnabled();
          const box = await b.boundingBox();
          expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(44);
        }
      }
      await expect(pick.getByRole("button", { name: "Walk me there" })).toHaveCount(0);
      await expect(pick.getByRole("button", { name: "Preview in Street view" })).toHaveCount(0);
      await mapSettled(page);
      await expectLayout(page, { focus: [CAFE.lon, CAFE.lat] });
    });

    // Owner at Queens Center, 2026-11-28: unknown hours were headed "Nothing nearby is open now" (#249).
    // Owner, 2026-12-25: unverified spots must not wear green badges or yellow Walk buttons, and link straight to Google Maps hours.
    test("a restroom pick where no hours are known", async ({ page }) => {
      await openRestroomPick(page, "queens");
      const pick = page.getByTestId("restroom-pick");
      await expect(pick.getByTestId("restroom-caution-banner")).toContainText("Check Google Maps hours before walking");
      await expect(pick.getByTestId("restroom-heading")).toHaveText("No hours for the nearest ones");
      await expect(pick.getByText("Nothing nearby is open now")).toHaveCount(0);
      await expect(pick.getByTestId("restroom-unknown-heading")).toHaveText("Hours unverified");
      await expect(pick.getByTestId("restroom-row")).toHaveCount(4);
      await expect(pick.getByText("No hours listed")).toHaveCount(0);
      await expect(pick.getByText("Hours unknown · Check Google")).toHaveCount(3);
      // Hours that are there but unreadable say so (owner, 2026-11-29: "Hours may have changed" read as if they had).
      await expect(pick.getByText("Hours unclear")).toHaveCount(1);
      const googleLinks = pick.getByTestId("restroom-row-google");
      await expect(googleLinks).toHaveCount(4);
      expect((await googleLinks.first().getAttribute("href")) ?? "").toContain("google.com/maps/search");
      expect(await lowestContrast(page, "restroom-pick")).toBeGreaterThanOrEqual(4.5);
      await expectLayout(page);
      await openRestroomCard(page, "Queens Center");
      const card = page.getByTestId("restroom-place");
      await expect(card.getByTestId("restroom-unverified-badge")).toHaveText("Hours unverified");
      const cta = card.getByTestId("restroom-google-maps");
      await expect(cta).toContainText("Check hours on Google Maps");
      expect((await cta.getAttribute("href")) ?? "").toContain("google.com/maps/search");
      for (const name of ["Walk anyway", "Preview walk"]) {
        const b = card.getByRole("button", { name });
        await expect(b).toBeEnabled();
        expect((await b.boundingBox())?.height ?? 99).toBeLessThanOrEqual(48);
      }
      expect(await lowestContrast(page, "restroom-place")).toBeGreaterThanOrEqual(4.5);
      await expectLayout(page);
    });

    // A restroom's floor and landmark, never the rider's floor unless they are inside (#249).
    test("a restroom on another floor", async ({ page }) => {
      await openRestroomPick(page, "mall-outside");
      const pick = page.getByTestId("restroom-pick");
      await expect(pick.getByTestId("restroom-floor")).toHaveText("Inside Staten Island Mall, Level 2, near the food court");
      await openRestroomCard(page);
      const card = page.getByTestId("restroom-place");
      await expect(card.getByTestId("restroom-floor-ask")).toHaveCount(0);
      // OpenStreetMap has no plan for this building, so there is no floor map to offer.
      await expect(card.getByTestId("restroom-floor-map")).toHaveCount(0);
      await mapSettled(page);
      await expectLayout(page, { focus: [SI_RESTROOM.lon, SI_RESTROOM.lat] });
    });

    test("the floor question, only inside a mall", async ({ page }) => {
      await openRestroomPick(page, "mall-inside");
      await openRestroomCard(page);
      const pick = page.getByTestId("restroom-place");
      const ask = pick.getByTestId("restroom-floor-ask");
      await expect(ask.getByText("Which floor are you on?")).toBeVisible();
      await expectLayout(page);
      await ask.getByRole("button", { name: "Level 1" }).click();
      await expect(pick.getByTestId("restroom-floor-step")).toContainText("Go up one level to Level 2");
      await expect(pick.getByTestId("restroom-floor-step")).toContainText("Near the food court");
      await expectLayout(page);
    });

    // Only where OpenStreetMap maps the building room by room (docs/restroom-indoor-coverage.md).
    test("the floor map", async ({ page }) => {
      await openRestroomPick(page, "mall-plan");
      await openRestroomCard(page);
      const map = page.getByTestId("restroom-floor-map");
      await map.getByRole("button", { name: "Floor map" }).click();
      const floors = map.getByRole("group", { name: "Floor" });
      await expect(floors.getByRole("button", { name: "Level 2" })).toHaveAttribute("aria-pressed", "true");
      await mapSettled(page);
      // Level 2's three rooms are on the map, and only Level 2's.
      const drawn = () => page.evaluate(() => {
        type Src = { serialize(): { data?: { features?: Array<{ properties: { level: number } }> } } };
        const m = (window as unknown as { __map?: { getSource(id: string): Src | undefined } }).__map;
        return [...new Set((m?.getSource("restroom-indoor")?.serialize().data?.features ?? []).map((f) => f.properties.level))];
      });
      await expect.poll(drawn).toEqual([1]);
      if (process.env.CAPTURE_OUT) await page.screenshot({ path: `${process.env.CAPTURE_OUT}-${size.width}.png` });
      await expectLayout(page, { focus: [SI_RESTROOM.lon, SI_RESTROOM.lat] });
      await floors.getByRole("button", { name: "Level 1" }).click();
      await expect(floors.getByRole("button", { name: "Level 1" })).toHaveAttribute("aria-pressed", "true");
      await expect.poll(drawn).toEqual([0]);
      await expectLayout(page);
      // Tapped again, it goes away.
      await map.getByRole("button", { name: "Floor map" }).click();
      await expect(floors).toHaveCount(0);
    });

    test("the floor step at the entrance", async ({ page }) => {
      await openRestroomPick(page, "mall-outside");
      await page.getByRole("button", { name: /^Walk to / }).first().click();
      await page.context().setGeolocation({ latitude: SI_RESTROOM.lat, longitude: SI_RESTROOM.lon, accuracy: 8 });
      const arrival = page.getByTestId("restroom-arrival");
      await expect(arrival.getByTestId("restroom-floor-step")).toContainText("Go up one level to Level 2");
      // Nothing is asked at the door (owner, 2026-11-30).
      await expect(page.getByText("Did you get to use the restroom?")).toHaveCount(0);
      await expectLayout(page);
    });

    // Standing right beside a restroom keeps it first with "Right here" and opens exact-spot guidance immediately.
    test("a restroom right next to you", async ({ page }) => {
      await openRestroomPick(page, "right-here");
      const pick = page.getByTestId("restroom-pick");
      await expect(pick.getByTestId("restroom-row").first()).toContainText("Zed Cafe");
      await expect(pick.getByTestId("restroom-row").first()).toContainText("Right here");
      await pick.getByRole("button", { name: "Walk to Zed Cafe", exact: true }).click();
      const arrival = page.getByTestId("restroom-arrival");
      await expect(arrival).toBeVisible();
      await expect(arrival.getByTestId("restroom-exact-spot")).toContainText(/About \d+ m|Right at this spot/);
      await mapSettled(page);
      await expectLayout(page, { focus: [RIGHT_HERE_SPOT.lon, RIGHT_HERE_SPOT.lat] });
    });

    test("the full restroom list", async ({ page }) => {
      await openRestroomPick(page);
      await page.getByRole("button", { name: "All restrooms nearby" }).click();
      const rows = page.getByTestId("restroom-row");
      await expect(rows).toHaveCount(4);
      // "Open now, nearest first" means exactly that (docs/PDD.md "Restroom list order"): the open ones by walking minutes.
      await expect(rows.first()).toContainText("Dey St Café");
      const mins = (await rows.allTextContents()).slice(0, 3).map((t) => Number(/(\d+)\s*min/.exec(t)?.[1] ?? NaN));
      expect(mins).toEqual([...mins].sort((x, y) => x - y));
      // Closed last, greyed, with no walk button.
      await expect(page.getByTestId("restroom-closed-heading")).toHaveText("Closed now");
      await expect(rows.last()).toContainText("Battery Park");
      await expect(page.getByRole("button", { name: "Walk to Battery Park", exact: true })).toHaveCount(0);
      for (const name of ["Dey St Café", "Fulton Center", "Pearl St Deli"]) {
        await expect(page.getByRole("button", { name: `Walk to ${name}`, exact: true })).toBeVisible();
        await expect(page.getByRole("button", { name: `Preview the walk to ${name} in Street view` })).toBeVisible();
      }
      await mapSettled(page);
      await expectLayout(page);
    });

    // Tapping a row opens that restroom's card as the sheet's next view; Back returns to the list (owner, 2026-11-29).
    test("a restroom card", async ({ page }) => {
      await openRestroomPick(page);
      await page.getByRole("button", { name: "All restrooms nearby" }).click();
      await openRestroomCard(page, "Fulton Center");
      const card = page.getByTestId("restroom-place");
      await expect(card.getByText("Public · free")).toBeVisible();
      // Neither label wraps, even at 320 px: each button stays one line tall.
      for (const name of ["Walk me there", "Preview in Street view"]) {
        const b = card.getByRole("button", { name });
        await expect(b).toBeEnabled();
        expect((await b.boundingBox())?.height ?? 99).toBeLessThanOrEqual(48);
      }
      await mapSettled(page);
      await expectLayout(page, { focus: [FULTON.lon, FULTON.lat] });
      await page.getByRole("button", { name: "Back" }).click();
      await expect(page.getByTestId("restroom-pick")).toBeVisible();
      await expect(page.getByTestId("restroom-row")).toHaveCount(4);
      await openRestroomCard(page, "Dey St Café");
      const cafe = page.getByTestId("restroom-place");
      await expect(cafe.getByText("Has a restroom · may be customers only")).toBeVisible();
      // What the store looks like (Google's photo, credited), and its own Google Maps page, not its coordinates (owner, 2026-11-29).
      await expect(cafe.getByTestId("restroom-store-photo").getByText("Ana · Google")).toBeVisible();
      const link = new URL((await cafe.getByTestId("restroom-google-maps").getAttribute("href")) ?? "");
      expect(link.searchParams.get("query")).toBe("Dey St Café, 10 Dey St");
      expect(link.searchParams.get("query_place_id")).toBe("ChIJdeyst");
      // No Website or Call on a restroom's card (owner, 2026-11-29: "literally no point").
      await expect(cafe.getByRole("link", { name: /Website|Call/ })).toHaveCount(0);
      await mapSettled(page);
      await expectLayout(page, { focus: [CAFE.lon, CAFE.lat] });
    });

    test.describe("walking off the route", () => {
      // The app's service worker answers route requests itself, past the test's route service.
      test.use({ serviceWorkers: "block" });
      // Owner, Times Square, 2026-11-29: back from Google Maps the page had reloaded, the walk was gone and the map
      // started at the whole city. Now the walk carries on, the map starts where it was, and a coarse first reading
      // does not move the dot.
      test("a reload in the middle of a walk carries the walk on", async ({ page }) => {
        await openRestroomPick(page);
        await page.route(/\/route\/v1\/foot\//, (r) => {
          const m = /foot\/(-?[\d.]+),(-?[\d.]+);(-?[\d.]+),(-?[\d.]+)/.exec(r.request().url());
          const [a, b]: Array<[number, number]> = m ? [[Number(m[1]), Number(m[2])], [Number(m[3]), Number(m[4])]] : [[0, 0], [0, 0]];
          const d = Math.hypot((b[0] - a[0]) * 84_000, (b[1] - a[1]) * 111_320);
          return r.fulfill({ json: { code: "Ok", routes: [{ distance: d, duration: d / 1.3, geometry: { type: "LineString", coordinates: [a, b] }, legs: [{ distance: d, duration: d / 1.3, steps: [
            { distance: d, duration: d / 1.3, name: "Dey Street", maneuver: { type: "depart", location: a, bearing_after: 90 } },
            { distance: 0, duration: 0, name: "", maneuver: { type: "arrive", location: b, bearing_after: 0 } },
          ] }] }] } });
        });
        await page.getByRole("button", { name: "Walk to Dey St Café", exact: true }).click();
        await expect(page.getByTestId("walk-left")).toBeVisible({ timeout: slow(15_000) });
        await page.waitForTimeout(1500);
        // The tab is thrown away and loads again; the first reading back is 250 m off and vague.
        await page.context().setGeolocation({ latitude: HERE.latitude + 0.00225, longitude: HERE.longitude, accuracy: 200 });
        await page.reload();
        await expect(page.getByTestId("walk-left")).toBeVisible({ timeout: slow(20_000) });
        const zoom = await page.evaluate(() => (window as unknown as { __map?: { getZoom: () => number } }).__map?.getZoom() ?? 0);
        expect(zoom).toBeGreaterThan(13);
        const dot = await page.evaluate(async () => {
          const src = (window as unknown as { __map?: { getSource: (id: string) => { getData: () => Promise<{ features?: Array<{ geometry: { coordinates: [number, number] } }> }> } | undefined } }).__map?.getSource("nav-puck");
          return (src ? await src.getData() : null)?.features?.[0]?.geometry.coordinates ?? null;
        });
        if (dot) expect(Math.abs(dot[1] - HERE.latitude)).toBeLessThan(0.0005);
        await mapSettled(page);
        await expectLayout(page);
      });
      // Owner, Elmhurst, 2026-11-29: walking past the turn only said to walk back, and after switching apps the dot
      // jumped. Off the route for a few seconds, the walk asks for a new route from where the rider is; a coarse
      // reading far away (what iPhone gives back from the background) does not move the dot.
      test("a walk off the route gets a new route from there, and a coarse jump is ignored", async ({ page }) => {
        await openRestroomPick(page);
        const starts: Array<[number, number]> = [];
        const answer = (r: import("@playwright/test").Route) => {
          const m = /foot\/(-?[\d.]+),(-?[\d.]+);(-?[\d.]+),(-?[\d.]+)/.exec(r.request().url());
          const [a, b]: Array<[number, number]> = m ? [[Number(m[1]), Number(m[2])], [Number(m[3]), Number(m[4])]] : [[0, 0], [0, 0]];
          if (r.request().url().includes("steps=true")) starts.push(a);
          const d = Math.hypot((b[0] - a[0]) * 84_000, (b[1] - a[1]) * 111_320);
          return r.fulfill({ json: { code: "Ok", routes: [{ distance: d, duration: d / 1.3, geometry: { type: "LineString", coordinates: [a, b] }, legs: [{ distance: d, duration: d / 1.3, steps: [
            { distance: d, duration: d / 1.3, name: "Dey Street", maneuver: { type: "depart", location: a, bearing_after: 90 } },
            { distance: 0, duration: 0, name: "", maneuver: { type: "arrive", location: b, bearing_after: 0 } },
          ] }] }] } });
        };
        await page.route(/\/route\/v1\/foot\//, answer);
        await page.getByRole("button", { name: "Walk to Dey St Café", exact: true }).click();
        await expect(page.getByTestId("walk-left")).toBeVisible({ timeout: slow(15_000) });
        await expect.poll(() => starts.length, { timeout: slow(10_000) }).toBeGreaterThanOrEqual(1);
        const first = starts.length;
        const dot = () => page.evaluate(async () => {
          const src = (window as unknown as { __map?: { getSource: (id: string) => { getData: () => Promise<{ features?: Array<{ geometry: { coordinates: [number, number] } }> }> } | undefined } }).__map?.getSource("nav-puck");
          return (src ? await src.getData() : null)?.features?.[0]?.geometry.coordinates ?? null;
        });
        // A reading 250 m north, 200 m sure: the dot stays where it was.
        const before = await dot();
        await page.context().setGeolocation({ latitude: HERE.latitude + 0.00225, longitude: HERE.longitude, accuracy: 200 });
        await page.waitForTimeout(1500);
        const after = await dot();
        if (before && after) expect(Math.abs(after[1] - before[1])).toBeLessThan(0.0003);
        expect(starts.length).toBe(first);
        // Walk 60 m south of the route and stay there: after a few seconds, one new route starts from there.
        const off = { latitude: HERE.latitude - 0.00055, longitude: HERE.longitude, accuracy: 8 };
        for (let i = 0; i < 8; i++) {
          await page.context().setGeolocation({ ...off, longitude: off.longitude + i * 0.000005 });
          await page.waitForTimeout(1000);
        }
        await expect.poll(() => starts.length, { timeout: slow(10_000) }).toBe(first + 1);
        const from = starts[starts.length - 1];
        expect(Math.abs(from[1] - off.latitude)).toBeLessThan(0.0002);
        // The walk carries on, on the new route: no "turn around".
        await expect(page.getByTestId("walk-left")).toBeVisible();
        await mapSettled(page);
        await expectLayout(page);
      });
    });

    test("the arrival card, then one reminder", async ({ page }) => {
      await openRestroomPick(page);
      await page.getByRole("button", { name: "Walk to Dey St Café", exact: true }).click();
      const arrival = page.getByTestId("restroom-arrival");
      // About 40 m short is not there yet (owner, 2026-11-29: "Arrived" came early); about 25 m is.
      await page.context().setGeolocation({ latitude: CAFE.lat - 0.00036, longitude: CAFE.lon, accuracy: 5 });
      await page.waitForTimeout(1500);
      await expect(arrival).toHaveCount(0);
      await page.context().setGeolocation({ latitude: CAFE.lat, longitude: CAFE.lon, accuracy: 8 });
      // At the door: the hours or warning, the store's photo and its Google Maps page, and no question (owner, 2026-11-30).
      await expect(arrival.getByText("May be customers only")).toBeVisible();
      await expect(arrival.getByTestId("restroom-store-photo")).toBeVisible();
      await expect(arrival.getByTestId("restroom-google-maps")).toBeVisible();
      await expect(arrival.getByTestId("arrival-street-photo")).toHaveCount(0);
      await expect(page.getByText("Did you get to use the restroom?")).toHaveCount(0);
      for (const gone of ["Website", "Call", "Directions from here", "Save as Home", "Save as Work"]) await expect(arrival.getByText(gone, { exact: true })).toHaveCount(0);
      if (process.env.CAPTURE_OUT) await page.screenshot({ path: `${process.env.CAPTURE_OUT}-door-${size.width}.png` });
      await expectLayout(page);
      // The visit is remembered on the phone; eleven minutes on, coming back to the app, one question comes.
      const visit = await page.evaluate(() => JSON.parse(localStorage.getItem("restroom-visit") ?? "null") as { id: string } | null);
      expect(visit?.id).toBe(CAFE.id);
      await page.evaluate(() => {
        const v = JSON.parse(localStorage.getItem("restroom-visit")!) as { arrivedAt: number };
        localStorage.setItem("restroom-visit", JSON.stringify({ ...v, arrivedAt: Date.now() - 11 * 60_000 }));
        document.dispatchEvent(new Event("visibilitychange"));
      });
      const ask = page.getByTestId("restroom-visit");
      await expect(page.getByText("Did you get to use the restroom?")).toBeVisible();
      await expect(ask.getByRole("button", { name: "Used it" })).toBeVisible();
      await expect(ask.getByRole("button", { name: "Customers only" })).toBeVisible();
      await expect(ask.getByRole("button", { name: "No restroom" })).toBeVisible();
      if (process.env.CAPTURE_OUT) await page.screenshot({ path: `${process.env.CAPTURE_OUT}-ask-${size.width}.png` });
      await expectLayout(page);
      // One tap answers; the optional chips follow, and the answer goes once.
      const sent = page.waitForRequest((r) => r.url().includes("/api/v1/restroom-answers") && r.method() === "POST", { timeout: slow(15_000) });
      await ask.getByRole("button", { name: "Used it" }).click();
      await ask.getByRole("button", { name: "Had to buy" }).click();
      await expect(ask.getByRole("button", { name: "Had to buy" })).toHaveAttribute("aria-pressed", "true");
      if (process.env.CAPTURE_OUT) await page.waitForTimeout(400).then(() => page.screenshot({ path: `${process.env.CAPTURE_OUT}-chips-${size.width}.png` }));
      await expectLayout(page);
      expect((await sent).postDataJSON()).toMatchObject({ restroomId: CAFE.id, available: true, paid: true, onSite: true });
      // Asked once: nothing is remembered any more.
      expect(await page.evaluate(() => localStorage.getItem("restroom-visit"))).toBeNull();
    });

    test("a trip card", async ({ page }) => {
      await open(page, [
        { type: "command", command: { type: "showRoute", trip } },
        { type: "command", command: { type: "openPanel", trip } },
        { type: "text", text: "Take this route." },
      ]);
      await ask(page, "Plan a trip from Union Square to Grand Central");
      const preview = page.getByRole("region", { name: "Trip preview" });
      await expect(preview).toBeVisible();
      // Go and Preview first, then the steps; nothing plays until Preview (owner, 2026-11-29).
      await expect(preview.getByTestId("trip-go")).toBeVisible();
      await expect(preview.getByTestId("trip-steps")).toBeVisible();
      await expectLayout(page);
      await preview.getByRole("button", { name: "Preview", exact: true }).click();
      // The speed sits beside the bar in the folded tray, four buttons on one row, none wrapped (owner, 2026-11-29).
      const speeds = preview.getByTestId("trip-speed").getByRole("button");
      await expect(speeds).toHaveCount(4);
      await expect(preview.getByRole("button", { name: "10×", exact: true })).toHaveAttribute("aria-pressed", "true");
      const boxes = await Promise.all((await speeds.all()).map((b) => b.boundingBox()));
      const bar = await preview.getByLabel("Preview progress").boundingBox();
      for (const box of boxes) {
        expect(box!.height).toBeLessThan(40);
        expect(Math.abs(box!.y - boxes[0]!.y)).toBeLessThan(2);
        // On the bar's row.
        expect(Math.abs(box!.y + box!.height / 2 - (bar!.y + bar!.height / 2))).toBeLessThan(8);
      }
      await expectLayout(page);
    });

    // Google Maps' transit directions (owner, 2026-11-29): Elmhurst to Coney Island, the F or the R then the Q.
    test("a trip's route options and steps", async ({ page }) => {
      const options = JSON.parse(readFileSync(new URL("./fixtures/agent-trip-elmhurst-coney.json", import.meta.url), "utf8")) as Record<string, unknown>;
      await open(page, [
        { type: "command", command: { type: "showRoute", trip: options } },
        { type: "command", command: { type: "openPanel", trip: options } },
        { type: "text", text: "Take the F." },
      ]);
      await ask(page, "Elmhurst Hospital to Luna Park by subway");
      const preview = page.getByRole("region", { name: "Trip preview" });
      const rows = preview.getByTestId("trip-route");
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toHaveAttribute("aria-checked", "true");
      await expect(rows.nth(0)).toContainText("Fastest");
      await expect(rows.nth(1)).toContainText("Change at 57 St-7 Av");
      await expect(preview.getByTestId("trip-steps")).toContainText("Board the F at Jackson Hts-Roosevelt Av");
      await expectLayout(page);
      // Another route: picked, its steps, and nothing plays.
      await rows.nth(1).click();
      await expect(rows.nth(1)).toHaveAttribute("aria-checked", "true");
      await expect(preview.getByTestId("trip-steps")).toContainText("Change to the Q at 57 St-7 Av");
      await expect(preview.getByLabel("Next step")).toHaveCount(0);
      // A step shows itself on the map, and the sheet stays.
      await preview.getByTestId("trip-step-row").filter({ hasText: "Change to the Q" }).click();
      await expect(preview.getByTestId("trip-steps")).toBeVisible();
      await page.waitForTimeout(900);
      await expectLayout(page);
      // The same trip in Google Maps or Apple Maps, by transit, behind one small control (owner, 2026-11-29).
      const openIn = preview.getByTestId("trip-open-in");
      await openIn.getByRole("button", { name: "Open in…" }).click();
      await expect(openIn.getByRole("menuitem", { name: "Google Maps" })).toHaveAttribute("href", /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&origin=.+&destination=.+&travelmode=transit$/);
      await expect(openIn.getByRole("menuitem", { name: "Apple Maps" })).toHaveAttribute("href", /^https:\/\/maps\.apple\.com\/\?saddr=.+&daddr=.+&dirflg=r$/);
      await openIn.scrollIntoViewIfNeeded();
      await expectLayout(page);
    });

    // Leave now, Depart at or Arrive by on the trip itself, as Google and Apple Maps do (owner, 2026-11-29).
    test("a trip's time control", async ({ page }) => {
      const options = JSON.parse(readFileSync(new URL("./fixtures/agent-trip-elmhurst-coney.json", import.meta.url), "utf8")) as Record<string, unknown>;
      const planned: unknown[] = [];
      await open(page, [
        { type: "command", command: { type: "showRoute", trip: options } },
        { type: "command", command: { type: "openPanel", trip: options } },
        { type: "text", text: "Take the F." },
      ], async (p) => {
        await p.route("**/api/v1/agent/plan", (r) => { planned.push(r.request().postDataJSON()); return r.fulfill({ json: { ...options, id: `again-${planned.length}`, when: { kind: "arrive", at: "2026-11-30T09:00" } } }); });
      });
      await ask(page, "Elmhurst Hospital to Luna Park");
      const preview = page.getByRole("region", { name: "Trip preview" });
      const when = preview.getByTestId("trip-when");
      // No time was given: leave now, with no question first.
      await expect(when.getByRole("button", { name: "When: Leave now" })).toBeVisible();
      await expectLayout(page);
      await when.getByRole("button", { name: "When: Leave now" }).click();
      await when.getByRole("radio", { name: "Arrive by…" }).click();
      await when.getByLabel("Arrive by").fill("2026-11-30T09:00");
      await expectLayout(page);
      await when.getByRole("button", { name: "Done" }).click();
      // The same two places, planned again for that time, with no chat in between.
      await expect.poll(() => planned.length).toBe(1);
      expect(planned[0]).toMatchObject({ from: { at: [expect.any(Number), expect.any(Number)] }, to: { label: expect.any(String) }, when: { kind: "arrive", at: "2026-11-30T09:00" } });
      await expect(when.getByRole("button", { name: "When: Arrive by 9:00 AM" })).toBeVisible();
      await expect(preview.getByTestId("trip-route")).toHaveCount(2);
      await expectLayout(page);
    });

    // Plan trip opens a form in the sheet, not the chat (owner, 2026-11-29): To, From and When, then the routes.
    // The offline worker fetches the address search itself, past the route mocks, so it is kept out here.
    test.describe(() => {
    test.use({ serviceWorkers: "block" });
    test("the plan trip form", async ({ page }) => {
      const options = JSON.parse(readFileSync(new URL("./fixtures/agent-trip-elmhurst-coney.json", import.meta.url), "utf8")) as Record<string, unknown>;
      const planned: unknown[] = [];
      await open(page, [], async (p) => {
        await p.route("https://geosearch.planninglabs.nyc/**", (r) => r.fulfill({ json: { features: [{ geometry: { coordinates: [-73.9787, 40.5755] }, properties: { id: "luna", label: "Luna Park, 1000 Surf Ave, Brooklyn" } }] } }));
        await p.route("**/api/v1/agent/plan", (r) => { planned.push(r.request().postDataJSON()); return r.fulfill({ json: options }); });
        await p.context().grantPermissions(["geolocation"]);
        await p.context().setGeolocation({ latitude: 40.7448, longitude: -73.885 });
      });
      await page.getByRole("button", { name: "Plan trip", exact: true }).click();
      const form = page.getByTestId("plan-form");
      await expect(form.getByLabel("To", { exact: true })).toBeFocused();
      await expect(form.getByTestId("plan-from-mine")).toContainText("My location");
      await expectLayout(page);
      await form.getByLabel("To", { exact: true }).fill("Luna Park");
      await form.getByRole("option").getByRole("button", { name: /Luna Park, 1000 Surf Ave/ }).click();
      await form.getByTestId("plan-when").getByRole("button", { name: "When: Leave now" }).click();
      await form.getByRole("radio", { name: "Depart at…" }).click();
      await expectLayout(page);
      await form.getByLabel("Depart at").fill("2026-11-30T08:15");
      await form.getByRole("button", { name: "Done" }).click();
      await expect(form.getByRole("button", { name: /^When: Depart 8:15 AM/ })).toBeVisible();
      await form.getByTestId("plan-submit").click();
      await expect.poll(() => planned.length).toBe(1);
      expect(planned[0]).toMatchObject({ from: { label: "your location", at: [-73.885, 40.7448] }, to: { label: "Luna Park, 1000 Surf Ave, Brooklyn", at: [-73.9787, 40.5755] }, when: { kind: "depart", at: "2026-11-30T08:15" } });
      // The form gives way to the trip's route options.
      await expect(form).toHaveCount(0);
      const preview = page.getByRole("region", { name: "Trip preview" });
      await expect(preview.getByTestId("trip-route")).toHaveCount(2);
      await mapSettled(page);
      await expectLayout(page);
    });
    });

    // The classic preview bar (agentHome off): its play, skip and close buttons kept shrinking to 17 px beside a long step.
    test("the classic trip preview bar", async ({ page }) => {
      // On a phone the classic bar waits until the Ask sheet closes; the squeeze was a wide-screen one.
      test.skip(size.width < 1024, "the classic bar shows beside the Ask sheet only on wide screens");
      await mockNetwork(page);
      await page.route("**/api/agent", (r) => r.fulfill({ contentType: "application/x-ndjson", body: stream([{ type: "command", command: { type: "playFlythrough", trip, speed: 30 } }, { type: "done" }]) }));
      await page.goto("/?flags=-agentHome");
      await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible();
      await page.getByRole("button", { name: "Ask", exact: true }).click();
      await ask(page, "preview it");
      const bar = page.getByRole("region", { name: "Trip preview" });
      await expect(bar.getByRole("button", { name: "Skip to next leg" })).toBeVisible();
      // Only the bar is checked: the classic sheet behind it has older overlaps of its own, outside this fix.
      for (const name of [/^(Play|Pause) preview$/, /^Skip to next leg$/, /^Close preview$/]) {
        const box = await bar.getByRole("button", { name }).boundingBox();
        expect(box?.width ?? 0, String(name)).toBeGreaterThanOrEqual(24);
        expect(box?.height ?? 0, String(name)).toBeGreaterThanOrEqual(24);
      }
    });

    // A trip the day's service changes break says so whole, on the card (owner, 2026-10-27: the 7's weekend work never reached the plan).
    test("a trip the weekend's changes block", async ({ page }) => {
      const blocked = { ...trip, departIso: "2026-11-14T10:00", arriveIso: "2026-11-14T10:40",
        impacts: [{ route: "4", text: "The 4 won't stop at Grand Central-42 St, so you can't get off there.", blocks: true }] };
      await open(page, [
        { type: "command", command: { type: "showRoute", trip: blocked } },
        { type: "command", command: { type: "openPanel", trip: blocked } },
        { type: "text", text: "This way doesn't work on Saturday." },
      ]);
      await ask(page, "Plan a trip from Union Square to Grand Central this weekend");
      await tripDetails(page);
      const box = page.getByTestId("trip-impact");
      await expect(box).toBeVisible();
      await expect(box).toContainText("can't get off there");
      await expectLayout(page);
    });

    // "Use this route" on a train trip walks you to the station first, then shows your train (owner, 2026-10-27).
    async function walkToTrain(page: Page) {
      await open(page, [
        { type: "command", command: { type: "showRoute", trip } },
        { type: "command", command: { type: "openPanel", trip } },
        { type: "text", text: "Take this route." },
      ]);
      const walk = (trip.legs as { kind: string; coords?: number[][] }[])[0].coords!;
      await page.route("**/routed-foot/route/**", (r) => r.fulfill({ json: { code: "Ok", routes: [{ distance: 105, duration: 90, geometry: { type: "LineString", coordinates: walk }, legs: [{ steps: walk.map((location, i) => ({ distance: 50, name: "E 14 St", maneuver: { location, type: i === walk.length - 1 ? "arrive" : "depart", bearing_after: 30 } })) }] }] } }));
      await ask(page, "Plan a trip from Union Square to Grand Central");
      await page.getByTestId("trip-go").click();
      await expect(page.getByRole("region", { name: "Walking guidance", exact: true })).toBeVisible();
      const next = page.getByTestId("walk-next");
      await expect(next).toContainText("Then the 4 train");
      await expectLayout(page);
      return next;
    }

    for (const platform of [false, true]) test(`automatic subway boarding from location updates ${platform ? "in the line panel" : "during the walk"}`, async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator.geolocation, "watchPosition", {
          value: (report: PositionCallback) => {
            const base = Date.now() - 12500;
            const send = (step: number) => report({
              timestamp: base + step * 4000,
              coords: {
                longitude: -73.989951 + step * .00026, latitude: 40.734673 + step * .00034,
                speed: step ? 11 : 0, accuracy: 8, heading: null,
              },
            } as GeolocationPosition);
            Object.assign(window, { sendBoardingFix: send });
            setTimeout(() => send(0), 0);
            return 1;
          },
        });
      });
      const next = await walkToTrain(page);
      await page.getByTestId("locate-button").first().click();
      await page.waitForFunction(() => "sendBoardingFix" in window);
      for (const step of [1, 2, 3]) {
        await page.waitForTimeout(160);
        if (platform && step === 2) {
          await next.getByRole("button", { name: "I'm at the station" }).click();
          await expect(page.getByTestId("line-panel")).toBeVisible();
          await expect(page.getByRole("button", { name: "I’m on the 4" })).toHaveCount(0);
          await expectLayout(page);
        }
        await expect(page.getByTestId("underground-card")).toHaveCount(0);
        await page.evaluate(n => (window as unknown as { sendBoardingFix: (n: number) => void }).sendBoardingFix(n), step);
      }
      await expect(page.getByTestId("underground-card").getByRole("button", { name: /Grand Central/ })).toBeVisible();
      await expect(page.getByTestId("walk-next")).toHaveCount(0);
      await expectLayout(page);
    });

    test("a train trip walks to the station, then shows the train", async ({ page }) => {
      const next = await walkToTrain(page);
      await next.getByRole("button", { name: "I'm at the station" }).click();
      await expect(page.getByRole("region", { name: "Walking guidance", exact: true })).toBeHidden();
      const board = page.getByRole("button", { name: "I’m on the 4" });
      await expect(board).toBeVisible();
      await expectLayout(page);
      await board.click();
      await expect(page.getByTestId("underground-card").getByRole("button", { name: /Grand Central/ })).toBeVisible();
      await page.waitForTimeout(800);
      await expect(page.getByTestId("locate-button").first()).toBeVisible();
      await expectLayout(page);
    });

    // Playing, the trip is a walkthrough: one slim bar, so the walk has the screen (owner, 2026-11-10).
    test("a playing trip preview is one bar", async ({ page }) => {
      await open(page, [
        { type: "command", command: { type: "showRoute", trip } },
        { type: "command", command: { type: "openPanel", trip } },
        { type: "text", text: "Take this route." },
      ]);
      await ask(page, "Plan a trip from Union Square to Grand Central");
      const preview = page.getByRole("region", { name: "Trip preview" });
      // It plays from Preview (owner, 2026-11-29); the bar still drags like a video's (owner, 2026-11-12).
      await preview.getByRole("button", { name: "Preview", exact: true }).click();
      await expect(preview.getByLabel("Next step")).toBeVisible();
      const seek = preview.getByLabel("Preview progress");
      await seek.fill("150");
      await expect.poll(async () => Number(await seek.inputValue())).toBeGreaterThanOrEqual(150);
      if (size.width < 640) {
        await expect(page.getByTestId("trip-caption")).toBeVisible();
        const box = (await preview.boundingBox())!;
        // The bar and the chat under it leave most of the screen to the map.
        expect(box.height).toBeLessThan(size.height * 0.3);
      }
      // A small north-up map of the trip stays in the corner the whole way, as it does for a followed train (2026-11-13).
      const mini = page.getByRole("button", { name: /^Map of the trip/ });
      await expect(mini).toBeVisible();
      await page.waitForTimeout(900);
      await expectLayout(page);
      // The map style names the preview's own view: Auto, 3D and Street mixed (owner, 2026-11-28).
      await page.getByTestId("map-style-button").click();
      await expect(page.getByRole("radio", { name: "Auto", exact: true })).toHaveAttribute("aria-checked", "true");
      await expectLayout(page);
      // The mini map steps aside while the camera choice is open, and is back once a view is picked.
      await expect(mini).toBeHidden();
      await page.getByRole("radio", { name: "3D", exact: true }).click();
      await expect(mini).toBeVisible();
      await expectLayout(page);
      // Tapping it goes to the flat map, as it does when following a train; it stays in the corner.
      await mini.click();
      await expect(page.getByTestId("map-style-button")).toBeVisible();
      await expect(mini).toBeVisible();
      await expectLayout(page);
    });

    test("a second quick question is held, then answered (no refusal)", async ({ page }) => {
      await open(page);
      let n = 0;
      await page.route("**/api/agent", (r) => {
        n += 1;
        return r.fulfill({ contentType: "application/x-ndjson", body: stream([{ type: "text", text: n === 1 ? "First answer." : "Times Square is 12 minutes away on the 1 train." }, { type: "done" }]) });
      });
      await ask(page, "Nearest restroom?");
      await expect(page.getByText("First answer.")).toBeVisible();
      await ask(page, "Plan my trip to Times Square, leaving now.");
      await expect(page.getByText(/Sending in a moment/).first()).toBeVisible();
      await expectLayout(page);
      await expect(page.getByText("Times Square is 12 minutes away on the 1 train.")).toBeVisible({ timeout: slow(10_000) });
      await expect(page.getByText(/between questions/)).toHaveCount(0);
      await expectLayout(page);
    });

    // Settings → Model: Smart or Dev, with the smart chain's health; the pick goes with each question (#35).
    test("the model switch in Settings", async ({ page }) => {
      await open(page);
      await page.route("**/api/agent/health", (r) => r.fulfill({ json: { profile: "smart", smart: [{ id: "deepseek", label: "DeepSeek (InferHub)", model: "m", ok: true }, { id: "qwen", label: "Qwen (yolo)", model: "y", ok: false }] } }));
      const sent: Array<{ profile?: string }> = [];
      await page.route("**/api/agent", (r) => {
        sent.push(r.request().postDataJSON() as { profile?: string });
        return r.fulfill({ contentType: "application/x-ndjson", body: stream([{ type: "text", text: "Dev answered." }, { type: "done" }]) });
      });
      const panel = await openSettings(page);
      await expect(panel.getByTestId("model-health")).toHaveText("DeepSeek (InferHub) · 1/2");
      await expectLayout(page);
      await panel.getByLabel("Model").selectOption("dev");
      await expect(panel.getByTestId("model-health")).toHaveCount(0);
      await page.getByTestId("settings-sheet").getByRole("button", { name: /^Close/ }).click();
      await ask(page, "Nearest restroom?");
      await expect(page.getByText("Dev answered.")).toBeVisible();
      expect(sent.at(-1)?.profile).toBe("dev");
    });

    // Settings → Elevators only (#133): kept on the phone, sent with each question as stepFree.
    test("the Elevators only switch in Settings", async ({ page }) => {
      await open(page);
      const sent: Array<{ stepFree?: boolean }> = [];
      await page.route("**/api/agent", (r) => {
        sent.push(r.request().postDataJSON() as { stepFree?: boolean });
        return r.fulfill({ contentType: "application/x-ndjson", body: stream([{ type: "text", text: "Planned for elevators only." }, { type: "done" }]) });
      });
      const panel = await openSettings(page);
      const sw = panel.getByRole("switch", { name: "Elevators only" });
      await expect(sw).toBeVisible();
      await expect(sw).toHaveAttribute("aria-checked", "false");
      await expectLayout(page);
      await sw.click();
      await expect(sw).toHaveAttribute("aria-checked", "true");
      await expectLayout(page);
      await page.getByTestId("settings-sheet").getByRole("button", { name: /^Close/ }).click();
      await ask(page, "Get me to Fulton St");
      await expect(page.getByText("Planned for elevators only.")).toBeVisible();
      expect(sent.at(-1)?.stepFree).toBe(true);
      expect(await page.evaluate(() => localStorage.getItem("nma.stepFree"))).toBe("1");
    });

    // Settings → Voice: the app's voice (Kokoro) or the phone's own, kept on the phone (plan step 7).
    test("the Voice choice in Settings", async ({ page }) => {
      await open(page);
      const choice = (await openSettings(page)).getByLabel("Voice", { exact: true });
      await expect(choice).toHaveValue("app");
      await expectLayout(page);
      await choice.selectOption("phone");
      await expect(choice).toHaveValue("phone");
      expect(await page.evaluate(() => localStorage.getItem("nma.voice"))).toBe("phone");
      await expectLayout(page);
      await page.reload();
      await expect((await openSettings(page)).getByLabel("Voice", { exact: true })).toHaveValue("phone");
    });

    // You → Meet Design Baker (NMA-0064): the guided presentation opens from the You card on every size.
    test("the presentation link in the You card", async ({ page }) => {
      await open(page);
      await page.route("**/api/presenter/status", (r) => r.fulfill({ json: { haiku: false, octo: false, dictate: false } }));
      const card = await openYou(page);
      await pullUp(card);
      const link = card.getByTestId("open-presenter");
      await expect(link).toBeVisible();
      await expectLayout(page);
      await link.click();
      await expect(page).toHaveURL(/\/present$/);
      await expect(page.getByRole("heading", { name: "Your trip" })).toBeAttached();
      await expectLayout(page);
    });

    // Language is the You card's second row (#10, #54, #124): the person button, then one native picker.
    test("changing the language", async ({ page }) => {
      await open(page);
      const row = (await openYou(page)).getByTestId("you-language");
      await expectLayout(page);
      await row.getByLabel("Language").selectOption("es");
      await expect(row.getByLabel("Idioma")).toHaveValue("es");
      await expect(page.getByRole("button", { name: "Baño" })).toBeVisible();
      await expectLayout(page);
    });

    // The dollhouse view of each station model's walk (#129: Fulton St, then Brooklyn Bridge–City Hall
    // and Atlantic Av–Barclays Ctr) draws in the map and leaves every control usable.
    test("the dollhouse view of a station walk", async ({ page }) => {
      await open(page);
      await page.waitForFunction(() => "__dollhouse" in window, undefined, { timeout: 20_000 });
      const views: Array<[string, number]> = [["fulton", 0], ["fulton", 0.6], ["fulton", 1], ["cityhall", 0.5], ["barclays", 0.5]];
      for (const [station, at] of views) {
        await page.evaluate(async ([s, f]) => {
          const w = window as unknown as { __dollhouse: (o: { at: number; station: string }) => Promise<() => void>; __stopDollhouse?: () => void };
          w.__stopDollhouse?.();
          w.__stopDollhouse = await w.__dollhouse({ at: f, station: s });
        }, [station, at] as const);
        expect(await page.evaluate(() => Boolean((window as unknown as { __map: { getLayer: (id: string) => unknown } }).__map.getLayer("dollhouse")))).toBe(true);
        await expectLayout(page);
      }
    });

    // Fulton St's card offers Walk inside (#126); the walk fills the screen with its back button and,
    // on a screen without touch, the keys hint; Back to the map closes it. The walls and ceilings it
    // draws are the ones baked from the model (pnpm build:station-shell).
    test("walking inside Fulton St", async ({ page }) => {
      await open(page);
      // Open the card the way a map tap does, so it carries the station's details.
      await page.waitForFunction(() => "__openStation" in window, undefined, { timeout: 20_000 });
      await page.evaluate(() => (window as unknown as { __openStation: (system: string, id: string, name: string) => void }).__openStation("subway", "418", "Fulton St"));
      // On a phone the card opens as a short pull sheet; pull it up to reach its buttons.
      if (size.width < 640) await page.getByTestId("details-sheet").getByTestId("sheet-grip").click();
      const walkInside = page.getByTestId("walk-inside");
      await expect(walkInside).toBeVisible({ timeout: 15_000 });
      await expectLayout(page);
      const shell = page.waitForResponse((r) => r.url().endsWith("/transit/fulton-shell.json"));
      await walkInside.click();
      expect((await shell).ok()).toBe(true);
      const walk = page.getByTestId("station-walk");
      await expect(walk).toBeVisible();
      await expect(walk.locator("canvas")).toBeVisible({ timeout: 30_000 });
      await expectLayout(page);
      await page.getByTestId("station-walk-close").click();
      await expect(walk).toHaveCount(0);
    });

    // The station model's source is credited in the map's credits at every size.
    test("the map credits the station model's source", async ({ page }) => {
      await open(page);
      await expect(page.locator(".maplibregl-ctrl-attrib")).toContainText("Project Subway NYC (projectsubwaynyc.com)", { timeout: 15_000 });
      await expectLayout(page);
    });

    // Find exit opens the where-am-I helper (#131): its guess, then a text chat through the chat bar.
    test("the where-am-I helper, online and with no network", async ({ page, context }) => {
      await open(page, [{ type: "text", text: "Look for the station name on the wall by the stairs." }]);
      await page.getByRole("button", { name: "Find exit", exact: true }).click();
      const helper = page.getByTestId("lost-sheet");
      await expect(helper).toBeVisible();
      await expect(page.getByTestId("lost-thread")).toContainText("Which station are you in");
      await expect(page.getByTestId("home-tasks")).toHaveCount(0);
      await expectLayout(page);

      await page.getByLabel("Ask the assistant").fill("I see a sign for the A and C");
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await expect(page.getByTestId("lost-thread")).toContainText("station name on the wall");
      // The sheet grows with the thread; its height reaches Center on my location on the next frame.
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await expectLayout(page);

      await context.setOffline(true);
      await expect(page.getByTestId("lost-signal")).toContainText("No network");
      await page.getByLabel("Ask the assistant").fill("Which way is out?");
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await expect(page.getByTestId("lost-thread")).toContainText("No connection here");
      // The sheet grows with the thread; its height reaches Center on my location on the next frame.
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await expectLayout(page);
      await context.setOffline(false);
    });

    // At Fulton St the helper pins down where in the station someone is (#143): tap questions, then the place and the way out.
    test("the where-am-I questions inside Fulton St", async ({ page }) => {
      const legs = (trip.legs as Array<Record<string, unknown>>).map((l) => (l.kind === "exit"
        ? { ...l, station: { id: "229", name: "Fulton St", lon: -74.00657, lat: 40.70942 }, portal: { lon: -74.00797, lat: 40.71009, type: "Stair", elevatorOnly: false, outage: null, label: "Fulton St & Broadway" }, label: "Use the exit at Fulton St & Broadway" }
        : l));
      const fulton = { ...trip, legs };
      await open(page, [
        { type: "command", command: { type: "showRoute", trip: fulton } },
        { type: "command", command: { type: "openPanel", trip: fulton } },
        { type: "text", text: "Take this route." },
      ]);
      await ask(page, "Plan a trip to Fulton St");
      await page.getByRole("button", { name: "Close trip" }).first().click();
      await page.getByRole("button", { name: "Find exit", exact: true }).click();
      await expect(page.getByTestId("lost-thread")).toContainText("Fulton St");
      await page.getByRole("button", { name: "Yes", exact: true }).click();
      const answers = page.getByTestId("lost-answers");
      await expect(answers).toBeVisible({ timeout: 15_000 });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await expectLayout(page);

      // Answer each question with its first choice until the helper says where it thinks you are.
      const showMe = page.getByRole("button", { name: "Show me", exact: true });
      for (let i = 0; i < 6 && !(await showMe.isVisible()); i++) {
        if (await page.getByRole("button", { name: "No sign nearby" }).isVisible()) await page.getByRole("button", { name: "No sign nearby" }).click();
        else await answers.getByRole("button").first().click();
      }
      await expect(showMe).toBeVisible();
      await expect(page.getByTestId("lost-thread")).toContainText(/You're most likely|my best guess/);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await expectLayout(page);
    });

    // Not quite at Fulton St asks the same questions, rather than handing a lost rider to the agent (#143).
    test("Not quite inside Fulton St asks where you are", async ({ page }) => {
      const legs = (trip.legs as Array<Record<string, unknown>>).map((l) => (l.kind === "exit"
        ? { ...l, station: { id: "229", name: "Fulton St", lon: -74.00657, lat: 40.70942 }, portal: { lon: -74.00797, lat: 40.71009, type: "Stair", elevatorOnly: false, outage: null, label: "Fulton St & Broadway" }, label: "Use the exit at Fulton St & Broadway" }
        : l));
      const fulton = { ...trip, legs };
      await open(page, [
        { type: "command", command: { type: "showRoute", trip: fulton } },
        { type: "command", command: { type: "openPanel", trip: fulton } },
        { type: "text", text: "Take this route." },
      ]);
      await ask(page, "Plan a trip to Fulton St");
      await page.getByRole("button", { name: "Close trip" }).first().click();
      await page.getByRole("button", { name: "Find exit", exact: true }).click();
      await expect(page.getByTestId("lost-thread")).toContainText("Fulton St");
      await page.getByRole("button", { name: "Not quite", exact: true }).click();
      await expect(page.getByTestId("lost-thread")).toContainText("find where you are in Fulton St");
      await expect(page.getByTestId("lost-answers")).toBeVisible({ timeout: 15_000 });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await expectLayout(page);
    });

    test("home with the transit layers drawn", async ({ page }) => {
      await open(page);
      await expect(page.getByTestId("agent-bar")).toBeVisible();
      await page.waitForTimeout(1000); // the live layers, including the alert marker layers (#647), are mounted
      await expectLayout(page);
    });
  });
}

/**
 * Every panel opens in one place (owner, 2026-11-27, #180): the phone's one bottom sheet, resting on the chat
 * bar, or from 640 px the left card with the chat bar at its foot. Nothing else floats over the map. These run
 * at the layout bar's sizes and at a 768×1024 tablet, which no longer has a layout of its own.
 */
const ONE_PLACE_SIZES = [...SIZES, { name: "tablet", width: 768, height: 1024 }] as const;

// The 2 line's live trains (captured from /api/transit-live, trimmed), moved to now so they run.
const TWO_LINE = JSON.parse(readFileSync(new URL("./fixtures/transit-live-2-line.json", import.meta.url), "utf8")) as {
  at: number; systems: { subway: { at: number; trips: Array<{ stops: Array<[string, number]>; vt: number }> } }; alerts: { at: number };
};
function liveTwoLine(): string {
  const now = Math.floor(Date.now() / 1000);
  const shift = now - Math.min(...TWO_LINE.systems.subway.trips.map((t) => t.vt));
  const d = structuredClone(TWO_LINE);
  d.at = d.systems.subway.at = d.alerts.at = now;
  for (const t of d.systems.subway.trips) { t.vt += shift; t.stops = t.stops.map(([s, at]) => [s, at + shift]); }
  return JSON.stringify(d);
}

/** The view is in the one place: on a phone the full-width sheet on the bar, from 640 px inside the left card. */
async function expectInSheet(page: Page, testId: string) {
  const view = page.getByTestId(testId);
  await expect(view).toBeVisible();
  const v = (await view.boundingBox())!;
  const bar = (await page.getByTestId("agent-bar").boundingBox())!;
  const W = page.viewportSize()!.width;
  if (W < 640) {
    expect(v.x, `${testId} spans the phone`).toBeLessThanOrEqual(1);
    expect(v.x + v.width, `${testId} spans the phone`).toBeGreaterThanOrEqual(W - 1);
    expect(v.y + v.height, `${testId} rests on the chat bar`).toBeLessThanOrEqual(bar.y + 1);
    return;
  }
  const card = (await page.getByTestId("agent-card").boundingBox())!;
  expect(v.x, `${testId} is in the left card`).toBeGreaterThanOrEqual(card.x - 1);
  expect(v.x + v.width, `${testId} is in the left card`).toBeLessThanOrEqual(card.x + card.width + 1);
  expect(v.y + v.height, `${testId} sits above the chat bar`).toBeLessThanOrEqual(bar.y + 1);
  expect(card.x + card.width, "the left card leaves the middle of the map clear").toBeLessThan(W / 2);
}

/** How many sheet views are drawn: there is only ever one. */
const views = (page: Page) => page.locator(".pull-sheet, .side-card");

for (const size of ONE_PLACE_SIZES) {
  test.describe(`one place for panels at ${size.name} ${size.width}×${size.height}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
    });

    test("the idle map: the map style pair at the top right, zoom only from 640 px", async ({ page }) => {
      await open(page);
      const pair = page.getByTestId("map-style-button");
      await expect(pair).toBeVisible();
      await expect(page.getByTestId("locate-button")).toBeVisible();
      const b = (await pair.boundingBox())!;
      expect(b.x + b.width).toBeGreaterThan(size.width - 72);
      expect(b.y).toBeLessThan(80);
      await expect(page.getByTestId("zoom-buttons")).toBeVisible({ visible: size.width >= 640 });
      await expect(page.getByTestId("map-view-switch")).toHaveCount(0);
      await expect(page.getByTestId("compass")).toHaveCount(0);
      if (size.width >= 640) await expect(page.getByTestId("agent-card")).toBeVisible();
      await expectLayout(page);
    });

    test("the map style sheet and More layers", async ({ page }) => {
      await open(page);
      await page.getByTestId("map-style-button").click();
      await expectInSheet(page, "map-style-sheet");
      const sheet = page.getByTestId("map-style-sheet");
      await expect(sheet.getByTestId("map-view-switch").getByRole("radio")).toHaveText(["Map", "3D", "Street"]);
      await expect(sheet.getByTestId("more-layers")).toBeVisible();
      await expectLayout(page);
      await sheet.getByTestId("more-layers").click();
      await expectInSheet(page, "layers-drawer");
      await expect(views(page)).toHaveCount(1);
      await expectLayout(page);
      await page.getByTestId("layers-drawer").getByTestId("sheet-back").click();
      await expect(page.getByTestId("layers-drawer")).toHaveCount(0);
      await expect(sheet).toBeVisible();
    });

    test("a line panel and following one of its trains", async ({ page }) => {
      await open(page, [
        { type: "text", text: "The 2 is running with delays." },
        { type: "actions", actions: [{ kind: "showLine", id: "line:2", label: "See the 2 trains live", route: "2" }] },
      ], async (p) => {
        await p.route("**/api/transit-live*", (r) => r.fulfill({ contentType: "application/json", body: liveTwoLine() }));
        await p.route("**/api/transit", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ bus: false }) }));
      });
      await ask(page, "How is the 2?");
      await page.getByRole("button", { name: "See the 2 trains live" }).click();
      await expectInSheet(page, "line-panel");
      await expect(views(page)).toHaveCount(1);
      await expectLayout(page);
      // The live trains are drawn a moment after the feed lands: ask again until one is there to follow.
      const card = page.getByTestId("follow-card");
      await expect.poll(async () => {
        if (await card.count()) return 1;
        const follow = page.getByTestId("line-panel").getByRole("button", { name: "Follow a train" });
        if (await follow.isVisible()) await follow.click();
        await page.waitForTimeout(500);
        return card.count();
      }, { timeout: slow(30_000) }).toBeGreaterThan(0);
      await expectInSheet(page, "follow-card");
      // Apple Maps' navigation screen: the next stop is a banner at the top, everything else is in the sheet.
      const banner = (await page.getByTestId("follow-heading").boundingBox())!;
      expect(banner.y).toBeLessThan(size.height / 3);
      // On phones the follow sheet starts peeked; tap the header to reveal the tabs and camera switcher.
      const camBar = page.getByTestId("follow-camera-bar");
      if (!(await camBar.isVisible())) await page.getByTestId("follow-line").click();
      await expect(camBar).toBeVisible();
      await expect(camBar.getByRole("radio")).toHaveCount(5);
      await camBar.getByRole("radio", { name: "Chase" }).click();
      await expect(camBar.getByRole("radio", { name: "Chase" })).toHaveAttribute("aria-checked", "true");
      await page.waitForTimeout(800);
      await expectLayout(page);
      await camBar.getByRole("radio", { name: "Front" }).click();
      await expect(camBar.getByRole("radio", { name: "Front" })).toHaveAttribute("aria-checked", "true");
      await page.waitForTimeout(500);
      await expectLayout(page);
      // App settings tab explains Elevators only in plain language.
      await page.getByTestId("follow-tab-settings").click();
      await expect(page.getByText("Plan routes without stairs or escalators")).toBeVisible();
      await expectLayout(page);
    });

    // Owner, 2026-11-27: four time buttons on one row, each with its dates under it (docs/PLAN-notice-walks.md, step 5).
    test("a line panel's four time buttons", async ({ page }) => {
      await page.route("**/api/transit/alerts?from=*", async (r) => {
        const from = Number(new URL(r.request().url()).searchParams.get("from"));
        await r.fulfill({ contentType: "application/json", body: JSON.stringify({ at: from, outages: [], alerts: [{
          id: "lmm:planned_work:wk7", kind: "planned", type: "Planned - Stops Skipped", reroute: true, agency: "MTASBWY", routes: ["7"], stops: [],
          text: "Flushing-bound [7] skips 52 St and 69 St", description: "", start: from, end: from + 3600, period: "", changes: [], skipNames: ["52 St", "69 St"] }] }) });
      });
      await open(page, [
        { type: "text", text: "The 7 is running with delays." },
        { type: "actions", actions: [{ kind: "showLine", id: "line:7", label: "See the 7 trains live", route: "7" }] },
      ]);
      await ask(page, "How is the 7?");
      await page.getByRole("button", { name: "See the 7 trains live" }).click();
      const days = page.getByTestId("line-day");
      await expect(days.getByRole("button")).toHaveCount(4);
      // On wide screens the line panel renders inside agent-card as a transparent .side-card (no nested hard-edged black box on light themes).
      if ((page.viewportSize()?.width ?? 0) >= 640) {
        const bg = await page.getByTestId("line-panel").evaluate((el) => getComputedStyle(el).backgroundColor);
        expect(bg, `side-card background ${bg}`).toMatch(/rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)/);
      }
      // One row: every button shares the first one's top edge.
      const tops = await days.getByRole("button").evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().top)));
      expect(new Set(tops).size).toBe(1);
      for (const k of ["day", "night", "weekendDay", "weekendNight"]) {
        await days.locator(`[data-period="${k}"]`).click();
        await expect(days.locator(`[data-period="${k}"]`)).toHaveAttribute("aria-pressed", "true");
        await expect(page.getByTestId("line-period")).not.toBeEmpty();
        await page.waitForTimeout(300);
        await expectLayout(page);
      }
    });

    // The approved ask flow (docs/design/notice-ask-preview.html): the notice opens in its own smaller sheet, reads
    // its overview, then asks where you are going with a chip per skipped stop.
    test("a notice walk plays each stop by itself, and a tap plays one", async ({ page }) => {
      await openWithSkip(page);
      await page.getByRole("button", { name: "My train" }).click({ timeout: slow(15_000) });
      await page.getByRole("button", { name: /^7 Avenue Express/ }).first().click({ timeout: slow(15_000) });
      const panel = page.getByTestId("line-panel");
      const notice = panel.locator("[data-notice]", { hasText: "skips" });
      await notice.scrollIntoViewIfNeeded();
      await notice.click();
      const walk = page.getByTestId("notice-sheet").getByTestId("notice-walk");
      await expect(walk.getByTestId("notice-say")).toHaveText(/^Downtown 2 trains skip/);
      await expectLayout(page);
      // No question: the chips come up and the first plays by itself.
      await expect(walk.getByRole("button", { name: "Christopher St" })).toHaveAttribute("aria-pressed", "true", { timeout: slow(15_000) });
      await expect(walk.getByTestId("notice-ask").getByRole("button")).toHaveText(["Christopher St", "Houston St"]);
      await expectLayout(page);
      await walk.getByRole("button", { name: "Christopher St" }).click();
      await expect(walk.getByTestId("notice-say")).toHaveText(/^Getting off at Christopher Street-Stonewall/);
      await walk.getByRole("button", { name: "The MTA's words" }).click();
      await expect(walk.getByTestId("notice-mta")).toBeVisible();
      await walk.getByRole("button", { name: "The MTA's words" }).scrollIntoViewIfNeeded();
      await expectLayout(page);
    });

    // Owner, 2026-11-27: the "Skipped" card was horrible; a skipped station opens its notice walk, that station first.
    test("a skipped station opens its notice walk", async ({ page }) => {
      await openWithSkip(page);
      await page.waitForFunction(() => typeof (window as unknown as { __openStation?: unknown }).__openStation === "function", null, { timeout: slow(15_000) });
      await page.evaluate(() => (window as unknown as { __openStation: (s: string, id: string, name: string) => void }).__openStation("subway", "133", "Christopher St-Stonewall"));
      const station = page.getByTestId("details-sheet");
      await expect(station).toBeVisible();
      if (size.width < 640) await station.getByTestId("sheet-grip").click();
      await station.getByTestId("station-skip").first().click();
      const walk = station.getByTestId("skip-walk");
      await expect(walk.getByTestId("notice-say")).toHaveText(/^Downtown 2 trains skip Christopher Street-Stonewall and Houston Street\./);
      await expect(walk.getByTestId("notice-ask").getByRole("button").first()).toHaveText("Christopher St", { timeout: slow(15_000) });
      // The chips are up from the start; the station's own plays once the overview has been said.
      await expect(walk.getByTestId("notice-ask").getByRole("button").first()).toHaveAttribute("aria-pressed", "true", { timeout: slow(20_000) });
      await expectLayout(page);
    });

    // Owner, 2026-11-07: the station sheet and the line sheet stacked and cut each other off. There is one
    // sheet: the line comes up as its next view, Back returns to the station, and Close empties it (#53).
    test("a station, one of its lines, and back", async ({ page }) => {
      const phone = size.width < 640;
      await open(page);
      await page.waitForFunction(() => typeof (window as unknown as { __openStation?: unknown }).__openStation === "function", null, { timeout: slow(15_000) });
      await page.evaluate(() => (window as unknown as { __openStation: (s: string, id: string, name: string) => void }).__openStation("subway", "G13", "Elmhurst Av"));
      const station = page.getByTestId("details-sheet");
      await expectInSheet(page, "details-sheet");
      await expectLayout(page);
      if (phone) await station.getByTestId("sheet-grip").click();
      await page.getByRole("button", { name: "Show only the M line" }).click();
      const line = page.getByTestId("line-panel");
      await expect(line).toBeVisible();
      await expect(station).toHaveCount(0);
      await expect(views(page)).toHaveCount(1);
      await expectLayout(page);

      await line.getByTestId("sheet-back").click();
      await expect(line).toHaveCount(0);
      await expect(station).toBeVisible();
      await expect(page.getByRole("button", { name: "Show only the M line" })).toBeVisible();
      await expect(views(page)).toHaveCount(1);
      await expectLayout(page);

      await page.getByRole("button", { name: "Show only the M line" }).click();
      await expect(views(page)).toHaveCount(1);
      await line.getByRole("button", { name: "Close line" }).click();
      await expect(views(page)).toHaveCount(0);
      await expect(station).toHaveCount(0);
    });
  });
}

test("Escape while typing a follow-up leaves the answer open", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await open(page, [{ type: "text", text: "Bryant Park has the nearest public restroom." }]);
  await ask(page, "Nearest restroom?");
  await expect(page.getByTestId("answer-card")).toBeVisible();
  const box = page.getByLabel("Ask the assistant");
  await box.fill("and is it op");
  await box.press("Escape");
  await expect(page.getByTestId("answer-card")).toBeVisible();
  await box.fill("");
  await box.press("Escape");
  await expect(page.getByTestId("answer-card")).toHaveCount(0);
});

// The QR dialog is a starting point, not a dead end: more-info buttons beside the code (owner, 2026-11-18).
test("the QR panel offers more than a code", async ({ page }) => {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await open(page);
    const card = await openYou(page);
    await pullUp(card);
    await card.getByTestId("qr-button").click();
    const sheet = page.getByTestId("qr-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("img")).toHaveAttribute("alt", "QR code for https://nyc.design-bakery.com/app");
    await expect(sheet.getByTestId("qr-more-presenter")).toBeVisible();
    await expect(sheet.getByTestId("qr-more-record")).toBeVisible();
    await expect(sheet.getByTestId("coming-soon-link")).toBeVisible();
    // The dialog fits its window and every button is a real tap target.
    const fit = await sheet.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const small = Array.from(el.querySelectorAll("a,button")).filter((b) => {
        const t = (b as HTMLElement).getBoundingClientRect();
        return t.width > 0 && (t.width < 24 || t.height < 24);
      }).length;
      return { w: r.width, h: r.height, small };
    });
    expect(fit.w, `QR dialog width at ${size.name}`).toBeLessThanOrEqual(size.width);
    expect(fit.h, `QR dialog height at ${size.name}`).toBeLessThanOrEqual(size.height);
    expect(fit.small, `QR dialog tap targets at ${size.name}`).toBe(0);
    await sheet.getByRole("button", { name: "Close QR code" }).last().click();
    await expect(sheet).toHaveCount(0);
    await expectLayout(page);
  }
  await page.getByTestId("qr-button").click();
  await page.getByTestId("qr-more-presenter").click();
  await expect(page).toHaveURL(/\/present$/);
  await expect(page.getByRole("heading", { name: "Your trip" })).toBeAttached();
});

/**
 * Walking guidance follows the rider on foot (#327, #380): whole route briefly, then close in around you, tilted
 * and turned your way. A drag pauses following and shows Re-center; Re-center resumes it and End returns north-up.
 */
for (const size of SIZES) {
  test(`walking follows you, a drag pauses it and Re-center resumes it at ${size.name} ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    const coords = [[-73.9875, 40.7557], [-73.986, 40.757], [-73.9851, 40.758]];
    const walk = { ...trip, id: "walk-follow", mode: "walk", origin: { label: "7 Av", at: coords[0] }, destination: { label: "Times Square", at: coords[2] }, routes: [], alternatives: [], legs: [{ kind: "walk", label: "Walk to Times Square", coords, durationS: 360, distanceM: 450, turns: [] }] };
    await open(page, [
      { type: "command", command: { type: "showRoute", trip: walk } },
      { type: "command", command: { type: "openPanel", trip: walk } },
    ], async (p) => {
      await p.route("**/routed-foot/route/**", (r) => r.fulfill({ json: { code: "Ok", routes: [{ distance: 450, duration: 360, geometry: { type: "LineString", coordinates: coords }, legs: [{ steps: coords.map((location, i) => ({ distance: 150, name: "W 42 St", maneuver: { location, type: i === 2 ? "arrive" : "depart", bearing_after: 30 } })) }] }] } }));
    });
    await ask(page, "Walk from 7 Av to Times Square");
    await page.getByTestId("trip-go").click();
    await expect(page.getByRole("region", { name: "Walking guidance", exact: true })).toBeVisible();
    if (size.width < 640) {
      const bannerBox = (await page.getByRole("region", { name: "Walking guidance", exact: true }).boundingBox())!;
      expect(bannerBox.height).toBeLessThanOrEqual(46);
    }
    await expect(page.getByRole("link", { name: "Open in Maps" })).toHaveAttribute("href", /google\.com\/maps\/dir|maps\.apple\.com/);
    const cam = () => page.evaluate(() => {
      const m = (window as unknown as { __map: { getZoom(): number; getPitch(): number; isMoving(): boolean } }).__map;
      return { zoom: m.getZoom(), pitch: m.getPitch(), moving: m.isMoving() };
    });
    // After the overview, the camera closes in around you and tilts.
    await expect.poll(async () => { const c = await cam(); return c.pitch > 30 && c.zoom > 17.5 && !c.moving; }, { timeout: slow(15_000) }).toBe(true);
    const recenter = page.getByTestId("recenter-button");
    await expect(recenter).toHaveCount(0);
    // A drag on the clear map pauses following: Re-center takes Locate's place.
    const box = (await page.locator("canvas.maplibregl-canvas").first().boundingBox())!;
    const x = box.x + box.width * (size.width >= 640 ? 0.7 : 0.5), y = box.y + box.height * 0.42;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 30, { steps: 8 });
    await page.mouse.up();
    await expect(recenter).toBeVisible();
    await expect(page.getByTestId("locate-button")).toHaveCount(0);
    await expectLayout(page);
    // Re-center follows you again.
    await recenter.click();
    await expect(recenter).toHaveCount(0);
    await expect(page.getByTestId("locate-button")).toBeVisible();
    await expect.poll(async () => { const c = await cam(); return c.pitch > 30 && !c.moving; }, { timeout: slow(10_000) }).toBe(true);
    // End returns to the flat, north-up map.
    await page.getByRole("button", { name: "End walking guidance" }).click();
    await expect.poll(async () => { const c = await cam(); return c.pitch < 1 && !c.moving; }, { timeout: slow(10_000) }).toBe(true);
  });
}

test("live map layout holds when zoomed in with held and bunched transit vehicles", async ({ page }) => {
  await page.setViewportSize({ width: SIZES[0].width, height: SIZES[0].height });
  await openWithSkip(page);
  await expect(page.getByTestId("agent-bar")).toBeVisible();
  await expectLayout(page);
});

test("rebranded home screen keeps the NYC yellow theme token and clears layout checks", async ({ page }) => {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await open(page);
    await expect(page.getByTestId("agent-bar")).toBeVisible();
    const yellow = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--brand-yellow").trim().toUpperCase());
    expect(yellow).toBe("#F7B500");
    await expectLayout(page);
  }
});

test("Street view shows a non-blocking loading pill under the street bar while cartoon buildings load", async ({ page }) => {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await open(page);
    await page.waitForFunction(() => typeof (window as unknown as { __showView?: unknown }).__showView === "function", undefined, { timeout: slow(15_000) });
    await page.evaluate(() => (window as unknown as { __showView(v: string, at: object, h: number, o: object): void }).__showView("street", { lon: -73.88125, lat: 40.741906 }, 135, { exact: true }));
    await expect(page.getByTestId("walk-bar")).toBeVisible({ timeout: slow(15_000) });
    await expect(page.getByTestId("street-loading-pill")).toHaveText("Loading street details…");
    await expectLayout(page);
  }
});
