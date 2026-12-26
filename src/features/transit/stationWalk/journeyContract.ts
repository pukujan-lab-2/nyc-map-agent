/**
 * Single source of truth connecting live MTA notices/outages, working entrance
 * selection, real sidewalk-and-crosswalk street approaches (OpenTripPlanner or
 * pedestrian street router), indoor 3D station routing, and live wait times.
 *
 * Pure and dependency-light so every seam invariant can be tested deterministically
 * across all 457 NYC station schematics without WebGL or network calls.
 */
import type { TransitAlert } from "../hooks";
import type { StaticSystem } from "../model";
import type { NormalizedRoute, StationSchematic } from "@/lib/map/three/schematicStation";
import {
  computeStationRoute,
  haversineM,
  isRouteBlockedByOutage,
  listEntrances,
  listPlatforms,
  type StationRouteMode,
  type StationRouteQuery,
  type StationRouteResult,
} from "@/lib/map/three/stationGraphRouter";
import {
  computePlatformWait,
  resolveWalkNotices,
  type PlatformWaitResult,
  type WalkNoticeResult,
} from "./liveWalkContext";

export const OUTDOOR_MIN_M = 25;
export const OUTDOOR_MAX_M = 1500;
export const PLANNED_TAIL_MAX_M = 400;
export const MAX_OUTDOOR_VERTICES = 64;

export type StreetApproachSource = "otp" | "osrm" | "none";
export type OutdoorStatus = "otp" | "osrm" | "none" | "offline-skipped";

export function projectGeoToLocal(geo: [number, number], origin: [number, number]): [number, number] {
  const [oLon, oLat] = origin;
  return [
    (geo[0] - oLon) * 111320 * Math.cos((oLat * Math.PI) / 180),
    (geo[1] - oLat) * 111320,
  ];
}

export function polylineDistanceM(coords: ReadonlyArray<[number, number]>): number {
  let sum = 0;
  for (let i = 1; i < coords.length; i++) {
    sum += haversineM(coords[i - 1], coords[i]);
  }
  return sum;
}

/**
 * When a planned trip walks more than ~1.2 km before reaching the station, keep
 * the final `maxMeters` approaching the entrance door (interpolating the exact
 * cut vertex) while preserving the full real walking distance for wait times.
 */
export function sliceTailCoords(
  coords: ReadonlyArray<[number, number]>,
  maxMeters = PLANNED_TAIL_MAX_M,
): Array<[number, number]> {
  if (coords.length < 2) return coords.map((c) => [c[0], c[1]]);
  const total = polylineDistanceM(coords);
  if (total <= maxMeters) return coords.map((c) => [c[0], c[1]]);

  let acc = 0;
  const out: Array<[number, number]> = [[coords[coords.length - 1][0], coords[coords.length - 1][1]]];
  for (let i = coords.length - 1; i >= 1; i--) {
    const a = coords[i];
    const b = coords[i - 1];
    const seg = haversineM(a, b);
    if (acc + seg >= maxMeters) {
      const remain = Math.max(0, maxMeters - acc);
      const t = seg > 0 ? remain / seg : 0;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      break;
    }
    acc += seg;
    out.push([b[0], b[1]]);
  }
  return out.reverse();
}

