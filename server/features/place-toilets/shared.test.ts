import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../api/_lib/octo", async (orig) => ({ ...(await orig<typeof import("../../../api/_lib/octo")>()), octoQuery: vi.fn() }));
const { octoQuery } = await import("../../../api/_lib/octo");
const { indexShared, isKnown, kindOf, resetSharedCache, sharedConfig, sharedMatch, sharedPlaces, storedFrom, toFeature, weekdayLinesToOsm } = await import("./shared");

const nn = " ";
// Rows as the shared scrape had them on 2026-11-30.
const jollibee = {
  natural_key: "jollibee|1500 broadway street, times sq",
  name: "Jollibee",
  category: "Fast food restaurant",
  address: "1500 Broadway Street, Times Sq",
  latitude: 40.75689,
  longitude: -73.98588,
  hours: [],
  amenities: [],
  restroom_confidence: "high",
  detailed_at: null,
  changed_at: "2026-11-30T00:43:23.107Z",
};
const bubba = {
  ...jollibee,
  natural_key: "bubba gump shrimp co.|1501 broadway",
  name: "Bubba Gump Shrimp Co.",
  category: "Seafood restaurant",
  address: "1501 Broadway",
  latitude: 40.75721,
  longitude: -73.98637,
  hours: ["Monday", "Tuesday", "Wednesday"].map((d) => `${d}: 10${nn}AM–11${nn}PM`).concat(["Thursday", "Friday", "Saturday"].map((d) => `${d}: 10${nn}AM–12${nn}AM`), [`Sunday: 10${nn}AM–11${nn}PM`]),
  amenities: ["Wheelchair accessible entrance", "Wheelchair accessible restroom"],
  restroom_confidence: "confirmed",
  detailed_at: "2026-11-30T06:12:49.546Z",
};

describe("turning Google's weekday lines into opening hours", () => {
  it("reads plain days, midnight closes and the scrape's closed day", () => {
    expect(weekdayLinesToOsm(bubba.hours)).toBe("Mo 10:00-23:00; Tu 10:00-23:00; We 10:00-23:00; Th 10:00-24:00; Fr 10:00-24:00; Sa 10:00-24:00; Su 10:00-23:00");
    const whitney = ["Monday: 10:30 AM–6 PM", "Tuesday: —", "Wednesday: 10:30 AM–6 PM", "Thursday: 10:30 AM–6 PM", "Friday: 10:30 AM–10 PM", "Saturday: 10:30 AM–6 PM", "Sunday: 10:30 AM–6 PM"];
    expect(weekdayLinesToOsm(whitney)).toMatch(/^Mo 10:30-18:00; Tu off; /);
  });
  it("gives an evening range the end's PM, and keeps a past-midnight close on its clock", () => {
    const lines = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((d) => `${d}: 3–9 PM, 10 PM–2 AM`);
    expect(weekdayLinesToOsm(lines)).toContain("Mo 15:00-21:00,22:00-02:00");
  });
  it("says nothing when every day is a dash, or a line cannot be read", () => {
    expect(weekdayLinesToOsm(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((d) => `${d}: —`))).toBeNull();
    expect(weekdayLinesToOsm(["Monday: by appointment"])).toBeNull();
    expect(weekdayLinesToOsm([])).toBeNull();
  });
});

