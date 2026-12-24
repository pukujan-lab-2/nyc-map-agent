import { describe, expect, it } from "vitest";
import { openState } from "../../lib/openingHours";
import { fetchGoogleHours, googleHoursToOsm, matchPlace, remainingMonthlyBudget, searchRequest, type GPlace } from "./google";
import { placeFloor, placeOpen } from "./routes";

const p = (day: number, open: [number, number], close: [number, number], date?: [number, number, number]) => ({
  open: { day, hour: open[0], minute: open[1], ...(date ? { date: { year: date[0], month: date[1], day: date[2] } } : {}) },
  close: { day: close[0] >= 24 ? (day + 1) % 7 : day, hour: close[0] % 24, minute: close[1] },
});

/** A mall store: Mon–Sat 10–21:30, Sunday 11–19. */
const MALL: GPlace["regularOpeningHours"] = {
  periods: [1, 2, 3, 4, 5, 6].map((d) => p(d, [10, 0], [21, 30])).concat([p(0, [11, 0], [19, 0])]),
};

describe("googleHoursToOsm", () => {
  it("writes one rule per weekday, Monday first", () => {
    expect(googleHoursToOsm({ regularOpeningHours: MALL }, { year: 2026, month: 11, day: 24 })).toBe(
      "Mo 10:00-21:30; Tu 10:00-21:30; We 10:00-21:30; Th 10:00-21:30; Fr 10:00-21:30; Sa 10:00-21:30; Su 11:00-19:00",
    );
  });

  it("is 24/7 for Google's one open-ended period", () => {
    expect(googleHoursToOsm({ regularOpeningHours: { periods: [{ open: { day: 0, hour: 0, minute: 0 } }] } }, { year: 2026, month: 11, day: 24 })).toBe("24/7");
  });

  it("keeps an overnight close and a midnight close readable", () => {
    const bar = { periods: [p(5, [17, 0], [26, 0]), p(6, [17, 0], [24, 0])] };
    const osm = googleHoursToOsm({ regularOpeningHours: bar }, { year: 2026, month: 11, day: 24 })!;
    expect(osm).toContain("Fr 17:00-02:00");
    expect(osm).toContain("Sa 17:00-24:00");
    expect(osm).toContain("Mo off");
  });

  it("is null without hours", () => {
    expect(googleHoursToOsm({}, { year: 2026, month: 11, day: 24 })).toBeNull();
  });

  // Thanksgiving 2026 is Thursday 26 Nov: the mall closes, and Black Friday opens at 6 AM.
  it("lets the current week's dated hours, holidays included, beat the weekday rule", () => {
    const current = {
      periods: [
        p(2, [10, 0], [21, 30], [2026, 11, 24]),
        p(3, [10, 0], [21, 30], [2026, 11, 25]),
        p(5, [6, 0], [23, 0], [2026, 11, 27]),
        p(6, [10, 0], [21, 30], [2026, 11, 28]),
        p(0, [11, 0], [19, 0], [2026, 11, 29]),
        p(1, [10, 0], [21, 30], [2026, 11, 30]),
      ],
    };
    const osm = googleHoursToOsm({ regularOpeningHours: MALL, currentOpeningHours: current }, { year: 2026, month: 11, day: 24 })!;
    expect(osm).toContain("2026 Nov 26 off");
    expect(osm).toContain("2026 Nov 27 06:00-23:00");
    const fetchedAt = "2026-11-24T15:00:00Z";
    // Thanksgiving noon in New York (17:00 UTC): closed, though Thursdays are open.
    expect(openState(osm, { now: new Date("2026-11-26T17:00:00Z"), fetchedAt, staleDays: 7 }).status).toBe("closed");
    // Black Friday 7 AM (12:00 UTC): open, until 11 PM.
    const friday = openState(osm, { now: new Date("2026-11-27T12:00:00Z"), fetchedAt, staleDays: 7 });
    expect(friday.status).toBe("open");
    expect(friday.until).toBe("2026-11-28T04:00:00.000Z");
    // An ordinary Wednesday evening (8 PM New York): open until 9:30 PM.
    expect(openState(osm, { now: new Date("2026-11-26T01:00:00Z"), fetchedAt, staleDays: 7 })).toMatchObject({ status: "open", until: "2026-11-26T02:30:00.000Z" });
  });
});

