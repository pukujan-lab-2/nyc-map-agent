import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { Box3, Mesh } from "three";
import {
  advanceWalk, buildSchematicScene, sampleRouteAt, schematicBounds, type StationSchematic,
} from "./schematicStation";
import {
  computeStationRoute, haversineM, isRouteBlockedByOutage, listEntrances, listPlatforms, nearestEntrance,
  type StationRouteQuery,
} from "./stationGraphRouter";

function station(depth = -6): StationSchematic {
  return {
    schema: "nyc-station-schematic.v2", station: "Test St",
    levels: [
      { id: "S0", name: "Street", depth_m: 0 },
      { id: "P", name: "Platform", depth_m: depth, floors: [
        { id: "deck", kind: "platform", points: [[0, 0], [40, 0], [40, 6], [0, 6]] },
      ] },
    ],
    connectors: [{ id: "lift", kind: "elevator", from_level: "S0", to_level: "P", at: [8, 2] }],
    graph: {
      nodes: [
        { id: "west", kind: "entrance", level: "S0", at: [0, 2], geo: [-74, 40], accessibility: "stairs" },
        { id: "east", kind: "entrance", level: "S0", at: [8, 2], geo: [-73.99, 40], accessibility: "elevator" },
        { id: "gate", kind: "gate", level: "S0", at: [8, 2] },
        { id: "r", kind: "platform", level: "P", at: [8, 2], routes: ["R"], direction: "N", stop_id: "RN" },
        { id: "seven", kind: "platform", level: "P", at: [22, 2], routes: ["7"], direction: "S", stop_id: "7S" },
      ],
      edges: [
        { from: "west", to: "r", kind: "stairs", step_free: false, distance_m: 4 },
        { from: "east", to: "gate", kind: "wide_gate", step_free: true, reverse_cue: "Leave through the wide gate" },
        { from: "gate", to: "r", kind: "stairs", step_free: false, distance_m: 5 },
        { from: "gate", to: "r", kind: "elevator", step_free: true, equipment_id: "EL217", connector_id: "lift" },
        { from: "r", to: "seven", kind: "walk", step_free: true, cue: "Follow signs for the 7" },
      ],
    },
  };
}

const board: StationRouteQuery = { mode: "board", targetRoute: "R", direction: "N" };
const accessible: StationRouteQuery = { ...board, stepFree: true };
const outage = { ...accessible, outOfServiceEquipment: new Set(["EL217"]) };