describe("which shared rows the app shows", () => {
  it("keeps the Times Square Jollibee as a likely restroom, and Bubba Gump as confirmed by Google's tag", () => {
    expect(storedFrom(jollibee)).toMatchObject({ id: "shared:jollibee|1500 broadway street, times sq", kind: "fast_food", restroom: "likely", openingHours: null });
    expect(storedFrom(bubba)).toMatchObject({ restroom: "confirmed", kind: "restaurant" });
  });
  it("does not count a public restroom nearby as a place's own (Fuji Foods by the library, 2026-11-30)", () => {
    const fuji = { ...jollibee, natural_key: "fuji foods|86 broadway", name: "Fuji Foods", restroom_confidence: "high", restroom_basis: "nyc_public_restroom_nearby: Elmhurst Library, QPL (147m)" };
    expect(storedFrom(fuji)).toBeNull();
    expect(storedFrom({ ...fuji, amenities: ["Wheelchair accessible restroom"] })?.restroom).toBe("confirmed");
  });
  it("leaves out places outside the city and ones the scrape thinks unlikely", () => {
    expect(storedFrom({ ...jollibee, latitude: 35.4 })).toBeNull();
    expect(storedFrom({ ...jollibee, restroom_confidence: "low" })).toBeNull();
  });
  it("excludes Times Square ALDI even when marked confirmed, without touching similarly named restaurants", () => {
    const aldi = {
      ...jollibee,
      natural_key: "aldi|311 w 42nd st",
      name: "ALDI",
      category: "Supermarket",
      address: "311 W 42nd St",
      latitude: 40.757784,
      longitude: -73.990494,
      restroom_confidence: "confirmed",
    };
    const grimaldis = {
      ...jollibee,
      natural_key: "grimaldi's pizzeria|1 front st",
      name: "Grimaldi's Pizzeria",
      category: "Pizza restaurant",
      address: "1 Front St",
      latitude: 40.7026459,
      longitude: -73.993247,
      restroom_confidence: "confirmed",
    };
    expect(storedFrom(aldi)).toBeNull();
    expect(storedFrom(grimaldis)?.name).toBe("Grimaldi's Pizzeria");
  });
  it("drops untagged grocery and bodega guesses while keeping tagged non-ALDI supermarkets", () => {
    const bodega = {
      ...jollibee,
      natural_key: "238 corner bodega|5818 broadway",
      name: "238 Corner Bodega",
      category: "Grocery store",
      restroom_confidence: "likely",
      amenities: [],
    };
    const taggedMarket = {
      ...jollibee,
      natural_key: "whole foods market|1095 6th ave",
      name: "Whole Foods Market",
      category: "Supermarket",
      restroom_confidence: "confirmed",
      amenities: ["Restroom"],
    };
    expect(storedFrom(bodega)).toBeNull();
    expect(storedFrom(taggedMarket)?.restroom).toBe("confirmed");
  });
  it("hides non-walk-in and small retail categories at read time while keeping gyms and big walk-in venues", () => {
    const droppedRows = [
      { ...bubba, natural_key: "ind|1", name: "Industrious", category: "Coworking space" },
      { ...bubba, natural_key: "pt|1", name: "JAG Physical Therapy", category: "Physical therapy clinic" },
      { ...bubba, natural_key: "del|1", name: "Burgerland", category: "Delivery Restaurant" },
      { ...bubba, natural_key: "disc|1", name: "Bargain Land", category: "Discount store" },
      { ...bubba, natural_key: "can|1", name: "Awake Cannabis Club", category: "Cannabis store" },
      { ...bubba, natural_key: "shoe|1", name: "JD Sports", category: "Shoe store" },
      { ...bubba, natural_key: "apt|1", name: "Chelsea 1br w doorman lounge nr food hall NYC-1196 - One-Bedroom Apartment", category: "Market" },
    ];
    for (const row of droppedRows) expect(storedFrom(row), row.name).toBeNull();

    const keptRows = [
      { ...bubba, natural_key: "chelsea piers|1", name: "Chelsea Piers Fitness", category: "Fitness center" },
      { ...bubba, natural_key: "24h|1", name: "24 Hour Fitness", category: "Gym" },
      { ...bubba, natural_key: "bodyrok|1", name: "BODYROK Chelsea", category: "Pilates studio" },
      { ...bubba, natural_key: "liq|1", name: "Freedom Wine Cellar", category: "Liquor store" },
      { ...bubba, natural_key: "deli|1", name: "Apple Gourmet Deli LIC", category: "Deli" },
      { ...bubba, natural_key: "bloom|1", name: "Bloomingdale's", category: "Department store" },
      { ...bubba, natural_key: "mall|1", name: "Queens Center", category: "Shopping mall" },
      { ...bubba, natural_key: "amc|1", name: "AMC Empire 25", category: "Movie theater" },
      { ...bubba, natural_key: "lib|1", name: "Bloomingdale Library", category: "Public library" },
      { ...bubba, natural_key: "chelsea|1", name: "CHELSEA MARKET", category: "Food court" },
    ];
    for (const row of keptRows) expect(storedFrom(row)?.name, row.name).toBe(row.name);
  });
  it("names the kind from Google's category", () => {
    expect(kindOf("Coffee shop")).toBe("cafe");
    expect(kindOf("Cocktail bar")).toBe("bar");
    expect(kindOf("Pizza restaurant")).toBe("fast_food");
    expect(kindOf("Belgian restaurant")).toBe("restaurant");
    expect(kindOf("Gym")).toBe("shop");
  });
  it("drops a place we already have from OpenStreetMap a few doors away, and not a namesake across town", () => {
    const s = storedFrom(jollibee)!;
    expect(isKnown(s, [{ name: "Jollibee Times Square", lon: -73.9859, lat: 40.7569 }])).toBe(true);
    expect(isKnown(s, [{ name: "Jollibee", lon: -73.99116, lat: 40.75577 }])).toBe(false);
  });
  it("finds the shared row for one of ours, by name and place", () => {
    const index = indexShared([storedFrom(jollibee)!, storedFrom(bubba)!]);
    expect(sharedMatch({ name: "Bubba Gump Shrimp Company", lon: -73.9864, lat: 40.7572 }, index)?.name).toBe("Bubba Gump Shrimp Co.");
    expect(sharedMatch({ name: "Hard Rock Cafe", lon: -73.9864, lat: 40.7572 }, index)).toBeNull();
  });
  it("works out open now from the hours, and leaves `open` out when there are none", () => {
    const sundayNight = new Date("2026-11-30T03:30:00Z"); // Sunday 10:30 PM in New York
    expect(toFeature(storedFrom(bubba)!, sundayNight).properties.open?.status).toBe("open");
    expect(toFeature(storedFrom(jollibee)!, sundayNight).properties.open).toBeUndefined();
  });
  it("reads Elm Roastery's day-keyed hours object and hours_observed_at timestamp", () => {
    const elmRoastery = {
      ...jollibee,
      natural_key: "elm roastery|83-30a broadway",
      name: "Elm Roastery",
      category: "Cafe",
      address: "83-30A Broadway",
      latitude: 40.7403757,
      longitude: -73.8792728,
      hours: {
        Friday: "7 AM–7 PM",
        Monday: "7 AM–7 PM",
        Sunday: "8 AM–7 PM",
        Tuesday: "7 AM–7 PM",
        Saturday: "8 AM–7 PM",
        Thursday: "7 AM–7 PM",
        Wednesday: "7 AM–7 PM",
      },
      amenities: ["Wheelchair accessible restroom"],
      restroom_confidence: "confirmed",
      detailed_at: null,
      hours_observed_at: "2026-12-05T10:01:50.012Z",
      changed_at: "2026-12-05T10:01:50.012Z",
    };
    const s = storedFrom(elmRoastery)!;
    expect(s.openingHours).toBe("Mo 07:00-19:00; Tu 07:00-19:00; We 07:00-19:00; Th 07:00-19:00; Fr 07:00-19:00; Sa 08:00-19:00; Su 08:00-19:00");
    expect(s.detailedAt).toBe("2026-12-05T10:01:50.012Z");
    expect(toFeature(s, new Date("2026-12-08T03:27:00Z")).properties.open?.status).toBe("closed"); // Mon 10:27 PM ET
    expect(toFeature(s, new Date("2026-12-07T15:00:00Z")).properties.open?.status).toBe("open"); // Mon 10:00 AM ET
    // 18 days after the shared feed last checked Elm Roastery: still trusted inside the 90-day window.
    expect(toFeature(s, new Date("2026-12-24T04:35:00Z")).properties.open?.status).toBe("closed"); // Wed 11:35 PM ET
  });
  it("reads Open 24 hours, Closed, and dash inside hour objects, and rejects partial objects", () => {
    expect(weekdayLinesToOsm({
      Monday: "8 AM–11 PM",
      Tuesday: "Closed",
      Wednesday: "8 AM–11 PM",
      Thursday: "8 AM–11 PM",
      Friday: "8 AM–11:30 PM",
      Saturday: "Open 24 hours",
      Sunday: "—",
    })).toBe("Mo 08:00-23:00; Tu off; We 08:00-23:00; Th 08:00-23:00; Fr 08:00-23:30; Sa 00:00-24:00; Su off");
    expect(weekdayLinesToOsm({ Monday: "7 AM–7 PM", Tuesday: "7 AM–7 PM" })).toBeNull();
  });
  it("drops permanently closed rows and picks the newer timestamp between detailed_at and hours_observed_at", () => {
    expect(storedFrom({ ...bubba, permanently_closed: true })).toBeNull();
    const s = storedFrom({
      ...bubba,
      detailed_at: "2026-11-30T06:12:49.546Z",
      hours_observed_at: "2026-12-06T02:50:04.107Z",
    })!;
    expect(s.detailedAt).toBe("2026-12-06T02:50:04.107Z");
  });
});

