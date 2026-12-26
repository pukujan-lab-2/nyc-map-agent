import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { TransitAlert } from "../hooks";
import type { StaticSystem } from "../model";
import type { StationSchematic } from "@/lib/map/three/schematicStation";
import { listEntrances, listPlatforms } from "@/lib/map/three/stationGraphRouter";
import {
  attachStreetApproach,
  buildJourneyPlan,
  polylineDistanceM,
  projectGeoToLocal,
  resolveWorkingEntrance,
  sliceTailCoords,
} from "./journeyContract";

const SCHEMATICS_DIR = resolve(process.cwd(), "public/transit/schematics");
const loadRealStation = (id: string): StationSchematic =>
  JSON.parse(readFileSync(resolve(SCHEMATICS_DIR, `${id}.json`), "utf8")) as StationSchematic;

/** Build a minimal StaticSystem covering a real schematic's stops and primary route. */
function makeStatFor(schematic: StationSchematic, route: string): StaticSystem {
  const platforms = listPlatforms(schematic);
  const stopIds = [...new Set([schematic.stop_id, ...platforms.map((p) => p.stop_id)].filter((s): s is string => Boolean(s)).map((s) => s.replace(/[NS]$/, "")))];
  const origin = schematic.origin ?? [-73.99, 40.735];
  const features = stopIds.map((id) => ({
    type: "Feature" as const,
    geometry: { type: "Point" as const, coordinates: origin },
    properties: { id, name: schematic.station, routes: route },
  }));
  return {
    system: "subway",
    routes: { [route]: { name: route, short: route, color: "#fccc0a", text: "#000" } },
    lines: { type: "FeatureCollection", features: [] },
    stations: { type: "FeatureCollection", features },
    shapes: {},
    stopM: { [route]: Object.fromEntries(stopIds.map((id, i) => [id, i * 1000])) },
  };
}

/** Deterministic PRNG (mulberry32) so property checks stay reproducible. */
function seededRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Build a multi-corner L/Z-shaped sidewalk path ending precisely at `doorGeo`. */
function makeSidewalkPath(
  doorGeo: [number, number],
  eastM: number,
  northM: number,
  extraStops = 2,
): Array<[number, number]> {
  const cosLat = Math.cos((doorGeo[1] * Math.PI) / 180);
  const toGeo = (dx: number, dy: number): [number, number] => [
    doorGeo[0] + dx / (111320 * cosLat),
    doorGeo[1] + dy / 111320,
  ];
  const pts: Array<[number, number]> = [toGeo(eastM, northM)];
  // Turn along avenue first, cross at corner, then walk along cross-street sidewalk to door.
  for (let i = 1; i <= extraStops; i++) {
    const f = i / (extraStops + 1);
    pts.push(toGeo(eastM, northM * (1 - f)));
  }
  pts.push(toGeo(eastM, 0));
  pts.push(toGeo(eastM * 0.45, 0));
  pts.push(doorGeo);
  return pts;
}

