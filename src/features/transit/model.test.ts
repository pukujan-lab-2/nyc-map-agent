import { describe, expect, it } from "vitest";
import { arrivalsAt, estimateTrain, type StaticSystem } from "./model";

const sys: StaticSystem = {
  system: "subway",
  routes: { G: { name: "Crosstown", short: "G", color: "#6CBE45", text: "#FFFFFF" } },
  lines: { type: "FeatureCollection", features: [] },
  stations: { type: "FeatureCollection", features: [] },
  shapes: { G: { c: [[-73.95, 40.7], [-73.95, 40.71]], m: [0, 1113], g: ["underground", "underground"] } },
  stopM: { G: { A: 0, B: 1113 } },
};

describe("transit model", () => {
  it("is half way between stops mid-way through the travel time after its dwell", () => {
    const v = estimateTrain(sys, { id: "t", route: "G", dir: 0, stops: [["AN", 100], ["BN", 200]] }, 155)!; // stops 10 s (the 1113 m run needs the rest), so the run is 110 to 200
    expect(v.lat).toBeCloseTo(40.705, 4);
    expect(v.bearing).toBeCloseTo(0, 0);
    expect(v.grade).toBe("underground");
  });
  it("groups arrivals by line and direction", () => {
    const a = arrivalsAt("subway", { at: 0, trips: [{ id: "t", route: "G", dir: 0, stops: [["BN", 300], ["BS", 400]] }] }, "B", 0);
    expect(a.map((x) => x.direction)).toEqual(["Downtown", "Uptown"]);
  });
});

import { readFileSync } from "node:fs";
import { dedupeTrackLines, trackHeightProfile } from "./model";
describe("track height profile", () => {
  it("ramps up to the Manhattan Bridge deck and back down", () => {
    const c: Array<[number, number]> = [[-74.0, 40.718], [-73.9944, 40.7136], [-73.9906, 40.7075], [-73.9862, 40.7032], [-73.98, 40.69]];
    const m = [0, 700, 1440, 2040, 3500];
    const s = { ...sys, shapes: { B: { c, m, g: ["underground", "underground", "underground", "underground", "underground"] as const } } } as unknown as StaticSystem;
    const p = trackHeightProfile(s, "B")!;
    expect(p.h[2]).toBe(40);
    expect(p.h[0]).toBeLessThan(40);
    expect(p.grade[2]).toBe("elevated");
  });
});

import { raisedTrack } from "./model";
describe("myrtle viaduct", () => {
  it("lifts the Middle Village terminal onto the viaduct", () => {
    const c: Array<[number, number]> = [[-73.8896, 40.7114], [-73.8906, 40.7091], [-73.8937, 40.7067]];
    const s = { ...sys, shapes: { M: { c, m: [0, 280, 560], g: ["grade", "grade", "underground"] as const } } } as unknown as StaticSystem;
    const p = trackHeightProfile(s, "M")!;
    expect(p.grade).toEqual(["elevated", "elevated", "elevated"]);
    expect(p.h[0]).toBe(8);
    expect(p.h[2]).toBe(8);
  });
});