function downsamplePreserveEnds(
  pts: ReadonlyArray<[number, number]>,
  maxCount: number,
): Array<[number, number]> {
  if (pts.length <= maxCount) return [...pts];
  const out: Array<[number, number]> = [pts[0]];
  const step = (pts.length - 1) / (maxCount - 1);
  for (let i = 1; i < maxCount - 1; i++) {
    out.push(pts[Math.round(i * step)]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

type EntranceNode = ReturnType<typeof listEntrances>[number];

export type WorkingEntranceResult = {
  entranceId: string;
  entrance: EntranceNode | undefined;
  graphResult: StationRouteResult | null;
  blockedByOutage: boolean;
};

/**
 * Resolves the exact working entrance and indoor route together, honoring live
 * elevator outages. If a requested entrance is blocked by an outage (for example
 * in step-free mode), retries without pinning that entrance so BOTH the outdoor
 * sidewalk walk and the indoor 3D route move to the nearest working backup door.
 */
export function resolveWorkingEntrance(
  schematic: StationSchematic,
  opts: {
    mode: StationRouteMode;
    explicitEntranceId?: string;
    nearGeo?: [number, number];
    targetRoute?: string;
    direction?: "N" | "S" | "";
    targetStopId?: string;
    fromRoute?: string;
    fromDirection?: "N" | "S" | "";
    fromStopId?: string;
    stepFree: boolean;
    outages: ReadonlySet<string>;
  },
): WorkingEntranceResult {
  const entrances = listEntrances(schematic);
  const baseQuery: StationRouteQuery = {
    mode: opts.mode,
    targetRoute: opts.mode === "exit" ? undefined : opts.targetRoute || undefined,
    direction: opts.mode === "exit" ? undefined : (opts.direction || undefined),
    targetStopId: opts.mode === "exit" ? undefined : opts.targetStopId,
    fromRoute: opts.mode === "board" ? undefined : (opts.mode === "exit" ? opts.targetRoute || undefined : opts.fromRoute),
    fromDirection: opts.mode === "board" ? undefined : (opts.mode === "exit" ? (opts.direction || undefined) : (opts.fromDirection || undefined)),
    fromStopId: opts.mode === "transfer" ? opts.fromStopId : undefined,
    stepFree: opts.stepFree,
    outOfServiceEquipment: opts.outages.size ? opts.outages : undefined,
  };

  let graphResult: StationRouteResult | null = null;
  if (opts.explicitEntranceId) {
    graphResult = computeStationRoute(schematic, {
      ...baseQuery,
      entranceId: opts.explicitEntranceId,
    });
  }
  if (!graphResult) {
    graphResult = computeStationRoute(schematic, {
      ...baseQuery,
      entranceId: undefined,
      nearGeo: opts.nearGeo,
    });
  }

  const blockedByOutage = !graphResult
    ? isRouteBlockedByOutage(schematic, {
        ...baseQuery,
        entranceId: undefined,
        nearGeo: opts.nearGeo,
      })
    : false;

  const fallbackEntrance =
    (opts.explicitEntranceId ? entrances.find((e) => e.id === opts.explicitEntranceId) : undefined) ??
    entrances.find((e) => !opts.stepFree || (e.accessibility !== "stairs" && e.accessibility !== "escalator")) ??
    entrances[0];

  const resolvedId = graphResult?.entranceId ?? fallbackEntrance?.id ?? "";
  const entrance = entrances.find((e) => e.id === resolvedId) ?? fallbackEntrance;
  return { entranceId: resolvedId, entrance, graphResult, blockedByOutage };
}

export type AttachedApproachResult = {
  route: NormalizedRoute;
  outdoorVertices: number;
  streetDistanceM: number;
  outdoorStatus: OutdoorStatus;
};

/**
 * Prepends a real multi-vertex sidewalk-and-crosswalk street path onto an indoor
 * 3D station route. Never invents a straight line across city blocks: when no
 * real street path is available (`source === "none"`), returns the indoor route
 * untouched and reports `"offline-skipped"` if the rider started outdoors.
 */
export function attachStreetApproach(opts: {
  route: NormalizedRoute;
  schematic: StationSchematic;
  nearGeo?: [number, number];
  entranceGeo?: [number, number];
  approachCoords?: ReadonlyArray<[number, number]>;
  approachLabel?: string;
  entranceLabel?: string;
  source: StreetApproachSource;
  fullWalkDistanceM?: number;
}): AttachedApproachResult {
  const { route, schematic, nearGeo, entranceGeo, approachCoords, approachLabel, entranceLabel, source } = opts;

  if (source === "none" || !approachCoords || approachCoords.length < 2 || !schematic.origin) {
    const startDist = nearGeo && entranceGeo ? haversineM(nearGeo, entranceGeo) : 0;
    return {
      route,
      outdoorVertices: 0,
      streetDistanceM: 0,
      outdoorStatus: startDist >= OUTDOOR_MIN_M && startDist <= OUTDOOR_MAX_M ? "offline-skipped" : "none",
    };
  }

  const fullM =
    typeof opts.fullWalkDistanceM === "number" && Number.isFinite(opts.fullWalkDistanceM) && opts.fullWalkDistanceM > 0
      ? opts.fullWalkDistanceM
      : polylineDistanceM(approachCoords);

  const displayCoords =
    source === "otp" && fullM > 1200 ? sliceTailCoords(approachCoords, PLANNED_TAIL_MAX_M) : approachCoords;

  const doorPt = route.points[0];
  const projected: Array<[number, number]> = [];
  for (const c of displayCoords) {
    const p = projectGeoToLocal(c, schematic.origin);
    const prev = projected[projected.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= 1.5) {
      projected.push(p);
    }
  }

  // Drop trailing vertices already sitting on the entrance door so the seam joins cleanly.
  while (projected.length > 0) {
    const last = projected[projected.length - 1];
    if (Math.hypot(last[0] - doorPt.x, last[1] - doorPt.y) < 2) {
      projected.pop();
    } else {
      break;
    }
  }

  if (!projected.length) {
    return {
      route,
      outdoorVertices: 0,
      streetDistanceM: fullM,
      outdoorStatus: source,
    };
  }

  const capped = downsamplePreserveEnds(projected, MAX_OUTDOOR_VERTICES);
  const label = `Walk from ${approachLabel || "your location"} to ${entranceLabel || "the entrance"}`;
  const outdoorPoints = capped.map(([x, y]) => ({
    x,
    y,
    z: 0,
    level: doorPt.level,
    label,
  }));

  const k = outdoorPoints.length;
  const combinedRoute: NormalizedRoute = {
    ...route,
    points: [...outdoorPoints, ...route.points],
    steps: [
      { start: 0, end: k, progress: 0 },
      ...route.steps.map((cue, i) => ({
        ...cue,
        start: cue.start + k,
        end: cue.end + k,
        progress: (i + 1) / route.steps.length,
      })),
    ],
  };

  return {
    route: combinedRoute,
    outdoorVertices: k,
    streetDistanceM: fullM,
    outdoorStatus: source,
  };
}

export type JourneyPlan = {
  notices: WalkNoticeResult;
  effectiveDirection: "N" | "S" | "";
  platformDir: "N" | "S" | undefined;
  entranceId: string;
  entrance: EntranceNode | undefined;
  entranceLabel: string | undefined;
  graphResult: StationRouteResult | null;
  blockedByOutage: boolean;
  route: NormalizedRoute | null;
  outdoorVertices: number;
  streetDistanceM: number;
  outdoorStatus: OutdoorStatus;
  waitInfo: PlatformWaitResult | null;
  shortNotice: string | null;
  fullNotice: string | null;
  platformTag: string | null;
};

/**
 * Single orchestrator producing one internally consistent journey state across
 * live notices, working entrance selection, outdoor sidewalk geometry, indoor
 * station routing, and live platform wait times.
 */
export function buildJourneyPlan(input: {
  schematic: StationSchematic;
  legacyRoute?: NormalizedRoute | null;
  mode: StationRouteMode;
  explicitEntranceId?: string;
  nearGeo?: [number, number];
  targetRoute: string;
  direction: "N" | "S" | "";
  targetStopId?: string;
  fromRoute?: string;
  fromDirection?: "N" | "S" | "";
  fromStopId?: string;
  stepFree: boolean;
  outages: ReadonlySet<string>;
  alerts: TransitAlert[];
  stat: StaticSystem | undefined;
  stopIds: string[];
  approachCoords?: ReadonlyArray<[number, number]>;
  approachSource: StreetApproachSource;
  fullWalkDistanceM?: number;
  approachLabel?: string;
  arrivalTimesSec: number[];
  nowSec: number;
  exploring?: boolean;
}): JourneyPlan {
  const { schematic, mode, targetRoute, direction, stopIds } = input;
  const hasGraph = Boolean(schematic.graph?.nodes?.length && schematic.graph?.edges?.length);
  const platforms = hasGraph ? listPlatforms(schematic) : [];

  // 1. Live notice & outage resolver (runs first, once).
  const notices = resolveWalkNotices({
    alerts: input.alerts,
    stat: input.stat,
    stopIds,
    route: targetRoute,
    direction,
  });
  const effectiveDirection = notices.effectiveDirection || direction;

  // 2. Working entrance picker + indoor route (uses post-notice direction & outages).
  const entRes = hasGraph
    ? resolveWorkingEntrance(schematic, {
        mode,
        explicitEntranceId: input.explicitEntranceId,
        nearGeo: input.nearGeo,
        targetRoute,
        direction: effectiveDirection,
        targetStopId: input.targetStopId,
        fromRoute: input.fromRoute,
        fromDirection: input.fromDirection,
        fromStopId: input.fromStopId,
        stepFree: input.stepFree,
        outages: input.outages,
      })
    : {
        entranceId: "",
        entrance: undefined,
        graphResult: null,
        blockedByOutage: false,
      };

  const entranceLabel = entRes.entrance?.name || (entRes.entrance ? "Street entrance" : undefined);
  const baseRoute = hasGraph ? entRes.graphResult?.route ?? null : input.legacyRoute ?? null;

  // 3. Real sidewalk-and-crosswalk outdoor approach.
  const attached =
    baseRoute && mode === "board"
      ? attachStreetApproach({
          route: baseRoute,
          schematic,
          nearGeo: input.nearGeo,
          entranceGeo: entRes.entrance?.geo,
          approachCoords: input.approachCoords,
          approachLabel: input.approachLabel,
          entranceLabel,
          source: input.approachSource,
          fullWalkDistanceM: input.fullWalkDistanceM,
        })
      : null;

  const route = attached?.route ?? baseRoute;
  const outdoorVertices = attached?.outdoorVertices ?? 0;
  const streetDistanceM = attached?.streetDistanceM ?? 0;
  const outdoorStatus = attached?.outdoorStatus ?? "none";

  // 4. Live platform wait time using REAL sidewalk distance + post-notice direction.
  const activeLine = targetRoute.replace(/X$/, "");
  const platformDir =
    effectiveDirection || platforms.find((n) => n.id === entRes.graphResult?.platformNodeId)?.direction;

  const waitInfo =
    mode === "exit" || !activeLine || !stopIds.length
      ? null
      : computePlatformWait({
          route: activeLine,
          streetDistM: streetDistanceM,
          indoorDistM: entRes.graphResult?.distanceM ?? 0,
          elevatorsCount: route?.steps.filter((s) => s.connector?.kind === "elevator").length ?? 0,
          stairsCount: route?.steps.filter((s) => s.connector && s.connector.kind !== "elevator").length ?? 0,
          arrivalTimesSec: input.arrivalTimesSec,
          nowSec: input.nowSec,
        });

  // 5. Canonical notice chip + 3D platform highlight tag.
  const liveNotice = notices.skipNotice ?? notices.platformNotice;
  const platformChanged = Boolean(notices.platformNotice && notices.effectiveDirection);
  const exploring = Boolean(input.exploring);
  const shortNotice = exploring
    ? null
    : entRes.blockedByOutage
      ? "Elevator out · tap accessibility for stairs"
      : notices.skipNotice
        ? notices.skipNotice
        : platformChanged
          ? `${activeLine || "Train"} · Boards ${notices.effectiveDirection === "N" ? "Uptown" : "Downtown"} plat`
          : liveNotice;
  const fullNotice = entRes.blockedByOutage
    ? "An elevator outage blocks this step-free path. Open the drawer and tap the accessibility button to preview stairs."
    : liveNotice;
  const platformTag =
    !exploring && !notices.skipNotice && platformChanged && activeLine
      ? `${notices.effectiveDirection === "N" ? "Uptown" : "Downtown"} · ${
          direction && direction !== notices.effectiveDirection
            ? `${direction === "S" ? "Downtown" : "Uptown"} `
            : ""
        }${activeLine} here`
      : null;

  return {
    notices,
    effectiveDirection,
    platformDir,
    entranceId: entRes.entranceId,
    entrance: entRes.entrance,
    entranceLabel,
    graphResult: entRes.graphResult,
    blockedByOutage: entRes.blockedByOutage,
    route,
    outdoorVertices,
    streetDistanceM,
    outdoorStatus,
    waitInfo,
    shortNotice,
    fullNotice,
    platformTag,
  };
}