describe("matchPlace", () => {
  const macys: GPlace = { id: "g1", displayName: { text: "Macy's" }, location: { latitude: 40.73458, longitude: -73.87135 } };
  it("takes the same name close by, apostrophes aside", () => {
    expect(matchPlace("Macys", -73.87136, 40.73458, [macys])?.id).toBe("g1");
    expect(matchPlace("Macy's", -73.87136, 40.73458, [{ ...macys, displayName: { text: "Macy's Queens Center" } }])?.id).toBe("g1");
  });
  it("refuses another name, or the same name across the borough", () => {
    expect(matchPlace("JCPenney", -73.87136, 40.73458, [macys])).toBeNull();
    expect(matchPlace("Macy's", -73.99, 40.75, [macys])).toBeNull();
  });
});

describe("searchRequest", () => {
  it("sends a vault working key through the proxy and a plain key straight to Google", () => {
    const viaVault = searchRequest("octo_tmp_abc", { OCTO_BASE_URL: "https://octo.example/api" });
    expect(viaVault.url).toBe("https://octo.example/api/vault/proxy");
    expect(viaVault.headers["x-octo-target"]).toBe("https://places.googleapis.com/v1/places:searchText");
    const direct = searchRequest("plain", {});
    expect(direct.url).toBe("https://places.googleapis.com/v1/places:searchText");
    expect(direct.headers["x-goog-fieldmask"]).toContain("places.currentOpeningHours");
  });
});

describe("fetchGoogleHours", () => {
  const place = { id: "osm:way/664473522", name: "Macy's", lon: -73.87136, lat: 40.73458 };
  it("stores the hours, Google's own lines and when it asked", async () => {
    const now = new Date("2026-11-24T15:00:00Z");
    const row = await fetchGoogleHours(place, "plain", () => Promise.resolve({
      places: [{ id: "g1", displayName: { text: "Macy's" }, location: { latitude: 40.73458, longitude: -73.87135 }, regularOpeningHours: { ...MALL, weekdayDescriptions: ["Monday: 10:00 AM – 9:30 PM"] } }],
    }), now, {});
    expect(row).toMatchObject({ id: place.id, placeId: "g1", weekdayText: "Monday: 10:00 AM – 9:30 PM", fetchedAt: now.toISOString() });
    expect(row.openingHours).toMatch(/^Mo 10:00-21:30/);
  });
  it("keeps a row with no place when nothing nearby matches, so it waits a week", async () => {
    const row = await fetchGoogleHours(place, "plain", () => Promise.resolve({ places: [] }), new Date(), {});
    expect(row.placeId).toBeNull();
    expect(row.openingHours).toBeNull();
  });
});