describe("open terminal tails", () => {
  it("lifts a short underground pocket that opens onto elevated track", () => {
    const c: Array<[number, number]> = [[-73.83, 40.76], [-73.834, 40.758], [-73.84, 40.756]];
    const s = { ...sys, shapes: { 7: { c, m: [0, 370, 1100], g: ["underground", "underground", "elevated"] as const } } } as unknown as StaticSystem;
    const p = trackHeightProfile(s, "7")!;
    expect(p.grade[0]).toBe("elevated");
    expect(p.h[0]).toBe(8);
  });
  it("leaves a long tunnel approach underground", () => {
    const c: Array<[number, number]> = [[-74.0, 40.75], [-73.95, 40.75], [-73.9, 40.75]];
    const s = { ...sys, shapes: { 7: { c, m: [0, 4200, 8400], g: ["underground", "underground", "elevated"] as const } } } as unknown as StaticSystem;
    const p = trackHeightProfile(s, "7")!;
    expect(p.grade[0]).toBe("underground");
    expect(p.h[0]).toBe(0);
  });
  it("puts the 7 at Flushing–Main St and the 3 at Harlem–148 St on the viaduct", () => {
    const raw = JSON.parse(readFileSync("public/transit/subway.json", "utf8")) as StaticSystem;
    const sub = { ...raw, system: "subway" as const };
    const seven = trackHeightProfile(sub, "7")!;
    const three = trackHeightProfile(sub, "3")!;
    const sir = trackHeightProfile(sub, "SI")!;
    expect(seven.grade[0]).toBe("elevated");
    expect(seven.h[0]).toBe(8);
    expect(seven.grade[400]).toBe("underground");
    expect(seven.h[400]).toBe(0);
    expect(three.grade.at(-1)).toBe("elevated");
    expect(three.h.at(-1)).toBe(8);
    expect(sir.grade[0]).not.toBe("underground");
  });
});

const track = (grade: string, coords: Array<[number, number]>, route = "A"): GeoJSON.Feature<GeoJSON.LineString> => ({
  type: "Feature",
  properties: { route, color: "#0062CF", grade },
  geometry: { type: "LineString", coordinates: coords },
});

describe("deduped track lines", () => {
  const trunk: Array<[number, number]> = [[-73.9, 40.67], [-73.89, 40.67], [-73.88, 40.67]];
  it("draws a stacked trunk once and keeps a branch that leaves it", () => {
    const out = dedupeTrackLines([
      track("underground", trunk),
      track("underground", trunk, "C"),
      track("underground", [...trunk].reverse()),
      track("underground", [[-73.9, 40.67], [-73.89, 40.67], [-73.88, 40.66]]),
    ]);
    expect(out).toHaveLength(2);
    expect(out.some((f) => f.geometry.coordinates.at(-1)?.[1] === 40.66)).toBe(true);
  });
  it("does not fold the elevated run into the underground dash", () => {
    const out = dedupeTrackLines([
      track("underground", trunk),
      track("elevated", [[-73.88, 40.67], [-73.87, 40.67]]),
    ]);
    expect(out.map((f) => (f.properties as { grade: string }).grade).sort()).toEqual(["elevated", "underground"]);
  });
  it("draws the shared Fulton trunk once and keeps the Rockaway branch", () => {
    const raw = JSON.parse(readFileSync("public/transit/subway.json", "utf8")) as { lines: { features: GeoJSON.Feature<GeoJSON.LineString>[] } };
    const before = raw.lines.features.filter((f) => f.properties!.color === "#0062CF" && f.properties!.grade === "underground" && f.geometry.coordinates.some((p) => Math.abs(p[0] + 73.87211) < 0.0004 && Math.abs(p[1] - 40.67538) < 0.0004));
    const out = dedupeTrackLines(raw.lines.features);
    const at = (lon: number, lat: number, grade: string) => out.filter((f) => f.properties!.color === "#0062CF" && f.properties!.grade === grade && f.geometry.coordinates.some((p) => Math.abs(p[0] - lon) < 0.0004 && Math.abs(p[1] - lat) < 0.0004));
    expect(before.length).toBeGreaterThan(1);
    expect(at(-73.87211, 40.67538, "underground")).toHaveLength(1);
    expect(at(-73.85899, 40.67937, "elevated")).toHaveLength(1);
    expect(out.some((f) => f.properties!.color === "#0062CF" && f.geometry.coordinates.some((p) => p[1] < 40.65))).toBe(true);
  });
});

