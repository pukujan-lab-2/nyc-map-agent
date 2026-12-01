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
});