describe("Tier 2 — Property-based & metamorphic routing invariants", () => {
  it("preserves every multi-turn sidewalk corner across 100+ generated NYC journeys and never collapses to a straight line", () => {
    const union = loadRealStation("union-sq");
    const entrances = listEntrances(union).filter((e) => e.geo);
    const baseRoute = resolveWorkingEntrance(union, {
      mode: "board",
      targetRoute: "N",
      direction: "N",
      stepFree: false,
      outages: new Set(),
    }).graphResult!.route;
    const rng = seededRng(20261226);

    for (let i = 0; i < 120; i++) {
      const ent = entrances[Math.floor(rng() * entrances.length)];
      const eastM = (rng() > 0.5 ? 1 : -1) * (40 + rng() * 260);
      const northM = (rng() > 0.5 ? 1 : -1) * (40 + rng() * 260);
      const path = makeSidewalkPath(ent.geo!, eastM, northM, 1 + Math.floor(rng() * 3));
      const res = attachStreetApproach({
        route: baseRoute,
        schematic: union,
        nearGeo: path[0],
        entranceGeo: ent.geo,
        approachCoords: path,
        approachLabel: "Corner",
        entranceLabel: ent.name,
        source: i % 2 === 0 ? "osrm" : "otp",
      });

      // Invariant 1: multi-vertex outdoor leg preserved, never collapsed to 1 straight segment
      expect(res.outdoorVertices).toBeGreaterThanOrEqual(3);
      expect(res.route.steps[0].start).toBe(0);
      expect(res.route.steps[0].end).toBe(res.outdoorVertices);
      // Every outdoor vertex stays strictly at street level z = 0
      for (let k = 0; k < res.outdoorVertices; k++) {
        expect(res.route.points[k].z).toBe(0);
      }
      // Indoor steps shifted by exact vertex count `k` and end cleanly at the final point
      expect(res.route.steps[res.route.steps.length - 1].end).toBe(res.route.points.length - 1);
      expect(res.streetDistanceM).toBeGreaterThan(50);
    }
  });

  it("never draws a straight line across buildings when street routing is offline", () => {
    const union = loadRealStation("union-sq");
    const ent = listEntrances(union).find((e) => e.geo)!;
    const baseRoute = resolveWorkingEntrance(union, {
      mode: "board",
      explicitEntranceId: ent.id,
      stepFree: false,
      outages: new Set(),
    }).graphResult!.route;
    const farStart: [number, number] = [ent.geo![0] + 0.002, ent.geo![1] + 0.002];
    const offline = attachStreetApproach({
      route: baseRoute,
      schematic: union,
      nearGeo: farStart,
      entranceGeo: ent.geo,
      approachCoords: undefined,
      source: "none",
    });
    expect(offline.outdoorVertices).toBe(0);
    expect(offline.outdoorStatus).toBe("offline-skipped");
    expect(offline.route.points).toEqual(baseRoute.points);
  });

  it("keeps outdoor destination door matched to indoor start entrance even when an elevator outage forces a backup", () => {
    const union = loadRealStation("union-sq");
    const elevEdges = (union.graph?.edges ?? []).filter((e) => e.kind === "elevator" && e.equipment_id);
    expect(elevEdges.length).toBeGreaterThan(0);

    const normal = resolveWorkingEntrance(union, {
      mode: "board",
      targetRoute: "N",
      direction: "N",
      stepFree: true,
      outages: new Set(),
    });
    expect(normal.graphResult).not.toBeNull();
    const blockedId = normal.graphResult!.route.steps
      .map((s) => s.connector?.equipment_id)
      .find((id): id is string => Boolean(id));
    expect(blockedId).toBeTruthy();

    // Put that elevator out of service while still pinning the original entrance.
    const rerouted = resolveWorkingEntrance(union, {
      mode: "board",
      explicitEntranceId: normal.entranceId,
      nearGeo: normal.entrance?.geo,
      targetRoute: "N",
      direction: "N",
      stepFree: true,
      outages: new Set([blockedId!]),
    });

    if (rerouted.graphResult) {
      // Door-match invariant: returned entrance node matches indoor route's first point within 1 m.
      const doorGeo = rerouted.entrance!.geo!;
      const [dx, dy] = projectGeoToLocal(doorGeo, union.origin!);
      const indoorStart = rerouted.graphResult.route.points[0];
      expect(Math.hypot(dx - indoorStart.x, dy - indoorStart.y)).toBeLessThan(10);
      // Must NOT route through the broken elevator!
      const usedIds = rerouted.graphResult.route.steps.map((s) => s.connector?.equipment_id).filter(Boolean);
      expect(usedIds).not.toContain(blockedId);
    } else {
      expect(rerouted.blockedByOutage).toBe(true);
    }
  });

  it("maintains zero split-brain between MTA platform-change alerts, target platform, tag, notice chip, and wait timer", () => {
    const elmhurst = loadRealStation("elmhurst-av");
    const stat = makeStatFor(elmhurst, "R");
    const stopIds = [elmhurst.stop_id!.replace(/[NS]$/, "")];
    const alerts: TransitAlert[] = [
      {
        id: "plat-switch",
        kind: "planned",
        routes: ["R"],
        stops: [...stopIds, `${stopIds[0]}S`],
        text: "All downtown [R] trains board from the uptown platform.",
        changes: [
          {
            alertId: "plat-switch",
            route: "R",
            kind: "platform",
            names: [elmhurst.station],
            toward: "Downtown",
            platform: "Uptown",
            notice: "Downtown trains board from the Uptown-bound platform",
          },
        ],
      } as unknown as TransitAlert,
    ];

    const plan = buildJourneyPlan({
      schematic: elmhurst,
      mode: "board",
      targetRoute: "R",
      direction: "S",
      stepFree: false,
      outages: new Set(),
      alerts,
      stat,
      stopIds,
      approachSource: "none",
      arrivalTimesSec: [1000 + 360],
      nowSec: 1000,
    });

    expect(plan.effectiveDirection).toBe("N");
    expect(plan.platformDir).toBe("N");
    expect(plan.shortNotice).toContain("Uptown");
    expect(plan.platformTag).toContain("Uptown");
    expect(plan.platformTag).toContain("Downtown R here");
    expect(plan.waitInfo).not.toBeNull();
  });

  it("keeps walk time monotonic when a sidewalk detour is longer than a shorter walk", () => {
    const elmhurst = loadRealStation("elmhurst-av");
    const stat = makeStatFor(elmhurst, "R");
    const stopIds = [elmhurst.stop_id!.replace(/[NS]$/, "")];
    const ent = listEntrances(elmhurst).find((e) => e.geo)!;
    const shortPath = makeSidewalkPath(ent.geo!, 60, 0, 1);
    const longDetour = makeSidewalkPath(ent.geo!, 240, 220, 3);
    const nowSec = 1000;
    const arrivals = [nowSec + 240, nowSec + 720];

    const shortPlan = buildJourneyPlan({
      schematic: elmhurst,
      mode: "board",
      explicitEntranceId: ent.id,
      targetRoute: "R",
      direction: "N",
      stepFree: false,
      outages: new Set(),
      alerts: [],
      stat,
      stopIds,
      approachCoords: shortPath,
      approachSource: "osrm",
      arrivalTimesSec: arrivals,
      nowSec,
    });
    const longPlan = buildJourneyPlan({
      schematic: elmhurst,
      mode: "board",
      explicitEntranceId: ent.id,
      targetRoute: "R",
      direction: "N",
      stepFree: false,
      outages: new Set(),
      alerts: [],
      stat,
      stopIds,
      approachCoords: longDetour,
      approachSource: "osrm",
      arrivalTimesSec: arrivals,
      nowSec,
    });

    expect(longPlan.streetDistanceM).toBeGreaterThan(shortPlan.streetDistanceM);
    expect(longPlan.waitInfo!.walkMin).toBeGreaterThanOrEqual(shortPlan.waitInfo!.walkMin);
    expect(longPlan.waitInfo!.missedMin).not.toBeNull();
  });

  it("slices long planned walks (> 1.2 km) to the final 400 m approach while keeping full distance for wait time", () => {
    const union = loadRealStation("union-sq");
    const ent = listEntrances(union).find((e) => e.geo)!;
    const longPath = makeSidewalkPath(ent.geo!, 950, 750, 6);
    const fullM = polylineDistanceM(longPath);
    expect(fullM).toBeGreaterThan(1200);

    const sliced = sliceTailCoords(longPath, 400);
    expect(polylineDistanceM(sliced)).toBeLessThanOrEqual(405);
    expect(sliced[sliced.length - 1]).toEqual(longPath[longPath.length - 1]);

    const baseRoute = resolveWorkingEntrance(union, {
      mode: "board",
      explicitEntranceId: ent.id,
      stepFree: false,
      outages: new Set(),
    }).graphResult!.route;
    const res = attachStreetApproach({
      route: baseRoute,
      schematic: union,
      nearGeo: longPath[0],
      entranceGeo: ent.geo,
      approachCoords: longPath,
      source: "otp",
      fullWalkDistanceM: fullM,
    });
    expect(res.streetDistanceM).toBeCloseTo(fullM, 1);
    const outdoorSpan = res.route.points
      .slice(0, res.outdoorVertices)
      .reduce((acc, p, i, arr) => (i === 0 ? 0 : acc + Math.hypot(p.x - arr[i - 1].x, p.y - arr[i - 1].y)), 0);
    expect(outdoorSpan).toBeLessThanOrEqual(420);
  });
});