describe("raised track", () => {
  it("puts a deck at bridge height and no piers on the bridge", () => {
    const c: Array<[number, number]> = [[-73.9944, 40.7136], [-73.9906, 40.7075], [-73.9862, 40.7032]];
    const s = { ...sys, shapes: { B: { c, m: [0, 740, 1340], g: ["underground", "underground", "underground"] } } } as unknown as StaticSystem;
    const r = raisedTrack(s);
    expect(r.decks.features.length).toBe(2);
    expect(r.decks.features[0].properties?.top).toBe(40);
    expect(r.piers.features.length).toBe(0);
  });
});

describe("viaductBays", () => {
  it("stamps 15 m bays along elevated track, skipping bridges and flagging stations", async () => {
    const { viaductBays } = await import("./model");
    const c: Array<[number, number]> = [[-73.96, 40.70], [-73.96, 40.7018]]; // ~200 m due north
    const sys = { system: "subway", routes: {}, lines: { type: "FeatureCollection", features: [] }, stopM: {},
      stations: { type: "FeatureCollection", features: [{ type: "Feature", properties: { id: "s", name: "S", routes: "J" }, geometry: { type: "Point", coordinates: [-73.96, 40.7009] } }] },
      shapes: { J: { c, m: [0, 200], g: ["elevated", "elevated"] } } } as never;
    const bays = viaductBays(sys);
    expect(bays.length).toBeGreaterThanOrEqual(13);
    expect(bays.every((b) => b.top === 8 && Math.round(b.bearing) % 360 === 0)).toBe(true);
    expect(bays.some((b) => b.station)).toBe(true);
    expect(bays.some((b) => !b.station)).toBe(true);
  });
});

describe("entranceInstances", () => {
  it("culls to radius, faces the station, and grays only out-of-service elevators", async () => {
    const { entranceInstances } = await import("./model");
    const pt = (lon: number, lat: number, props: object) => ({ type: "Feature", properties: props, geometry: { type: "Point", coordinates: [lon, lat] } });
    const sys = { system: "subway", routes: {}, shapes: {}, stopM: {}, lines: { type: "FeatureCollection", features: [] },
      stations: { type: "FeatureCollection", features: [pt(-73.99, 40.7310, { id: "S", name: "S", routes: "" })] },
      entrances: { type: "FeatureCollection", features: [pt(-73.99, 40.7300, { id: "S", name: "S", kind: "Stair" }), pt(-73.99, 40.7301, { id: "S", name: "S", kind: "Elevator" }), pt(-73.99, 40.7302, { id: "S", name: "S", kind: "Easement - Street" }), pt(-73.95, 40.73, { id: "S", name: "S", kind: "Stair" })] } } as never;
    const e = entranceInstances(sys, new Set(["S"]), [-73.99, 40.73]);
    expect(e.map((x) => [x.kind, x.out])).toEqual([["stair", false], ["elevator", true]]);
    expect(Math.round(e[0].bearing)).toBe(0);
  });
});

describe("x-ray", () => {
  it("parses OSM levels and builds stacked primitives, red elevators when out", async () => {
    const { parseLevel } = await import("./model");
    const { xrayPrims } = await import("./xray");
    expect(parseLevel("-2")).toEqual([-2, -2]);
    expect(parseLevel("-1;0")).toEqual([-1, 0]);
    expect(parseLevel(undefined, -1)).toEqual([-1, -1]);
    const p = xrayPrims({ ways: [{ k: "platform", c: [[0, 0], [0, 1]], from: -2, to: -2 }, { k: "steps", c: [[0, 0], [1, 0]], from: -2, to: -1 }], elevators: [{ lon: 0, lat: 0, from: -2 }] }, [[0, 0]], true);
    expect(p[0].pts[0][2]).toBe(-10);
    expect(p[1].pts.map((q) => q[2])).toEqual([-10, -5]);
    expect(p.find((q) => q.kind === "shaft" && q.width > 1)?.color).toBe("#ef4444");
  });
  it("draws a corridor traced as a closed outline as a floor, and a corridor line as a ribbon", async () => {
    const { xrayPrims } = await import("./xray");
    const room = { k: "corridor" as const, c: [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]] as Array<[number, number]>, from: -1, to: -1 };
    const line = { k: "corridor" as const, c: [[0, 0], [1, 0]] as Array<[number, number]>, from: -1, to: -1 };
    const p = xrayPrims({ ways: [room, line], elevators: [] }, [], false);
    expect(p.map((q) => q.kind)).toEqual(["area", "ribbon"]);
    expect(p[0].order).toBeLessThan(p[1].order);
  });
});

