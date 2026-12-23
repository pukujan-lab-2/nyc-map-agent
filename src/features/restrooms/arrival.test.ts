import { describe, expect, it } from "vitest";
import { ARRIVE_M, arrivalPhotoUrl, bearingTo, FRAME_M, framingSpot, hasArrived } from "./arrival";
import { arrivedNear, setRestroomArrived } from "@/lib/store/restroomWalk";
import { answerLine, nearbyOptions } from "./data";

describe("hasArrived", () => {
  it("arrives only within about 25 m of the restroom itself", () => {
    expect(ARRIVE_M).toBe(25);
    expect(hasArrived(25, null)).toBe(true);
    expect(hasArrived(26, null)).toBe(false);
    // Joju, 2026-11-29: the street view said Arrived with the restroom chip at 310 m.
    expect(hasArrived(310, 8)).toBe(false);
  });
  it("lets the fix's own error count for at most 10 m", () => {
    expect(hasArrived(33, 8)).toBe(true);
    expect(hasArrived(40, 30)).toBe(false);
    expect(hasArrived(120, 500)).toBe(false);
  });
});

describe("bearingTo", () => {
  it("faces the restroom: north is 0, east 90", () => {
    expect(Math.round(bearingTo({ lon: -73.88, lat: 40.74 }, { lon: -73.88, lat: 40.741 }))).toBe(0);
    expect(Math.round(bearingTo({ lon: -73.88, lat: 40.74 }, { lon: -73.879, lat: 40.74 }))).toBe(90);
    expect(Math.round(bearingTo({ lon: -73.88, lat: 40.74 }, { lon: -73.881, lat: 40.74 }))).toBe(270);
  });
});

describe("answerLine", () => {
  const now = new Date("2026-11-28T18:00:00Z");
  it("free, confirmed N days ago", () => {
    expect(answerLine({ confirmedAt: "2026-11-26T12:00:00Z", free: true, recentNo: 0, warn: false, problem: null }, now)).toEqual({ text: "Free, confirmed 2 days ago", warn: false });
    expect(answerLine({ confirmedAt: "2026-11-28T12:00:00Z", free: null, recentNo: 0, warn: false, problem: null }, now)?.text).toBe("Confirmed today");
  });
  it("several recent No answers warn", () => {
    expect(answerLine({ confirmedAt: null, free: null, recentNo: 3, warn: true, problem: "closed" }, now)).toEqual({ text: "3 people couldn't use it lately", warn: true });
    expect(answerLine({ confirmedAt: null, free: null, recentNo: 1, warn: false, problem: "closed" }, now)).toBeNull();
    expect(answerLine(undefined, now)).toBeNull();
  });
});

describe("nearbyOptions", () => {
  const here = { lon: -74.009, lat: 40.7095 };
  const f = (id: string, lon: number, lat: number, props: Record<string, unknown> = {}): GeoJSON.Feature => ({ type: "Feature", id, geometry: { type: "Point", coordinates: [lon, lat] }, properties: { id, name: id, ...props } });
  it("mixes public and business restrooms near the rider, a free public one first, and leaves far ones out", () => {
    const list = nearbyOptions(
      [f("nyc:Park", -74.0085, 40.7101), f("nyc:Bronx", -73.9, 40.85)],
      [f("osm:node/1", -74.0091, 40.7097, { kind: "cafe", brandWikidata: "Q37158", open: { status: "open", until: null, opensAt: null, reason: null } })],
      here,
      new Date(),
    );
    // The park is a little further than the café, but free: it ranks first (pick.ts rankMinutes).
    expect(list.map((o) => [o.id, o.business, o.kind])).toEqual([["nyc:Park", false, "public"], ["osm:node/1", true, "cafe"]]);
    expect(list[1]).toMatchObject({ brandWikidata: "Q37158", open: { status: "open" } });
    expect(list[0].open.status).toBe("unknown");
  });
});

describe("framingSpot", () => {
  const m = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) => Math.hypot((a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180) * 111_320, (a.lat - b.lat) * 110_540);
  // Joju, Broadway near Dongan Ave; the walk ends 10 m south-west of it on the sidewalk.
  const joju = { lon: -73.879222, lat: 40.7407803 };
  const eye = { lon: -73.879303, lat: 40.740717 };
  it("stands back across the street, the whole storefront in view, facing it", () => {
    const spot = framingSpot(joju, eye);
    expect(m(spot, joju)).toBeCloseTo(FRAME_M, 0);
    expect(FRAME_M).toBeGreaterThanOrEqual(18);
    // Further from the store than where the walk ended, on the same side the rider came from.
    expect(m(spot, joju)).toBeGreaterThan(m(eye, joju));
    expect(m(spot, eye)).toBeLessThan(m(spot, joju));
    // Facing the store.
    expect(Math.abs(((spot.heading - bearingTo(spot, joju) + 540) % 360) - 180)).toBeLessThan(1);
  });
});

describe("arrivedNear", () => {
  it("is true near the last arrival for half an hour, then not", () => {
    const now = Date.parse("2026-11-29T18:00:00Z");
    setRestroomArrived({ lon: -73.879222, lat: 40.7407803 }, now);
    expect(arrivedNear({ lon: -73.8792, lat: 40.7408 }, now + 60_000)).toBe(true);
    expect(arrivedNear({ lon: -73.876823, lat: 40.738563 }, now + 60_000)).toBe(false);
    expect(arrivedNear({ lon: -73.8792, lat: 40.7408 }, now + 31 * 60_000)).toBe(false);
    setRestroomArrived(null);
  });
});

describe("arrivalPhotoUrl", () => {
  const target = { lon: -73.879222, lat: 40.74078 };
  const lonPerM = 1 / (111_320 * Math.cos((target.lat * Math.PI) / 180));

  it("steps out to the street west of the target and aims east at the doorway", () => {
    const eye = { lon: target.lon - 22 * lonPerM, lat: target.lat };
    const url = new URL(arrivalPhotoUrl(target, eye));
    const [lat, lon] = url.searchParams.get("viewpoint")!.split(",").map(Number);
    expect(lon).toBeLessThan(target.lon);
    expect(lat).toBeCloseTo(target.lat, 5);
    expect(url.searchParams.get("heading")).toBe("90");
    expect(url.searchParams.get("pitch")).toBe("5");
  });

  it("clamps a close sidewalk eye out to 12 m toward the roadway", () => {
    const eye = { lon: target.lon - 4 * lonPerM, lat: target.lat };
    const url = new URL(arrivalPhotoUrl(target, eye));
    const [, lon] = url.searchParams.get("viewpoint")!.split(",").map(Number);
    const outM = (target.lon - lon) / lonPerM;
    expect(outM).toBeCloseTo(12, 0);
    expect(url.searchParams.get("heading")).toBe("90");
  });

  it("falls back cleanly to the target coordinates when no street eye exists", () => {
    const url = new URL(arrivalPhotoUrl(target, null));
    expect(url.searchParams.get("viewpoint")).toBe("40.740780,-73.879222");
    expect(url.searchParams.get("heading")).toBeNull();
  });
});