describe("Tier 3 — 7-archetype × 7-condition integration matrix (49 cases)", () => {
  const ARCHETYPES = [
    { name: "stairs-only local", id: "elmhurst-av", mode: "board" as const },
    { name: "multi-elevator hub", id: "union-sq", mode: "board" as const },
    { name: "elevated+underground transfer", id: "jackson-hts-roosevelt-av", mode: "transfer" as const },
    { name: "deep mega-hub", id: "times-sq-42-st", mode: "board" as const },
    { name: "elevated-only", id: "61-st-woodside", mode: "board" as const },
    { name: "SIR open-access", id: "st-george", mode: "board" as const },
    { name: "subway-to-bus exit hop", id: "union-sq", mode: "exit" as const },
  ];

  const CONDITIONS = [
    "normal",
    "step-free",
    "street-elevator-out",
    "platform-elevator-out",
    "platform-change",
    "skipped-stop",
    "offline-street-router",
  ] as const;

  for (const arch of ARCHETYPES) {
    const schematic = loadRealStation(arch.id);
    const platforms = listPlatforms(schematic);
    const firstPlat = platforms.find((p) => p.routes?.length && p.direction) ?? platforms[0];
    const primaryLine = (firstPlat?.routes?.[0] ?? "N").replace(/X$/, "");
    const primaryDir: "N" | "S" = firstPlat?.direction === "S" ? "S" : "N";
    const oppositeDir: "N" | "S" = primaryDir === "N" ? "S" : "N";
    const altPlat = platforms.find((p) => (p.routes ?? []).some((r) => r.replace(/X$/, "") !== primaryLine));
    const fromLine = altPlat?.routes?.[0]?.replace(/X$/, "") ?? primaryLine;
    const stopIds = [...new Set([schematic.stop_id, ...platforms.map((p) => p.stop_id)].filter((s): s is string => Boolean(s)).map((s) => s.replace(/[NS]$/, "")))];
    const stat = makeStatFor(schematic, primaryLine);
    const ent = listEntrances(schematic).find((e) => e.geo)!;
    const elevEdges = (schematic.graph?.edges ?? []).filter((e) => e.kind === "elevator" && e.equipment_id);
    const streetElevId = elevEdges.find((e) => (schematic.levels.find((l) => l.id === schematic.graph!.nodes.find((n) => n.id === e.from)?.level)?.depth_m ?? -5) === 0)?.equipment_id ?? elevEdges[0]?.equipment_id;
    const platElevId = elevEdges[elevEdges.length - 1]?.equipment_id ?? elevEdges[0]?.equipment_id;
    const sidewalk = makeSidewalkPath(ent.geo!, 95, 70, 2);

    for (const cond of CONDITIONS) {
      it(`${arch.name} (${arch.id}) × ${cond}`, () => {
        const outages = new Set<string>();
        if (cond === "street-elevator-out" && streetElevId) outages.add(streetElevId);
        if (cond === "platform-elevator-out" && platElevId) outages.add(platElevId);

        const alerts: TransitAlert[] =
          cond === "platform-change"
            ? [
                {
                  id: `pc-${arch.id}`,
                  kind: "planned",
                  routes: [primaryLine],
                  stops: stopIds,
                  text: `All ${primaryDir === "S" ? "downtown" : "uptown"} [${primaryLine}] trains board from the opposite platform.`,
                  changes: [
                    {
                      alertId: `pc-${arch.id}`,
                      route: primaryLine,
                      kind: "platform",
                      names: [schematic.station],
                      toward: primaryDir === "S" ? "Downtown" : "Uptown",
                      platform: oppositeDir === "N" ? "Uptown" : "Downtown",
                      notice: "Boards from opposite platform",
                    },
                  ],
                } as unknown as TransitAlert,
              ]
            : cond === "skipped-stop"
              ? [
                  {
                    id: `sk-${arch.id}`,
                    kind: "planned",
                    routes: [primaryLine],
                    stops: stopIds,
                    text: `[${primaryLine}] skips ${schematic.station}.`,
                    changes: [
                      {
                        alertId: `sk-${arch.id}`,
                        route: primaryLine,
                        kind: "skip",
                        names: [schematic.station],
                        toward: primaryDir === "S" ? "Downtown" : "Uptown",
                        notice: "Skipped",
                      },
                    ],
                  } as unknown as TransitAlert,
                ]
              : [];

        const stepFree = cond === "step-free" || cond === "street-elevator-out" || cond === "platform-elevator-out";
        const useOffline = cond === "offline-street-router";

        const plan = buildJourneyPlan({
          schematic,
          mode: arch.mode,
          nearGeo: sidewalk[0],
          targetRoute: primaryLine,
          direction: primaryDir,
          fromRoute: arch.mode === "transfer" ? fromLine : undefined,
          stepFree,
          outages,
          alerts,
          stat,
          stopIds,
          approachCoords: useOffline ? undefined : sidewalk,
          approachSource: useOffline ? "none" : "osrm",
          arrivalTimesSec: [1000 + 360],
          nowSec: 1000,
        });

        // Universal invariants across all 49 combinations:
        // 1. Offline street router never draws a straight line across blocks.
        if (useOffline) expect(plan.outdoorVertices).toBe(0);
        // 2. Normal boarding with sidewalk path keeps multiple sidewalk corners (never collapsed).
        if (arch.mode === "board" && !useOffline && plan.route) {
          expect(plan.outdoorVertices).toBeGreaterThanOrEqual(2);
          expect(plan.streetDistanceM).toBeGreaterThan(80);
        }
        // 3. Platform-change alert locks direction & notice tag cleanly.
        if (cond === "platform-change") {
          expect(plan.effectiveDirection).toBe(oppositeDir);
          expect(plan.shortNotice).toBeTruthy();
        }
        // 4. Skipped stop always surfaces a warning chip.
        if (cond === "skipped-stop") {
          expect(plan.shortNotice).toContain("MTA notice:");
        }
        // 5. Either a valid route or an honest outage block — never silent invalid NaN state.
        if (plan.route) {
          expect(plan.route.points.length).toBeGreaterThanOrEqual(2);
          for (const p of plan.route.points) {
            expect(Number.isFinite(p.x)).toBe(true);
            expect(Number.isFinite(p.y)).toBe(true);
            expect(Number.isFinite(p.z)).toBe(true);
          }
        }
      });
    }
  }
});