import { boardingArrivals } from "./model";
describe("boardingArrivals", () => {
  const st = (id: string, name: string, lat: number) => ({ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [-73.95, lat] }, properties: { id, name, routes: "R" } });
  const line = { ...sys, stations: { type: "FeatureCollection" as const, features: [st("A", "Forest Hills", 40.70), st("B", "Rego Park", 40.71), st("C", "Astoria", 40.72)] }, stopM: { R: { A: 0, B: 1000, C: 2000 } } } as StaticSystem;
  const trip = (id: string, stops: Array<[string, number]>) => ({ id, route: "R", dir: null, stops });

  it("keeps only trains at the boarding stop heading toward the stop you get off at", () => {
    const live = { at: 0, trips: [
      trip("toward-C", [["BN", 300], ["CN", 400]]),
      trip("toward-A", [["BS", 200], ["AS", 300]]),
      trip("short", [["AN", 50], ["BN", 100]]),
      trip("later", [["AN", 500], ["BN", 600], ["CN", 700]]),
      trip("gone", [["BN", -100], ["CN", 0]]),
    ] };
    const b = boardingArrivals(line, live, "R", [-73.95, 40.7101], [-73.95, 40.7199], 0)!;
    expect(b).toEqual({ nextKey: "subway:toward-C", station: "B", name: "Rego Park", toward: "Astoria", times: [300, 600] });
  });

  it("has no boarding stop when both ends are the same station", () => {
    expect(boardingArrivals(line, undefined, "R", [-73.95, 40.71], [-73.95, 40.7101], 0)).toBeNull();
  });
});