describe("reading the shared workspace", () => {
  afterEach(() => {
    resetSharedCache();
    vi.mocked(octoQuery).mockReset();
  });
  const config = sharedConfig({ OCTO_RESTROOMS_API_KEY: "k", OCTO_RESTROOMS_WORKSPACE_ID: "w" })!;

  it("is off without its key", () => {
    expect(sharedConfig({})).toBeNull();
  });
  it("reads everything first, then only what changed, and keeps the last copy when a read fails", async () => {
    const q = vi.mocked(octoQuery);
    q.mockResolvedValueOnce({ rows: [jollibee], columns: [], rowCount: 1 } as never);
    expect((await sharedPlaces(config, 1_000)).map((s) => s.name)).toEqual(["Jollibee"]);
    expect(q.mock.calls[0][1]).toEqual([]);

    q.mockResolvedValueOnce({ rows: [bubba], columns: [], rowCount: 1 } as never);
    await sharedPlaces(config, 1_000 + 16 * 60_000);
    await vi.waitFor(async () => expect((await sharedPlaces(config, 1_000 + 16 * 60_000)).length).toBe(2));
    expect(q.mock.calls[1][1]).toEqual(["2026-11-30T00:43:23.107Z"]);

    q.mockRejectedValueOnce(new Error("down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await sharedPlaces(config, 1_000 + 32 * 60_000);
    await vi.waitFor(() => expect(err).toHaveBeenCalled());
    expect((await sharedPlaces(config, 1_000 + 33 * 60_000)).length).toBe(2);
    err.mockRestore();
  });
  it("warns if a full read sees raw hours on rows that all parse to null", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(octoQuery).mockResolvedValueOnce({
      rows: [{ ...jollibee, hours: { Monday: "by appointment" } }],
      columns: [],
      rowCount: 1,
    } as never);
    await sharedPlaces(config, 1_000);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("upstream hours schema may have changed"));
    warn.mockRestore();
  });
});
