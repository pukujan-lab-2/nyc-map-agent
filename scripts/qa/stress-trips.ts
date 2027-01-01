/**
 * Deterministic 1,200-trip stress simulator calling the real production routing
 * and notice logic across all 457 NYC station schematics:
 *   - 400 direct entrance-to-platform trips (standard & step-free, 40-500 m origins)
 *   - 300 subway-to-subway transfers across multi-line hubs (standard & step-free)
 *   - 250 live MTA notice & elevator outage trips (platform swaps, skipped stops, outages)
 *   - 250 subway-to-bus & bus-to-subway exit/entry handoffs
 *
 * Run: npx tsx scripts/qa/stress-trips.ts [--seed 20270101] [--count 1200] [--out docs/qa/epistemic-graph/last-stress-summary.json]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { StationSchematic } from "../../src/lib/map/three/schematicStation";
import {
  computeStationRoute,
  haversineM,
  listEntrances,
  listPlatforms,
} from "../../src/lib/map/three/stationGraphRouter";
import { resolveWorkingEntrance } from "../../src/features/transit/stationWalk/journeyContract";
import { computePlatformWait, resolveWalkNotices } from "../../src/features/transit/stationWalk/liveWalkContext";
import type { StaticSystem } from "../../src/features/transit/model";
import type { TransitAlert } from "../../src/features/transit/hooks";

type IndexEntry = { id: string; station: string; file?: string; stopIds?: string[]; lines?: string[]; origin?: [number, number] };

export type CategoryStats = {
  total: number;
  passed: number;
  failed: number;
  avgDistM: number;
  maxDistM: number;
  sampleFailures: string[];
};

export type StressSummary = {
  generatedAt: string;
  seed: number;
  totalTrips: number;
  passed: number;
  failed: number;
  passRatePct: number;
  stationsCovered: number;
  categories: Record<string, CategoryStats>;
  notes: string[];
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function offsetGeo([lon, lat]: [number, number], distM: number, bearingRad: number): [number, number] {
  const dx = Math.sin(bearingRad) * distM;
  const dy = Math.cos(bearingRad) * distM;
  return [
    lon + dx / (111320 * Math.cos((lat * Math.PI) / 180)),
    lat + dy / 111320,
  ];
}

function allPointsFinite(route: { points: Array<{ x: number; y: number; z: number }> }): boolean {
  return route.points.length > 0 && route.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
}

function isStepFreeEntrance(e: ReturnType<typeof listEntrances>[number]): boolean {
  return e.accessibility !== "stairs" && e.accessibility !== "escalator";
}

function record(stats: CategoryStats, ok: boolean, distM: number, err?: string) {
  stats.total++;
  if (ok) {
    stats.passed++;
  } else {
    stats.failed++;
    if (err && stats.sampleFailures.length < 10) stats.sampleFailures.push(err);
  }
  if (Number.isFinite(distM) && distM >= 0) {
    stats.avgDistM += distM;
    if (distM > stats.maxDistM) stats.maxDistM = distM;
  }
}

export function runStressTrips(opts?: { seed?: number; count?: number; rootDir?: string }): StressSummary {
  const seed = opts?.seed ?? 20270101;
  const totalCount = opts?.count ?? 1200;
  const rootDir = opts?.rootDir ?? resolve(".");
  const rng = mulberry32(seed);
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)];

  const schDir = resolve(rootDir, "public/transit/schematics");
  const indexRaw = JSON.parse(readFileSync(resolve(schDir, "index.json"), "utf8")) as { stations?: IndexEntry[] } | IndexEntry[];
  const entries = Array.isArray(indexRaw) ? indexRaw : (indexRaw.stations ?? []);
  const subwayStat = JSON.parse(readFileSync(resolve(rootDir, "public/transit/subway.json"), "utf8")) as StaticSystem;

  const loaded: Array<{ entry: IndexEntry; schematic: StationSchematic; entrances: ReturnType<typeof listEntrances>; platforms: ReturnType<typeof listPlatforms> }> = [];
  for (const entry of entries) {
    const file = entry.file ?? `${entry.id}.json`;
    const schematic = JSON.parse(readFileSync(resolve(schDir, file), "utf8")) as StationSchematic;
    loaded.push({
      entry,
      schematic,
      entrances: listEntrances(schematic),
      platforms: listPlatforms(schematic),
    });
  }

  const accessibleStations = loaded.filter((s) => s.entrances.some(isStepFreeEntrance));
  const transferStations = loaded.filter((s) => {
    const routes = new Set(s.platforms.flatMap((p) => p.routes ?? []));
    return routes.size >= 2;
  });
  const elevatorStations = loaded.filter((s) =>
    (s.schematic.graph?.edges ?? []).some((e) => e.kind === "elevator" && Boolean(e.equipment_id)),
  );
  const stationsCoveredSet = new Set<string>();

  const nDirect = Math.round(totalCount * (400 / 1200));
  const nTransfer = Math.round(totalCount * (300 / 1200));
  const nNotice = Math.round(totalCount * (250 / 1200));
  const nBus = totalCount - nDirect - nTransfer - nNotice;

  const categories: Record<string, CategoryStats> = {
    direct_entrance_to_platform: { total: 0, passed: 0, failed: 0, avgDistM: 0, maxDistM: 0, sampleFailures: [] },
    subway_to_subway_transfer: { total: 0, passed: 0, failed: 0, avgDistM: 0, maxDistM: 0, sampleFailures: [] },
    notices_and_elevator_outages: { total: 0, passed: 0, failed: 0, avgDistM: 0, maxDistM: 0, sampleFailures: [] },
    subway_to_bus_handoff: { total: 0, passed: 0, failed: 0, avgDistM: 0, maxDistM: 0, sampleFailures: [] },
  };

  // 1. Direct entrance-to-platform trips (mix standard & step-free across all 457 hubs)
  for (let i = 0; i < nDirect; i++) {
    const wantStepFree = i % 3 === 0;
    const st = wantStepFree ? pick(accessibleStations) : pick(loaded);
    stationsCoveredSet.add(st.entry.id);
    const plat = pick(st.platforms);
    const route = pick(plat.routes ?? ["A"]);
    const dir = (plat.direction === "N" || plat.direction === "S" ? plat.direction : "N");
    const originBase = st.entry.origin ?? st.schematic.origin!;
    const dist = 40 + rng() * 460;
    const nearGeo = offsetGeo(originBase, dist, rng() * Math.PI * 2);

    const res = resolveWorkingEntrance(st.schematic, {
      mode: "board",
      nearGeo,
      targetRoute: route,
      direction: dir,
      stepFree: wantStepFree,
      outages: new Set(),
    });
    const wait = res.graphResult
      ? computePlatformWait({
          route,
          streetDistM: dist,
          indoorDistM: res.graphResult.distanceM,
          elevatorsCount: res.graphResult.equipmentUsed.length,
          stairsCount: wantStepFree ? 0 : 1,
          arrivalTimesSec: [1000 + 240, 1000 + 600],
          nowSec: 1000,
        })
      : null;

    if (!res.graphResult) {
      record(categories.direct_entrance_to_platform, false, 0, `${st.entry.id} (${route} ${dir}, stepFree=${wantStepFree}): no route`);
    } else if (!allPointsFinite(res.graphResult.route)) {
      record(categories.direct_entrance_to_platform, false, res.graphResult.distanceM, `${st.entry.id}: non-finite coords`);
    } else if (wantStepFree && !res.graphResult.stepFree) {
      record(categories.direct_entrance_to_platform, false, res.graphResult.distanceM, `${st.entry.id}: step-free trip used non-step-free edge`);
    } else if (!wait || !Number.isFinite(wait.waitMin)) {
      record(categories.direct_entrance_to_platform, false, res.graphResult.distanceM, `${st.entry.id}: wait calculation failed`);
    } else {
      record(categories.direct_entrance_to_platform, true, res.graphResult.distanceM);
    }
  }

  // 2. Subway-to-subway transfers across multi-line hubs
  for (let i = 0; i < nTransfer; i++) {
    const wantStepFree = i % 3 === 0;
    const pool = wantStepFree ? transferStations.filter((s) => s.entrances.some(isStepFreeEntrance)) : transferStations;
    const st = pick(pool.length ? pool : transferStations);
    stationsCoveredSet.add(st.entry.id);
    const routes = [...new Set(st.platforms.flatMap((p) => p.routes ?? []))];
    const fromRoute = pick(routes);
    const toChoices = routes.filter((r) => r !== fromRoute);
    const toRoute = pick(toChoices.length ? toChoices : routes);
    const fromPlat = st.platforms.find((p) => p.routes?.includes(fromRoute));
    const toPlat = st.platforms.find((p) => p.routes?.includes(toRoute) && p.id !== fromPlat?.id) ?? st.platforms.find((p) => p.routes?.includes(toRoute));
    const fromDir = fromPlat?.direction === "N" || fromPlat?.direction === "S" ? fromPlat.direction : undefined;
    const toDir = toPlat?.direction === "N" || toPlat?.direction === "S" ? toPlat.direction : undefined;

    const res = computeStationRoute(st.schematic, {
      mode: "transfer",
      fromRoute,
      fromDirection: fromDir,
      targetRoute: toRoute,
      direction: toDir,
      stepFree: wantStepFree,
    });

    if (!res) {
      // Some stations have no step-free internal transfer even if they have a street elevator.
      const anyRes = computeStationRoute(st.schematic, { mode: "transfer", fromRoute, fromDirection: fromDir, targetRoute: toRoute, direction: toDir, stepFree: false });
      if (wantStepFree && anyRes && !st.schematic.graph?.edges.some((e) => e.kind === "elevator")) {
        record(categories.subway_to_subway_transfer, true, 0);
      } else {
        record(categories.subway_to_subway_transfer, false, 0, `${st.entry.id} (${fromRoute}->${toRoute}, stepFree=${wantStepFree}): no transfer path`);
      }
    } else if (!allPointsFinite(res.route)) {
      record(categories.subway_to_subway_transfer, false, res.distanceM, `${st.entry.id}: non-finite transfer coords`);
    } else if (wantStepFree && !res.stepFree) {
      record(categories.subway_to_subway_transfer, false, res.distanceM, `${st.entry.id}: step-free transfer used stairs`);
    } else {
      record(categories.subway_to_subway_transfer, true, res.distanceM);
    }
  }

  // 3. Live MTA notice & elevator outage trips (platform swaps, skipped stops, broken primary elevator)
  for (let i = 0; i < nNotice; i++) {
    const modeKind = i % 3;
    if (modeKind === 0) {
      // Elevator outage: pin an entrance using an elevator and mark that equipment_id out of service.
      const st = pick(elevatorStations);
      stationsCoveredSet.add(st.entry.id);
      const elevEdges = (st.schematic.graph?.edges ?? []).filter((e) => e.kind === "elevator" && e.equipment_id);
      const brokenId = pick(elevEdges).equipment_id!;
      const plat = pick(st.platforms);
      const route = pick(plat.routes ?? ["A"]);
      const dir = plat.direction === "N" || plat.direction === "S" ? plat.direction : "N";
      const res = resolveWorkingEntrance(st.schematic, {
        mode: "board",
        targetRoute: route,
        direction: dir,
        stepFree: true,
        outages: new Set([brokenId]),
      });
      if (res.graphResult) {
        const hitBroken = res.graphResult.equipmentUsed.includes(brokenId);
        const ok = !hitBroken && res.graphResult.stepFree && allPointsFinite(res.graphResult.route);
        record(categories.notices_and_elevator_outages, ok, res.graphResult.distanceM, ok ? undefined : `${st.entry.id}: routed over broken ${brokenId}`);
      } else {
        // Properly refused and flagged blockedByOutage (no silent bad route!).
        record(categories.notices_and_elevator_outages, res.blockedByOutage, 0, res.blockedByOutage ? undefined : `${st.entry.id}: outage ${brokenId} blocked without blockedByOutage flag`);
      }
    } else if (modeKind === 1) {
      // Platform-change alert swapping N -> S or S -> N.
      const st = pick(loaded);
      stationsCoveredSet.add(st.entry.id);
      const plat = pick(st.platforms);
      const route = pick(plat.routes ?? ["A"]);
      const stopIds = st.entry.stopIds ?? [st.entry.id];
      const targetDir: "N" | "S" = i % 2 === 0 ? "N" : "S";
      const altDir: "N" | "S" = targetDir === "N" ? "S" : "N";
      const alert: TransitAlert = {
        id: `sim-plat-${i}`,
        kind: "planned",
        type: "Station Notice",
        reroute: true,
        text: `${route} boards from ${altDir === "N" ? "uptown" : "downtown"} platform at ${st.entry.station}`,
        agency: "MTA",
        routes: [route],
        stops: stopIds,
        changes: [
          {
            alertId: `sim-plat-${i}`,
            kind: "platform",
            route,
            names: [st.entry.station],
            toward: targetDir === "N" ? "uptown" : "downtown",
            platform: altDir === "N" ? "uptown" : "downtown",
            notice: `Board ${route} on the ${altDir === "N" ? "uptown" : "downtown"} platform`,
          },
        ],
      };
      const notice = resolveWalkNotices({ alerts: [alert], stat: subwayStat, stopIds, route, direction: targetDir });
      const ok = Boolean(notice.platformNotice) && notice.effectiveDirection === altDir;
      record(categories.notices_and_elevator_outages, ok, 0, ok ? undefined : `${st.entry.id}: platform swap ${route} ${targetDir}->${altDir} got dir=${notice.effectiveDirection} notice=${notice.platformNotice}`);
    } else {
      // Skipped-stop notice at random station.
      const st = pick(loaded);
      stationsCoveredSet.add(st.entry.id);
      const plat = pick(st.platforms);
      const route = pick(plat.routes ?? ["A"]);
      const stopIds = st.entry.stopIds ?? [st.entry.id];
      const alert: TransitAlert = {
        id: `sim-skip-${i}`,
        kind: "planned",
        type: "Station Notice",
        reroute: false,
        text: `${route} trains skip ${st.entry.station}`,
        agency: "MTA",
        routes: [route],
        stops: stopIds,
        changes: [
          {
            alertId: `sim-skip-${i}`,
            kind: "skip",
            route,
            names: [st.entry.station],
            toward: null,
            notice: `${route} trains skip ${st.entry.station}`,
          },
        ],
      };
      const notice = resolveWalkNotices({ alerts: [alert], stat: subwayStat, stopIds, route, direction: "N" });
      const ok = Boolean(notice.skipNotice);
      record(categories.notices_and_elevator_outages, ok, 0, ok ? undefined : `${st.entry.id}: skip notice missed for ${route} (${st.entry.station})`);
    }
  }

  // 4. Subway-to-bus & bus-to-subway handoffs
  for (let i = 0; i < nBus; i++) {
    const wantStepFree = i % 3 === 0;
    const isSubwayToBus = i % 2 === 0;
    const st = wantStepFree ? pick(accessibleStations) : pick(loaded);
    stationsCoveredSet.add(st.entry.id);
    const plat = pick(st.platforms);
    const route = pick(plat.routes ?? ["A"]);
    const dir = plat.direction === "N" || plat.direction === "S" ? plat.direction : "N";
    const originBase = st.entry.origin ?? st.schematic.origin!;
    const busStopGeo = offsetGeo(originBase, 40 + rng() * 220, rng() * Math.PI * 2);

    const mode = isSubwayToBus ? "exit" : "board";
    const res = resolveWorkingEntrance(st.schematic, {
      mode,
      nearGeo: busStopGeo,
      targetRoute: route,
      direction: dir,
      stepFree: wantStepFree,
      outages: new Set(),
    });
    const doorGeo = res.entrance?.geo;
    const transferDist = doorGeo ? haversineM(doorGeo, busStopGeo) : NaN;
    const eligible = st.entrances.filter((e) => Boolean(e.geo) && (!wantStepFree || isStepFreeEntrance(e)));
    const closestGeoDist = eligible.length ? Math.min(...eligible.map((e) => haversineM(e.geo!, busStopGeo))) : NaN;

    if (!res.graphResult || !doorGeo) {
      record(categories.subway_to_bus_handoff, false, 0, `${st.entry.id} (${mode}, stepFree=${wantStepFree}): no exit/entry door`);
    } else if (!allPointsFinite(res.graphResult.route)) {
      record(categories.subway_to_bus_handoff, false, transferDist, `${st.entry.id}: non-finite handoff route`);
    } else if (wantStepFree && !res.graphResult.stepFree) {
      record(categories.subway_to_bus_handoff, false, transferDist, `${st.entry.id}: step-free bus handoff used stairs`);
    } else if (transferDist > 600) {
      record(categories.subway_to_bus_handoff, false, transferDist, `${st.entry.id}: bus handoff too far (${Math.round(transferDist)}m)`);
    } else if (Number.isFinite(closestGeoDist) && transferDist > closestGeoDist + 160) {
      // Allow reasonable indoor tradeoff when picking an accessible door vs crow-flies closer door, flag big regressions.
      record(categories.subway_to_bus_handoff, false, transferDist, `${st.entry.id}: chose door ${Math.round(transferDist)}m from bus stop vs closest ${Math.round(closestGeoDist)}m`);
    } else {
      record(categories.subway_to_bus_handoff, true, transferDist);
    }
  }

  let totalPassed = 0;
  let totalFailed = 0;
  for (const s of Object.values(categories)) {
    totalPassed += s.passed;
    totalFailed += s.failed;
    s.avgDistM = s.total > 0 ? Math.round(s.avgDistM / s.total) : 0;
    s.maxDistM = Math.round(s.maxDistM);
  }

  return {
    generatedAt: new Date().toISOString(),
    seed,
    totalTrips: totalCount,
    passed: totalPassed,
    failed: totalFailed,
    passRatePct: Number(((totalPassed / totalCount) * 100).toFixed(1)),
    stationsCovered: stationsCoveredSet.size,
    categories,
    notes: [
      "Exercises production resolveWorkingEntrance, computeStationRoute, resolveWalkNotices, and computePlatformWait across public/transit/schematics/.",
      "Subway-to-bus handoffs validate exit/entry door selection with realistic 40-260 m bus-stop offsets; live street-sidewalk polylines require network routing.",
    ],
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const get = (f: string, d: string) => {
    const i = args.indexOf(f);
    return i >= 0 && args[i + 1] ? args[i + 1] : d;
  };
  const seed = Number(get("--seed", "20270101"));
  const count = Number(get("--count", "1200"));
  const out = resolve(get("--out", "docs/qa/epistemic-graph/last-stress-summary.json"));
  const summary = runStressTrips({ seed, count });
  writeFileSync(out, JSON.stringify(summary, null, 2) + "\n");
  console.log(`\n=== STRESS TRIPS SUMMARY (${summary.passed}/${summary.totalTrips} = ${summary.passRatePct}% across ${summary.stationsCovered} hubs) ===`);
  for (const [k, s] of Object.entries(summary.categories)) {
    console.log(`  ${k}: ${s.passed}/${s.total} passed (avg=${s.avgDistM}m, max=${s.maxDistM}m)`);
    for (const f of s.sampleFailures.slice(0, 4)) console.log(`    FAIL: ${f}`);
  }
}