describe("placeOpen", () => {
  const now = new Date("2026-11-25T01:00:00Z"); // Tuesday 8 PM in New York
  const fresh = "2026-11-24T15:00:00Z";
  it("prefers OpenStreetMap's hours to our own Google copy", () => {
    expect(placeOpen({ opening_hours: "Mo-Su 07:00-19:00", refreshed_at: fresh, google_hours: "24/7", google_fetched_at: fresh }, now)).toMatchObject({ hoursSource: "openstreetmap", open: { status: "closed" } });
  });
  it("puts Google's hours from the shared scrape first, when read this week (Brooklyn Diner, 2026-11-29)", () => {
    const sunday = new Date("2026-11-30T03:30:00Z"); // Sunday 10:30 PM in New York
    const osm = { opening_hours: "Mo,Su 08:00-23:00; Tu-Sa 08:00-24:00", refreshed_at: "2026-11-29T15:00:00Z", google_hours: null, google_fetched_at: null };
    expect(placeOpen(osm, sunday).open.status).toBe("open");
    const scrape = { openingHours: "Mo 08:00-22:00; Tu 08:00-22:00; We 08:00-22:00; Th 08:00-23:00; Fr 08:00-23:00; Sa 08:00-23:00; Su 08:00-22:00", detailedAt: "2026-11-29T20:00:00Z" };
    expect(placeOpen(osm, sunday, scrape)).toMatchObject({ hoursSource: "google", open: { status: "closed" } });
    // Read 18 days ago: still trusted inside the 90-day window.
    expect(placeOpen(osm, sunday, { ...scrape, detailedAt: "2026-11-12T20:00:00Z" })).toMatchObject({ hoursSource: "google", open: { status: "closed" } });
    // Read over 90 days ago: falls back to OpenStreetMap's.
    expect(placeOpen(osm, sunday, { ...scrape, detailedAt: "2026-08-20T20:00:00Z" }).hoursSource).toBe("openstreetmap");
  });
  it("fills missing hours from Google", () => {
    expect(placeOpen({ opening_hours: null, refreshed_at: fresh, google_hours: "Mo-Su 10:00-21:30", google_fetched_at: fresh }, now)).toMatchObject({ hoursSource: "google", open: { status: "open" } });
  });
  it("keeps Google copies up to 90 days and marks copies older than 90 days stale", () => {
    expect(placeOpen({ opening_hours: null, refreshed_at: fresh, google_hours: "24/7", google_fetched_at: "2026-11-08T15:00:00Z" }, now)).toMatchObject({ hoursSource: "google", open: { status: "open" } });
    expect(placeOpen({ opening_hours: null, refreshed_at: fresh, google_hours: "24/7", google_fetched_at: "2026-08-01T15:00:00Z" }, now)).toMatchObject({ hoursSource: "google", open: { status: "unknown", reason: "stale" } });
  });
  it("caps monthly Google Places lookups strictly under the free-tier limit", () => {
    expect(remainingMonthlyBudget(0, 900, 150)).toBe(150);
    expect(remainingMonthlyBudget(820, 900, 150)).toBe(80);
    expect(remainingMonthlyBudget(900, 900, 150)).toBe(0);
    expect(remainingMonthlyBudget(950, 900, 150)).toBe(0);
  });
  it("is unknown, missing, when neither has hours", () => {
    expect(placeOpen({ opening_hours: null, refreshed_at: fresh, google_hours: null, google_fetched_at: null }, now)).toMatchObject({ hoursSource: null, open: { status: "unknown", reason: "missing" } });
  });
});

describe("Google's located in", () => {
  const place = { id: "osm:node/7", name: "Sephora", lon: -73.8696, lat: 40.7346 };
  it("names the mall a store is in, asking Google once per mall", async () => {
    const calls: string[] = [];
    const post = (url: string, _headers: Record<string, string>, body?: unknown) => {
      calls.push(body === undefined ? `GET ${url}` : `POST ${url}`);
      if (body === undefined) return Promise.resolve({ displayName: { text: "Queens Center" } });
      return Promise.resolve({ places: [{ id: "g7", displayName: { text: "Sephora" }, location: { latitude: 40.7346, longitude: -73.8696 }, containingPlaces: [{ id: "mall1" }] }] });
    };
    const names = new Map<string, string | null>();
    const a = await fetchGoogleHours(place, "plain", post, new Date(), {}, names);
    const b = await fetchGoogleHours({ ...place, id: "osm:node/8" }, "plain", post, new Date(), {}, names);
    expect([a.locatedIn, b.locatedIn]).toEqual(["Queens Center", "Queens Center"]);
    expect(calls.filter((c) => c.startsWith("GET"))).toEqual(["GET https://places.googleapis.com/v1/places/mall1"]);
  });
});

describe("placeFloor", () => {
  const osm = { level: 1, label: "Level 2", inside: null, near: null, building: null };
  it("keeps OpenStreetMap's floor and fills only what it is inside from Google", () => {
    expect(placeFloor({ floor: osm, google_located_in: "Queens Center" })).toEqual({ ...osm, inside: "Queens Center" });
    expect(placeFloor({ floor: { ...osm, inside: "Macy's" }, google_located_in: "Queens Center" })?.inside).toBe("Macy's");
  });
  it("reads a jsonb column sent back as text", () => {
    expect(placeFloor({ floor: JSON.stringify(osm), google_located_in: null })).toEqual(osm);
  });
  it("has no floor from Google alone, only the building", () => {
    expect(placeFloor({ floor: null, google_located_in: "Queens Center" })).toEqual({ level: null, label: null, inside: "Queens Center", near: null, building: null });
    expect(placeFloor({ floor: null, google_located_in: null })).toBeNull();
  });
});
