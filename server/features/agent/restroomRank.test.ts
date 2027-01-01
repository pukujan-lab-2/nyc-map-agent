import { afterEach, describe, expect, it } from "vitest";
import { rankRestroomPlaces, rankedRestrooms, setRestroomSources, type RestroomPlace } from "./services";

// Times Square at 10:46 PM on Sunday 2026-11-29, where the owner stood.
const here: [number, number] = [-73.9864, 40.7567];
const night = new Date("2026-11-30T03:46:00Z");
const open = { status: "open", until: "2026-11-30T06:00:00Z", opensAt: null, reason: null };
const closed = { status: "closed", until: null, opensAt: "2026-11-30T12:00:00Z", reason: null };
const place = (group: RestroomPlace["group"], name: string, lon: number, lat: number, props: Record<string, unknown> = {}): RestroomPlace => ({ group, lon, lat, props: { id: `${group}:${name}`, name, ...props } });

const jollibee = place("shared", "Jollibee", -73.98588, 40.75689, { restroom: "confirmed", open, address: "1500 Broadway" });
const burgerBox = place("shared", "Burger Box", -73.9866, 40.7568, { restroom: "likely" });
const brooklynDiner = place("business", "Brooklyn Diner", -73.98561, 40.75658, { open: closed });
const station = place("station", "Times Sq-42 St/Port Authority Bus Terminal station", -73.9875808, 40.755746, { fee: false, open: closed, operator: "MTA New York City Transit" });
const bryant = place("public", "Bryant Park", -73.9837, 40.7536, { open: closed });

describe("the chat's restroom answer ranks what the app shows", () => {
  afterEach(() => setRestroomSources(null));
  it("sends the owner to Jollibee that Sunday night, never to a closed diner or station", () => {
    const spots = rankRestroomPlaces([burgerBox, brooklynDiner, station, bryant, jollibee], here, {}, night);
    expect(spots[0]).toMatchObject({ name: "Jollibee", kind: "business", access: "Has a restroom · may be customers only", openNow: true });
    expect(spots.map((s) => s.name)).toEqual(["Jollibee", "Burger Box"]);
    expect(spots[1]).toMatchObject({ kind: "likely", access: "Likely has a restroom", openNow: null });
  });
  it("puts a free station restroom first when it is open", () => {
    const day = new Date("2026-11-30T15:00:00Z");
    const spots = rankRestroomPlaces([jollibee, { ...station, props: { ...station.props, open: { ...open, until: "2026-11-30T17:00:00Z" } } }], here, {}, day);
    expect(spots[0]).toMatchObject({ kind: "station", access: "Public · free, inside the station" });
  });
  it("drops a place riders lately could not use while another is near", () => {
    const starbucks = place("business", "Starbucks", -73.9864, 40.7567, { open });
    const spots = rankRestroomPlaces([starbucks, jollibee], here, { "business:Starbucks": { confirmedAt: null, warn: true } }, night);
    expect(spots.map((s) => s.name)).toEqual(["Jollibee"]);
  });
  it("reads the sources the server wires in, with riders' answers", async () => {
    setRestroomSources(
      () => Promise.resolve([jollibee, burgerBox]),
      (ids) => {
        expect(ids).toContain("shared:Jollibee");
        return Promise.resolve({});
      },
    );
    expect((await rankedRestrooms(here, 3, night))?.[0].name).toBe("Jollibee");
  });
  it("puts a restroom right at your feet ahead of a farther 1-minute place earlier in the alphabet", () => {
    const rightAtFeet = place("business", "Zed Cafe", here[0] + 0.00005, here[1], { open });
    const fartherAlpha = place("public", "Alpha Toilet", here[0] + 0.0009, here[1], { open });
    const spots = rankRestroomPlaces([fartherAlpha, rightAtFeet], here, {}, night);
    expect(spots.map((s) => s.name)).toEqual(["Zed Cafe", "Alpha Toilet"]);
  });
  it("labels gyms and fitness studios as may be members only in chat answers", () => {
    const confirmedGym = place("shared", "Equinox", here[0] + 0.0002, here[1], { category: "Gym", restroom: "confirmed", open });
    const likelyStudio = place("shared", "Pilates Spot", here[0] + 0.001, here[1], { category: "Pilates studio", restroom: "likely", open });
    const spots = rankRestroomPlaces([likelyStudio, confirmedGym], here, {}, night);
    expect(spots[0].access).toBe("Has a restroom · may be members only");
    expect(spots[1].access).toBe("Likely has a restroom · may be members only");
  });
});