describe("station graph routing", () => {
  it("uses longitude first and gives an explicit entrance priority over location", () => {
    const s = station();
    expect(haversineM([0, 60], [1, 60])).toBeCloseTo(55597, -1);
    expect(listEntrances(s).map(n => n.id)).toEqual(["west", "east"]);
    expect(listPlatforms(s).map(n => n.id)).toEqual(["r", "seven"]);
    const query: StationRouteQuery = { ...board, nearGeo: [-73.991, 40] };
    expect(computeStationRoute(s, query)?.entranceId).toBe("east");
    expect(computeStationRoute(s, { ...query, entranceId: "west" })?.entranceId).toBe("west");
    expect(nearestEntrance(s, [-74, 40], accessible)?.id).toBe("east");
    expect(computeStationRoute(s, { ...board, entranceId: "missing" })).toBeNull();
  });

  it("exits by the closest reachable entrance and respects one-way links", () => {
    const s = station();
    const exit = { ...board, mode: "exit" } as const;
    expect(computeStationRoute(s, exit)).toMatchObject({ entranceId: "west", platformNodeId: "r", distanceM: 4 });
    s.graph!.edges[0].bidirectional = false;
    const result = computeStationRoute(s, exit)!;
    expect(result.entranceId).toBe("east");
    expect(result.route.points[1].label).toBe("Leave through the wide gate");
    expect(computeStationRoute(s, { ...exit, entranceId: "west" })).toBeNull();
  });

  it("transfers between distinct matching platforms and preserves authored cues", () => {
    const s = station();
    const query: StationRouteQuery = {
      mode: "transfer", fromRoute: "R", fromDirection: "N", fromStopId: "RN",
      targetRoute: "7", direction: "S", targetStopId: "7S",
    };
    const result = computeStationRoute(s, query)!;
    expect(result).toMatchObject({ fromPlatformNodeId: "r", platformNodeId: "seven", distanceM: 14 });
    expect(result.route.points[0].label).toBe("Follow signs for the 7");
    expect(computeStationRoute(s, { ...query, fromDirection: "S" })).toBeNull();
    expect(computeStationRoute(s, { ...query, targetStopId: "RN" })).toBeNull();
    expect(computeStationRoute(s, { ...board, mode: "transfer", fromRoute: "R" })).toBeNull();
  });

  it("selects the shortest permitted path and keeps travel penalties out of meters", () => {
    const s = station();
    expect(computeStationRoute(s, { ...board, entranceId: "east" })).toMatchObject({ stepFree: false, distanceM: 5 });
    const result = computeStationRoute(s, accessible)!;
    expect(result).toMatchObject({ entranceId: "east", equipmentUsed: ["EL217"], stepFree: true, distanceM: 6 });
    expect(result.route.steps[1].connector).toBe(s.connectors![0]);
    expect(result.route.points.map(p => p.label)).toEqual([
      "Walk through the wide gate", "Take elevator EL217 down to the R platform", "Board uptown R train",
    ]);
    expect(computeStationRoute(s, { ...accessible, entranceId: "west" })).toBeNull();
  });

  it("reroutes around a failed elevator", () => {
    const s = station();
    s.graph!.edges.push({ from: "gate", to: "r", kind: "elevator", step_free: true, equipment_id: "EL218", distance_m: 16 });
    expect(computeStationRoute(s, accessible)?.equipmentUsed).toEqual(["EL217"]);
    expect(computeStationRoute(s, outage)?.equipmentUsed).toEqual(["EL218"]);
    expect(isRouteBlockedByOutage(s, outage)).toBe(false);
  });

  it("attributes failure to an outage only if restoring service would help", () => {
    const s = station();
    expect(computeStationRoute(s, outage)).toBeNull();
    expect(isRouteBlockedByOutage(s, outage)).toBe(true);
    expect(isRouteBlockedByOutage(s, { ...outage, targetRoute: "Q" })).toBe(false);
    expect(isRouteBlockedByOutage(s, { ...outage, stepFree: false })).toBe(false);
    expect(computeStationRoute({ ...s, graph: undefined }, board)).toBeNull();
  });

  it("pairs two distinct lines when transfer omits fromRoute at a multi-line hub", () => {
    const bj = JSON.parse(
      readFileSync(resolve(process.cwd(), "public/transit/schematics/broadway-junction.json"), "utf8"),
    ) as StationSchematic;
    const res = computeStationRoute(bj, { mode: "transfer", targetRoute: "J" })!;
    expect(res).not.toBeNull();
    const nodes = new Map(bj.graph!.nodes.map((n) => [n.id, n]));
    const from = nodes.get(res.fromPlatformNodeId!)!;
    const to = nodes.get(res.platformNodeId!)!;
    expect(from.id).not.toBe(to.id);
    expect(from.routes ?? []).not.toContain("J");
    expect(to.routes ?? []).toContain("J");
  });

  it("keeps playback finite through coincident gate coordinates and a vertical ride", () => {
    const route = computeStationRoute(station(7.25), accessible)!.route;
    expect(route.points.map(p => p.z)).toEqual([0, 0, 7.25]);
    expect(route.points[1].label).toContain("up to the R platform");
    expect(route.steps.map(step => step.progress)).toEqual([0, 0.5, 1]);
    let progress = 0;
    for (let i = 0; i < 100 && progress < 1; i++) {
      const rider = sampleRouteAt(route, progress, 3);
      for (const value of Object.values(rider)) if (typeof value === "number") expect(Number.isFinite(value)).toBe(true);
      const next = advanceWalk(route, progress, 0.25);
      expect(next).toBeGreaterThan(progress);
      progress = next;
    }
    expect(progress).toBe(1);
    expect(sampleRouteAt(route, progress, 3)).toMatchObject({ z: 21.75, remainingM: 0 });
  });

  it("frames connector endpoints and anchors piers under the slab as it spreads", () => {
    const s = station(8);
    s.connectors!.push({ id: "far", kind: "stairs", from_level: "P", to_level: "S0", from: [-20, 0], to: [60, 0] });
    expect(schematicBounds(s).radius).toBeGreaterThanOrEqual(40);
    const scene = buildSchematicScene(s);
    try {
      const pier = scene.root.getObjectByName("pier-deck")!;
      const east = scene.root.getObjectByName("entrance-east") as Mesh;
      const west = scene.root.getObjectByName("entrance-west") as Mesh;
      expect(east.material).not.toBe(west.material);
      for (const spread of [1, 1.75, 3]) {
        scene.setSpread(spread);
        scene.root.updateMatrixWorld(true);
        const box = new Box3().setFromObject(pier);
        expect(box.min.y).toBeCloseTo(0);
        expect(box.max.y).toBeCloseTo(8 * spread - 0.85);
      }
    } finally {
      scene.dispose();
    }
  });
});