describe("live feed status on the real subway build", () => {
  const real = JSON.parse(readFileSync(new URL("../../../public/transit/subway.json", import.meta.url), "utf8")) as StaticSystem;
  it("matches the M from Elmhurst Av to Jackson Heights even with an earlier opposite train", () => {
    const point = (id: string) => real.stations.features.find(f => f.properties.id === id)!.geometry.coordinates as [number, number];
    const trips: LiveTrip[] = [
      { route: "M", dir: 0, id: "reverse", stops: [["G13N", 5], ["G12N", 100]] },
      { route: "M", dir: 1, id: "later", stops: [["G13S", 440], ["G14S", 530]] },
      { route: "M", dir: 1, id: "next", stops: [["G13S", 20], ["G14S", 110]] },
    ];
    const match = (live: LiveTrip[]) => boardingArrivals(real, { at: 0, trips: live }, "M", point("G13"), point("G14"), 0);
    expect(match(trips)).toMatchObject({ times: [20, 440], nextKey: "subway:next" });
    expect(match(trips.slice(0, 1))?.nextKey).toBeNull();
  });

  // MTA BDFM feed captured 2026-10-21 (server/features/transit/__fixtures__): F 094550 STOPPED_AT Bay Pkwy (F32S).
  const NOW = 1792616621;
  const bay = real.stations.features.find((f) => f.properties.id === "F32")!.geometry.coordinates;
  it("never draws a train past the stop the vehicle still reports, even after its time passes", () => {
    const t = { id: "094550_F..S", route: "F", dir: 1, stops: [["F32S", NOW - 120], ["F33S", NOW - 10], ["F34S", NOW + 100]] as Array<[string, number]>, at: "F32S", st: 1 };
    const v = estimateTrain(real, t, NOW)!;
    expect(v.stopped).toMatchObject({ kind: "at", stop: "F32S" });
    expect(v.nextStop).toBe("F33S");
    expect(Math.hypot(v.lon - bay[0], v.lat - bay[1])).toBeLessThan(0.003);
    // Without the vehicle report it would already be past Bay Pkwy.
    const free = estimateTrain(real, { ...t, at: undefined, st: undefined }, NOW)!;
    expect(free.nextStop).toBe("F34S");
  });
  it("a train approaching its reported stop waits short of it, not past it", () => {
    const t = { id: "094550_F..S", route: "F", dir: 1, stops: [["F32S", NOW - 300], ["F33S", NOW - 120], ["F34S", NOW + 100]] as Array<[string, number]>, at: "F33S", st: 2 };
    const v = estimateTrain(real, t, NOW)!;
    expect(v.stopped).toBeUndefined();
    expect(v.nextStop).toBe("F33S");
  });
  // #419: 116 of 252 live trips reported their first remaining stop as the one they were travelling to.
  it("a train travelling to its first remaining stop moves toward it instead of parking at it", () => {
    const t = { id: "094550_F..S", route: "F", dir: 1, stops: [["F33S", NOW + 60], ["F34S", NOW + 200]] as Array<[string, number]>, at: "F33S", st: 2 };
    const a = estimateTrain(real, t, NOW)!;
    const b = estimateTrain(real, t, NOW + 30)!;
    expect(a.stopped).toBeUndefined();
    expect(a.nextStop).toBe("F33S");
    expect(Math.hypot(b.lon - a.lon, b.lat - a.lat)).toBeGreaterThan(0); // it glides between updates
  });
  it("a late train still on the way waits short of its first remaining stop, not at it", () => {
    const t = { id: "094550_F..S", route: "F", dir: 1, stops: [["F33S", NOW - 60], ["F34S", NOW + 200]] as Array<[string, number]>, at: "F33S", st: 2 };
    const v = estimateTrain(real, t, NOW)!;
    expect(v.stopped).toBeUndefined();
    expect(v.nextStop).toBe("F33S");
    const stop = real.stations.features.find((f) => f.properties.id === "F33")!.geometry.coordinates;
    expect(Math.hypot(v.lon - stop[0], v.lat - stop[1])).toBeGreaterThan(0.0005);
  });
});

import { peakHour, stationRows, type LiveTrip } from "./model";
import { defaultDwell } from "./dwell";

describe("platform observations", () => {
  const label = (time: number, changes: Partial<LiveTrip> = {}) => stationRows("subway", { at: time, trips: [{
    route: "7", id: "train", dir: 0, at: "715N", st: 0, vt: time, stops: [["715N", 100]], ...changes,
  }] }, "715", time)[0]?.calls[0].label;
  it("keeps fresh incoming reports at one minute through a delayed approach", () => {
    for (const now of [84, 130, 180, 240]) expect(label(now)).toBe("1 min");
    expect(label(240, { vt: 100 })).toBeUndefined();
    expect(label(100, { st: 1 })).toBe("At station");
    expect(label(129, { st: 1, vt: 100 })).toBe("Due");
    expect(label(100, { at: "714N", st: 1 })).toBe("Due");
  });
  it("shows departure at a boarding origin", () => {
    expect(label(100, { st: 1, origin: true, stops: [["715N", 0, 755]] })).toBe("Departs in 10 min");
  });
  it("uses local weekday windows and distinguishes transfer platforms", () => {
    const peak = (iso: string) => peakHour(Date.parse(iso) / 1000);
    expect(peak("2026-12-14T21:00Z")).toBe(true);
    expect(peak("2026-12-15T00:00Z")).toBe(false);
    expect(peak("2026-07-13T11:00Z")).toBe(true);
    expect(peak("2026-12-13T21:00Z")).toBe(false);
    expect(defaultDwell("715", undefined, true)).toBe(20);
    expect(defaultDwell("710", undefined, true)).toBe(30);
    expect(defaultDwell("G14", undefined, true)).toBeGreaterThan(defaultDwell("G14"));
  });
});
