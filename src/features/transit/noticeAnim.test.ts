import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { StaticSystem } from "./model";
import { buildNoticeAnim, sampleNoticeAnim } from "./noticeAnim";
import { LANE, noticeMapFeatures, type BusShape } from "./noticeMap";
import type { StepMap } from "./walkMap";

const sys = JSON.parse(readFileSync("public/transit/subway.json", "utf8")) as StaticSystem;
const color = () => "#b933ad";

describe("buildNoticeAnim / sampleNoticeAnim", () => {
  it("moves the train continuously past skipped stops without stopping and flashes red highlights", () => {
    const step: StepMap = {
      stations: ["718", "713", "712", "711", "710"],
      lines: ["7"],
      tracks: [{ line: "7", from: "718", to: "710", toward: "Flushing", skip: ["713", "711"] }],
      ride: { line: "7", from: "718", to: "710", toward: "Flushing" },
    };
    const fx = noticeMapFeatures(step, sys, { color });
    const plan = buildNoticeAnim(step, sys, fx, { color });
    expect(plan).not.toBeNull();
    expect(plan!.segs.map((s) => s.kind)).toEqual(["ride"]);

    const ride = plan!.segs[0];
    // Sample monotonically across the moving window and collect train longitudes and flash frames.
    const lons: number[] = [];
    let sawFlash = false;
    for (let t = 500; t <= ride.dur - 600; t += 150) {
      const f = sampleNoticeAnim(plan!, t);
      expect(f.train.features).toHaveLength(1);
      const [lon] = (f.train.features[0].geometry as GeoJSON.Point).coordinates;
      lons.push(lon);
      if (f.flash.features.length > 0) {
        sawFlash = true;
        const p = f.flash.features[0].properties as Record<string, number>;
        expect(p.radius).toBeGreaterThanOrEqual(8);
        expect(p.opacity).toBeGreaterThanOrEqual(0.15);
      }
    }
    expect(lons.at(-1)!).toBeGreaterThan(lons[0]);
    expect(sawFlash).toBe(true);
  });

  it("plays ride, cross-platform hop with sliding rider, bus, and walk in sequence and loops", () => {
    const busLong: BusShape = {
      route: "Q32",
      lines: [[[-73.955, 40.742], [-73.940, 40.750], [-73.918, 40.744], [-73.902, 40.746], [-73.880, 40.749]]],
      stops: [],
    };
    const step: StepMap = {
      stations: ["718", "713", "712", "711", "710"],
      lines: ["7"],
      you: "711",
      tracks: [{ line: "7", from: "718", to: "710", toward: "Flushing", skip: ["713"] }],
      ride: { line: "7", from: "718", to: "712", toward: "Flushing" },
      change: [{ at: "712", kind: "cross" }],
      bus: [{ route: "Q32", shuttle: false, stops: [{ station: "713", corner: null }, { station: "711", corner: null }] }],
      walk: [{ from: "711", to: "710" }],
    };
    const fx = noticeMapFeatures(step, sys, { color, catalog: ["Q32"], busShape: (r) => (r === "Q32" ? busLong : undefined) });
    const plan = buildNoticeAnim(step, sys, fx, { color });
    expect(plan).not.toBeNull();
    expect(plan!.segs.map((s) => s.kind)).toEqual(["ride", "hop", "bus", "walk"]);

    // Mid-hop should show "Cross to the other platform" and slide the rider offset toward the opposite side.
    const hop = plan!.segs[1];
    const hopStart = sampleNoticeAnim(plan!, hop.startMs);
    const hopEnd = sampleNoticeAnim(plan!, hop.startMs + hop.dur - 1);
    const hopProp = hopStart.mover.features.find((f) => f.properties?.kind === "hop")?.properties as Record<string, unknown>;
    expect(hopProp.label).toBe("Cross to the other platform");
    const rStart = hopStart.mover.features.find((f) => f.properties?.kind === "rider")?.properties?.offset as [number, number];
    const rEnd = hopEnd.mover.features.find((f) => f.properties?.kind === "rider")?.properties?.offset as [number, number];
    expect(Math.hypot(rStart[0], rStart[1])).toBeCloseTo(LANE, 0);
    expect(rStart[0] * rEnd[0] + rStart[1] * rEnd[1]).toBeLessThan(0);

    // Clipped bus segment moves east between stations 713 and 711 (strictly west of Queensboro -73.940? Wait: 713 -> 711 is -73.913 -> -73.896).
    const bus = plan!.segs[2];
    const busA = sampleNoticeAnim(plan!, bus.startMs + 350);
    const busB = sampleNoticeAnim(plan!, bus.startMs + bus.dur - 350);
    expect(busA.train.features).toHaveLength(0);
    const busProps = busA.mover.features[0].properties as Record<string, unknown>;
    expect(busProps.kind).toBe("bus");
    expect(busProps.label).toBe("Q32");
    const [bLonA] = (busA.mover.features[0].geometry as GeoJSON.Point).coordinates;
    const [bLonB] = (busB.mover.features[0].geometry as GeoJSON.Point).coordinates;
    expect(bLonB).toBeGreaterThan(bLonA);

    // Walk leg moves walker badge from 711 toward 710.
    const walk = plan!.segs[3];
    const walkMid = sampleNoticeAnim(plan!, walk.startMs + walk.dur / 2);
    expect(walkMid.mover.features[0].properties?.kind).toBe("walk");

    // Wrapping past plan.dur + pauseMs restarts cleanly from t = 0.
    const wrapped = sampleNoticeAnim(plan!, plan!.dur + plan!.pauseMs + 100);
    const start = sampleNoticeAnim(plan!, 100);
    expect(wrapped).toEqual(start);
  });

  it("emits a red warning pulse for outage overview steps without moving rides or walks", () => {
    const step: StepMap = {
      stations: ["414"],
      lines: ["4"],
      entrances: [{ station: "414", id: null, state: "closed" }],
    };
    const fx = noticeMapFeatures(step, sys, { color });
    const plan = buildNoticeAnim(step, sys, fx, { color });
    expect(plan).not.toBeNull();
    expect(plan!.segs.map((s) => s.kind)).toEqual(["pulse"]);
    const mid = sampleNoticeAnim(plan!, plan!.dur / 2);
    expect(mid.flash.features).toHaveLength(1);
    expect((mid.flash.features[0].properties as Record<string, number>).opacity).toBeGreaterThan(0.5);
  });
});
