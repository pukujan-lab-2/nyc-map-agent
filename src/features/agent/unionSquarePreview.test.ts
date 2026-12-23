import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sampleRouteAt, type StationSchematic } from "@/lib/map/three/schematicStation";
import { trip } from "./schema";
import { buildTimeline, calloutAt, wallSeconds } from "./flythrough";
import { crossingCallouts, crossingFrame, unionSquareCrossing } from "./unionSquarePreview";
import { chasePose, crossingRoute } from "@/lib/map/three/unionSquareScene";

const blueprint = JSON.parse(readFileSync("public/transit/schematics/union-sq.json", "utf8")) as StationSchematic;
const station = { id: "R20", name: "14 St-Union Sq", lon: -73.9905, lat: 40.7357 };
const portal = { lon: -73.98984, lat: 40.73471, label: "14 St & 4 Av", type: "Elevator", elevatorOnly: true, stepFree: true };
const corner = [portal.lon, portal.lat];
const platform = [station.lon, station.lat];
const entry = { kind: "enter", label: "Union Square", station, portal };
const ride = { kind: "ride", label: "Uptown", route: "Q", durationS: 120, underground: true,
  geometrySource: "straight-line", coords: [platform, [-73.988, 40.747]] };
const walk = { kind: "walk", label: "Street", distanceM: 140, durationS: 120, coords: [[-73.991, 40.733], corner] };
const make = (legs: unknown[]) => trip.parse({ id: "test", origin: { label: "Start", at: corner },
  destination: { label: "End", at: platform }, departIso: "2026-12-13T10:00", arriveIso: "2026-12-13T10:10", routes: ["Q"], legs });

describe("Union Square illustration", () => {
  it("keeps the planner's entrance and reverses the exit walk for entry", () => {
    const [street, down, train] = buildTimeline(make([walk, entry, ride]));
    expect(street.coords.at(-1)).toEqual(corner);
    expect(down.coords).toEqual([corner, train.coords[0]]);
    expect(down.illustration).toBe("enter");
    expect(calloutAt(down, 0)).toContain("EL217");
    expect(calloutAt(down, 0.65)).toContain("EL219");
    expect(wallSeconds(down, 10)).toBe(24);
  });
  it("returns to the same street corner after arriving uptown", () => {
    const [, up, street] = buildTimeline(make([{ ...ride, coords: [[-74, 40.72], platform] },
      { ...entry, kind: "exit" }, { ...walk, coords: [...walk.coords].reverse() }]));
    expect(up.illustration).toBe("exit");
    expect(calloutAt(up, 0.35)).toContain("EL219");
    expect(calloutAt(up, 0.8)).toContain("EL217");
    expect(street.coords[0]).toEqual(corner);
    expect(up.coords.at(-1)).toEqual(corner);
  });
  it("rejects unrelated lines, downtown, wrong corner, missing access and outages", () => {
    for (const other of [{ ...ride, route: "4" }, { ...ride, coords: [...ride.coords].reverse() }, { ...ride, mode: "bus" }])
      expect(unionSquareCrossing(make([entry, other]), 0)).toBeUndefined();
    for (const change of [{ lon: -73.99103 }, { stepFree: false }, { stepFree: undefined }, { outage: "Closed" }])
      expect(unionSquareCrossing(make([{ ...entry, portal: { ...portal, ...change } }, ride]), 0)).toBeUndefined();
    const t = make([entry, ride]);
    expect(unionSquareCrossing({ ...t, elevators: ["EL219 out"] }, 0)).toBeUndefined();
    expect(unionSquareCrossing({ ...t, elevators: ["Escalator out at Union Sq"] }, 0)).toBe("enter");
    expect(unionSquareCrossing({ ...t, impacts: [{ route: "Q", text: "Closed", blocks: true }] }, 0)).toBeUndefined();
  });
  it("lands on the matching step at every cue when scrubbing in either direction", () => {
    for (const direction of ["enter", "exit"] as const) {
      const route = crossingRoute(blueprint, direction)!;
      const cues = crossingCallouts(direction);
      for (const reduced of [false, true]) {
        for (const index of [0, 1, 2, 3, 4, 3, 2, 1, 0]) {
          const { progress } = crossingFrame(cues[index].f, reduced, direction);
          expect(sampleRouteAt(route, progress).step).toBe(index);
        }
      }
    }
  });

  it("holds the chase camera through each lift and widens around the corner", () => {
    for (const direction of ["enter", "exit"] as const) {
      const route = crossingRoute(blueprint, direction)!;
      const pose = (progress: number) => chasePose(route, sampleRouteAt(route, progress));
      for (const step of route.steps.filter((part) => part.connector)) {
        const start = pose(step.progress);
        for (let i = 1; i <= 24; i++) {
          expect(pose(step.progress + i / 96).distanceTo(start)).toBeLessThan(1e-6);
        }
      }
      const corridor = route.steps.find((part) => part.end - part.start > 1)!;
      const offsets = Array.from({ length: 100 }, (_, i) => pose(corridor.progress + i / 400).length());
      expect(Math.max(...offsets)).toBeGreaterThan(Math.min(...offsets) + 1);
    }
  });

  it("limits camera rotation and zoom between frames at 10× in either direction", () => {
    for (const direction of ["enter", "exit"] as const) {
      const route = crossingRoute(blueprint, direction)!;
      const pose = (f: number) => chasePose(route, sampleRouteAt(route, crossingFrame(f, false, direction).progress));
      let last = pose(0);
      for (let frame = 1; frame <= 720; frame++) {
        const next = pose(frame / 720);
        expect(next.angleTo(last)).toBeLessThan(Math.PI / 90);
        expect(Math.abs(next.length() - last.length())).toBeLessThan(0.2);
        last = next;
      }
    }
  });

  it("keeps floor changes aligned with the cues in both directions", () => {
    for (const direction of ["enter", "exit"] as const) {
      const route = crossingRoute(blueprint, direction)!;
      const floors = [0, 0.3, 0.5, 0.85, 0.95].map((f) => sampleRouteAt(route, crossingFrame(f, false, direction).progress).level);
      expect(floors).toEqual(direction === "enter" ? ["S0", "B1", "B1", "B2", "B2"] : ["B2", "B2", "B1", "B1", "S0"]);
    }
    expect(crossingRoute({ ...blueprint, connectors: [] }, "enter")).toBeUndefined();
    expect(crossingFrame(0, false, "enter").opacity).toBe(0);
    expect(crossingFrame(1, false, "enter").opacity).toBe(0);
    expect(crossingFrame(0.31, true, "enter")).toEqual(crossingFrame(0.42, true, "enter"));
  });
});
