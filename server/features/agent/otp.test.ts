import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodePolyline, itineraryToTrip, rankItineraries, stopName, type OtpItinerary } from "./otp";
import { serviceChanges } from "../../../src/lib/transit/serviceChanges";
import { planTrip } from "./plan";
import { tripBrief } from "./trip";
import type { Station, StationEntrances, TransitPlanner } from "./transit";

// planTrip also asks the weather, the weather alerts and the walking router; offline, those fall back, so no test
// here waits on a live site (the shared CI runners timed out on them).
beforeEach(() => { vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline")))); });
afterEach(() => { vi.unstubAllGlobals(); });
const noStations: StationEntrances = { stations: () => Promise.resolve([]), entrances: () => Promise.resolve([]) };
const t = (h: string) => `2026-10-23T${h}:00-04:00`;
const pt = (name: string, lon: number, lat: number, stop = false) => ({ name, lon, lat, stop: stop ? { gtfsId: `X:${name}`, name } : null });
const time = (h: string) => ({ scheduledTime: t(h), estimated: null });
function walk(a: ReturnType<typeof pt>, b: ReturnType<typeof pt>, s: string, e: string) {
  return { mode: "WALK", duration: 300, distance: 400, start: time(s), end: time(e), from: a, to: b, route: null, legGeometry: null, intermediateStops: null, steps: [] };
}
function ride(route: string, mode: string, a: ReturnType<typeof pt>, b: ReturnType<typeof pt>, s: string, e: string, n = 3) {
  return { mode, duration: 1800, distance: 9000, realTime: false, headsign: "Rockaway Park", start: time(s), end: time(e), from: a, to: b,
    route: { gtfsId: `F:${route}`, shortName: route, longName: null as string | null, color: "0039A6" }, legGeometry: null,
    intermediateStops: Array.from({ length: n }, (_, i) => ({ name: `S${i}`, lat: 40.6, lon: -73.8 })), steps: [] };
}
const home = pt("Origin", -73.882, 40.742), beach = pt("Destination", -73.8197, 40.5833);
const busIt: OtpItinerary = { start: t("09:02"), end: t("10:00"), duration: 3480, numberOfTransfers: 0, walkDistance: 800, legs: [
  walk(home, pt("Broadway/Elmhurst Av", -73.881, 40.743, true), "09:02", "09:07"),
  ride("Q53-SBS", "BUS", pt("Broadway/Elmhurst Av", -73.881, 40.743, true), pt("Beach 98 St", -73.82, 40.585, true), "09:10", "09:52", 12),
  walk(pt("Beach 98 St", -73.82, 40.585, true), beach, "09:52", "10:00"),
] };
const subIt: OtpItinerary = { ...busIt, end: t("10:20"), numberOfTransfers: 1, legs: [
  walk(home, pt("Elmhurst Av", -73.882, 40.742, true), "09:00", "09:04"),
  ride("R", "SUBWAY", pt("Elmhurst Av", -73.882, 40.742, true), pt("Jay St", -73.98, 40.69, true), "09:05", "09:40"),
  ride("A", "SUBWAY", pt("Jay St", -73.98, 40.69, true), pt("Beach 98 St", -73.82, 40.585, true), "09:45", "10:12"),
  walk(pt("Beach 98 St", -73.82, 40.585, true), beach, "10:12", "10:20"),
] };

describe("OTP glue", () => {
  // Live, 2026-11-13: the exit leg named Fulton St by the MTA's number "412", which the app's station
  // list has as 170 St, so the where-am-I helper thought the rider was 15 km from Fulton St (#143).
  it("names the exit station by its GTFS stop id, the id the app's station list uses", async () => {
    const fulton: Station = { id: "412", complexId: "628", gtfsId: "418", name: "Fulton St", routes: ["4", "5"], structure: "Subway", at: [-74.00951, 40.71037] };
    const src: StationEntrances = { stations: () => Promise.resolve([fulton]), entrances: () => Promise.resolve([]) };
    const gc = pt("Grand Central-42 St", -73.9768, 40.7518, true), fs = pt("Fulton St", -74.00951, 40.71037, true);
    const it5: OtpItinerary = { start: t("10:00"), end: t("10:30"), duration: 1800, numberOfTransfers: 0, walkDistance: 0, legs: [
      ride("5", "SUBWAY", gc, fs, "10:00", "10:20"), walk(fs, pt("Destination", -74.0085, 40.7102), "10:20", "10:25")] };
    const trip = await itineraryToTrip(it5, { label: "Grand Central", at: [-73.9772, 40.7527] }, { label: "Fulton St station", at: [-74.0085, 40.7102] }, src);
    const exit = trip.legs.find((l) => l.kind === "exit");
    expect(exit && exit.kind === "exit" ? exit.station?.id : null).toBe("418");
  });

  it("decodes a Google polyline as [lon, lat]", () => {
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC")).toEqual([[-120.2, 38.5], [-120.95, 40.7]]);
  });
  it("title-cases upper-case bus stop names", () => {
    expect(stopName("ROCKAWAY BEACH BLVD/BEACH 96 ST")).toBe("Rockaway Beach Blvd/Beach 96 St");
    expect(stopName("Jay St-MetroTech")).toBe("Jay St-MetroTech");
  });
  it("ranks by arrival, then transfers, then walking, one per route sequence", () => {
    const sameArrival = { ...subIt, end: busIt.end };
    expect(rankItineraries([subIt, busIt, { ...busIt }]).map((i) => i.end)).toEqual([busIt.end, subIt.end]);
    expect(rankItineraries([sameArrival, busIt])[0]).toBe(busIt);
  });
  it("keeps only the subway or the bus when asked, and puts the shortest walk first for least walking", () => {
    expect(rankItineraries([subIt, busIt], 3, false, "subway")).toEqual([subIt]);
    expect(rankItineraries([subIt, busIt], 3, false, "bus")).toEqual([busIt]);
    const shortWalk = { ...subIt, walkDistance: 200 };
    expect(rankItineraries([busIt, shortWalk], 3, false, "less-walking")[0]).toBe(shortWalk);
  });
  it("maps a bus leg with bullet, stops and a final walk FROM the stop", async () => {
    const trip = await itineraryToTrip(busIt, { label: "Elmhurst Av", at: [-73.882, 40.742] }, { label: "Rockaway Beach", at: [-73.8197, 40.5833] }, noStations);
    const r = trip.legs.find((l) => l.kind === "ride");
    expect(r).toMatchObject({ route: "Q53+", mode: "bus", fromStop: "Broadway/Elmhurst Av", toStop: "Beach 98 St", numStops: 13 });
    expect(trip.legs.at(-1)?.label).toBe("Walk from Beach 98 St to Rockaway Beach");
    expect(trip.arriveIso).toBe("2026-10-23T10:00");
  });
  it("names ferry legs by route name", async () => {
    const f = ride("RS", "FERRY", pt("Wall St/Pier 11", -74.006, 40.703, true), pt("Rockaway", -73.83, 40.58, true), "09:04", "10:05", 3);
    f.route = { ...f.route, longName: "Rockaway" };
    const it2: OtpItinerary = { ...busIt, legs: [f] };
    const trip = await itineraryToTrip(it2, { label: "A", at: [-74, 40.7] }, { label: "B", at: [-73.83, 40.58] }, noStations);
    expect(trip.legs[0]).toMatchObject({ kind: "ride", mode: "ferry", route: "Rockaway", label: "Rockaway ferry Wall St/Pier 11 → Rockaway (toward Rockaway Park)" });
  });
  it("returns alternatives and falls back to the subway router when OTP is down", async () => {
    const o = { label: "A", at: [-73.882, 40.742] as [number, number] }, d = { label: "B", at: [-73.8197, 40.5833] as [number, number] };
    const ok = await planTrip(o, d, "2026-10-23T09:00", false, { otp: { plan: () => Promise.resolve([subIt, busIt]) }, entrances: noStations });
    expect(ok.planner).toBe("otp");
    expect(ok.routes).toEqual(["Q53+"]);
    expect(ok.alternatives.map((a) => a.routes)).toEqual([["R", "A"]]);
    const none: TransitPlanner = { plan: () => Promise.resolve(null) };
    const down = await planTrip(o, d, "2026-10-23T09:00", false, { otp: { plan: () => Promise.reject(new Error("down")) }, planner: none, entrances: noStations });
    expect(down.planner).toBe("fallback");
  });
  // Owner, 2026-10-27: a weekend Flushing trip went down the 7 with no word about the 7's work that day.
  it("flags a trip whose get-off station the line skips that day, ranks it last and offers the bus", async () => {
    const st7 = (name: string, lon: number, lat: number): Station => ({ id: name, complexId: name, name, routes: ["7"], structure: "Elevated", at: [lon, lat] });
    const stations = [st7("Flushing-Main St", -73.8303, 40.7596), st7("Mets-Willets Point", -73.8456, 40.7546), st7("Junction Blvd", -73.8692, 40.7491), st7("Grand Central-42 St", -73.9768, 40.7514)];
    const ents: StationEntrances = { stations: () => Promise.resolve(stations), entrances: () => Promise.resolve([]) };
    const gc = pt("Grand Central-42 St", -73.9768, 40.7514, true), main = pt("Flushing-Main St", -73.8303, 40.7596, true);
    const seven: OtpItinerary = { start: t("10:00"), end: t("10:40"), duration: 2400, numberOfTransfers: 0, walkDistance: 300, legs: [
      walk(pt("Origin", -73.978, 40.752), gc, "10:00", "10:03"), ride("7", "SUBWAY", gc, main, "10:05", "10:38"), walk(main, pt("Destination", -73.83, 40.76), "10:38", "10:40")] };
    const changes = serviceChanges({ id: "w", routes: ["7"], text: "In Queens, no [7] at Flushing-Main St" });
    const asked: string[] = [];
    const trip = await planTrip({ label: "A", at: [-73.978, 40.752] }, { label: "B", at: [-73.83, 40.76] }, "2026-11-14T10:00", false,
      { otp: { plan: (_o, _d, _l, _a, prefer) => { asked.push(prefer ?? "fastest"); return Promise.resolve(prefer === "bus" ? [busIt] : [seven]); } }, entrances: ents, changes });
    expect(asked).toEqual(["fastest", "bus"]);
    expect(trip.routes).toEqual(["Q53+"]);
    expect(trip.impacts).toEqual([{ route: "7", text: "Why not the 7: The 7 won't stop at Flushing-Main St, so you can't get off there.", blocks: false }]);
    const [blocked] = trip.alternatives;
    expect(blocked.routes).toEqual(["7"]);
    expect(blocked.impacts).toEqual([{ route: "7", text: "The 7 won't stop at Flushing-Main St, so you can't get off there.", blocks: true }]);
    expect(tripBrief(trip).alternatives[0].blocked).toBe(true);
  });
  // #133: a rider who uses only elevators is not sent to a station with none.
  it("with Elevators only, asks for wheelchair routing and ranks a trip through a station with no elevator last", async () => {
    const stA = (name: string, lon: number, lat: number, ada: string): Station => ({ id: name, complexId: name, gtfsId: name, name, routes: ["A", "R"], structure: "Subway", at: [lon, lat], ada });
    const ents: StationEntrances = { stations: () => Promise.resolve([stA("Elmhurst Av", -73.882, 40.742, "1"), stA("Jay St", -73.98, 40.69, "1"), stA("Beach 98 St", -73.82, 40.585, "0")]), entrances: () => Promise.resolve([]) };
    const wheel: Array<boolean | undefined> = [];
    const otp = { plan: (_o: unknown, _d: unknown, _l: unknown, _a: unknown, _p: unknown, w?: boolean) => { wheel.push(w); return Promise.resolve([subIt, busIt]); } };
    const o = { label: "A", at: [-73.882, 40.742] as [number, number] }, d = { label: "B", at: [-73.8197, 40.5833] as [number, number] };
    const access = { stations: await ents.stations(), units: [], outages: [], notices: [], at: 1 };
    const trip = await planTrip(o, d, "2026-10-23T09:00", false, { otp, entrances: ents, changes: [], access }, "fastest", { stepFree: true });
    expect(wheel.every((w) => w === true)).toBe(true);
    expect(trip.routes).toEqual(["Q53+"]);
    const plain = await planTrip(o, d, "2026-10-23T09:00", false, { otp, entrances: ents, changes: [], access });
    expect(plain.impacts).toEqual([]);
  });
  it("says nothing when the day's changes miss the stations the trip uses", async () => {
    const st7 = (name: string, lon: number): Station => ({ id: name, complexId: name, name, routes: ["7"], structure: "Elevated", at: [lon, 40.745] });
    const ents: StationEntrances = { stations: () => Promise.resolve([st7("52 St", -73.912), st7("Queensboro Plaza", -73.94), st7("Junction Blvd", -73.8692)]), entrances: () => Promise.resolve([]) };
    const qbp = pt("Queensboro Plaza", -73.94, 40.745, true), jb = pt("Junction Blvd", -73.8692, 40.745, true);
    const it7: OtpItinerary = { start: t("10:00"), end: t("10:30"), duration: 1800, numberOfTransfers: 0, walkDistance: 0, legs: [ride("7", "SUBWAY", qbp, jb, "10:00", "10:30")] };
    const changes = serviceChanges({ id: "s", routes: ["7"], text: "In Queens, Flushing-bound [7] skips 52 St and 69 St" });
    const trip = await planTrip({ label: "A", at: [-73.94, 40.745] }, { label: "B", at: [-73.8692, 40.745] }, "2026-11-14T10:00", false, { otp: { plan: () => Promise.resolve([it7]) }, entrances: ents, changes });
    expect(trip.impacts).toEqual([]);
    expect(trip.skips.map((s) => s.name)).toEqual(["52 St"]);
  });
});

// The hybrid walk prototype (owner, 2026-11-28): uptown 4 to Bedford Park Blvd, then the Bx95 shuttle up Jerome Av.
describe("train, walk, bus", () => {
  const bp: Station = { id: "405", complexId: "405", gtfsId: "405", name: "Bedford Park Blvd-Lehman College", routes: ["4"], structure: "Elevated", at: [-73.8901, 40.8734] };
  const wl: Station = { id: "401", complexId: "401", gtfsId: "401", name: "Woodlawn", routes: ["4"], structure: "Elevated", at: [-73.8783, 40.8862] };
  // The west stair is nearer the stop; the east one is the station's elevator.
  const westStair = { complexId: "405", at: [-73.8903, 40.8735] as [number, number], type: "Stair", entry: true, exit: true };
  const eastLift = { complexId: "405", at: [-73.8898, 40.8731] as [number, number], type: "Elevator", entry: true, exit: true };
  const wlStair = { complexId: "401", at: [-73.8786, 40.8859] as [number, number], type: "Stair", entry: true, exit: true };
  const src: StationEntrances = { stations: () => Promise.resolve([bp, wl]), entrances: (c) => Promise.resolve(c === "405" ? [westStair, eastLift] : [wlStair]) };
  const st = pt("Bedford Park Blvd-Lehman College", -73.8901, 40.8734, true);
  const stop = pt("JEROME AV/BEDFORD PARK BLVD", -73.89, 40.8737, true);
  const end = pt("JEROME AV/BAINBRIDGE AV", -73.8785, 40.8866, true);
  const bx95 = (a: ReturnType<typeof pt>, b: ReturnType<typeof pt>, s: string, e: string) => ({ ...ride("BX95", "BUS", a, b, s, e), headsign: "Woodlawn" });
  const up: OtpItinerary = { start: t("10:00"), end: t("10:40"), duration: 2400, numberOfTransfers: 1, walkDistance: 300, legs: [
    ride("4", "SUBWAY", pt("Burnside Av", -73.9076, 40.8534, true), st, "10:00", "10:10"),
    walk(st, stop, "10:10", "10:13"),
    bx95(stop, end, "10:15", "10:30"),
    walk(end, pt("Destination", -73.879, 40.887), "10:30", "10:33"),
  ] };
  const o = { label: "Burnside Av", at: [-73.9076, 40.8534] as [number, number] }, d = { label: "Woodlawn", at: [-73.879, 40.887] as [number, number] };

  it("comes up the stair nearest the bus stop, walks there on the street and says to cross Jerome Av", async () => {
    const trip = await itineraryToTrip(up, o, d, src);
    expect(trip.legs.map((l) => l.kind)).toEqual(["ride", "exit", "walk", "ride", "walk"]);
    const exit = trip.legs[1];
    expect(exit.kind === "exit" && [exit.portal.lon, exit.portal.lat]).toEqual(westStair.at);
    const w = trip.legs[2];
    expect(w.kind === "walk" && w.coords[0]).toEqual(westStair.at);
    expect(w.label).toBe("Walk to the BX95 stop at Jerome Av/Bedford Park Blvd. Cross Jerome Av at Bedford Park Blvd. The BX95 stop is on the east side.");
    // The way out to the bus is not the trip's exit advice; that is for the last ride.
    expect(trip.exitAdvice).toBeNull();
  });

  it("with Elevators only, comes up the working elevator instead, on the stop's own side", async () => {
    const access = { stations: [bp, wl], units: [], outages: [], notices: [], at: 1 };
    const trip = await itineraryToTrip(up, o, d, src, { data: access, stepFree: true });
    const exit = trip.legs.find((l) => l.kind === "exit");
    expect(exit && exit.kind === "exit" && [exit.portal.lon, exit.portal.lat]).toEqual(eastLift.at);
    expect(trip.legs.find((l) => l.kind === "walk")?.label).toMatch(/stop is on this side of Jerome Av, the east side\.$/);
  });

  it("off the bus, walks on the street to the station's nearest way in, then goes in", async () => {
    const down: OtpItinerary = { ...up, legs: [
      walk(pt("Origin", -73.879, 40.887), end, "10:00", "10:03"),
      bx95(end, stop, "10:05", "10:20"),
      walk(stop, st, "10:20", "10:23"),
      ride("4", "SUBWAY", st, pt("Kingsbridge Rd", -73.8977, 40.8677, true), "10:25", "10:28"),
    ] };
    const trip = await itineraryToTrip(down, d, { label: "Kingsbridge Rd", at: [-73.8977, 40.8677] }, src);
    expect(trip.legs.map((l) => l.kind)).toEqual(["walk", "ride", "walk", "enter", "ride"]);
    const enter = trip.legs[3];
    expect(enter.kind === "enter" && [enter.portal.lon, enter.portal.lat]).toEqual(westStair.at);
    const w = trip.legs[2];
    expect(w).toMatchObject({ kind: "walk", label: "Walk to Bedford Park Blvd-Lehman College" });
    expect(w.kind === "walk" && w.coords.at(-1)).toEqual(westStair.at);
  });

  it("keeps a walk between two subway lines a transfer, with no way out", async () => {
    const trip = await itineraryToTrip(subIt, { label: "A", at: [-73.882, 40.742] }, { label: "B", at: [-73.8197, 40.5833] }, noStations);
    expect(trip.legs.filter((l) => l.kind === "exit")).toHaveLength(0);
  });
});
