/**
 * Summarizes live MTA subway overdue terminal holds and live bus bunching from
 * existing GTFS-rt caches without slowing user requests on upstream hiccups.
 */
import { cached as libCached } from "../../lib/ttlCache";
import { loadBuses, loadTrips, cached as routesCached, type TransitTrip } from "./routes";

export type LiveBusPos = {
  id: string;
  route: string;
  dir: number | null;
  lon: number;
  lat: number;
  next: string | null;
  t: number;
};

type TerminalHoldItem = {
  route: string;
  stopId: string;
  overdueSec: number;
};

type BusBunchGroup = {
  route: string;
  dir: number;
  bunchedPairs: number;
};

export type LiveTelemetry = {
  terminalHolds: {
    count: number;
    routes: string[];
    maxOverdueSec: number;
    top: TerminalHoldItem[];
  };
  busBunching: {
    activeBuses: number;
    bunchedPairs: number;
    bunchedRoutes: string[];
    top: BusBunchGroup[];
  };
};

const MIN_TERMINAL_OVERDUE_S = 180;
const MAX_TERMINAL_OVERDUE_S = 3600;
const MAX_BUS_STALE_S = 180;
const MIN_BUNCH_DIST_M = 8;
const MAX_BUNCH_DIST_M = 220;
const EARTH_METERS_PER_DEG_LAT = 111_320;

function metersApart(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const kx = Math.cos(((lat1 + lat2) * 0.5 * Math.PI) / 180);
  const dx = (lon2 - lon1) * kx * EARTH_METERS_PER_DEG_LAT;
  const dy = (lat2 - lat1) * EARTH_METERS_PER_DEG_LAT;
  return Math.hypot(dx, dy);
}

/** Detects origin trains overdue to depart by 3–60 minutes (never flags scheduled layovers). */
export function summarizeTerminalHolds(trips: TransitTrip[], nowSec: number): LiveTelemetry["terminalHolds"] {
  const items: TerminalHoldItem[] = [];
  const routes = new Set<string>();
  let maxOverdueSec = 0;

  for (const t of trips) {
    if (!t.origin || t.stops.length < 2 || !t.route) continue;
    const first = t.stops[0];
    const dep = first[2] ?? first[1];
    const overdue = Math.round(nowSec - dep);
    if (overdue < MIN_TERMINAL_OVERDUE_S || overdue > MAX_TERMINAL_OVERDUE_S) continue;
    routes.add(t.route);
    if (overdue > maxOverdueSec) maxOverdueSec = overdue;
    items.push({ route: t.route, stopId: first[0], overdueSec: overdue });
  }

  items.sort((a, b) => b.overdueSec - a.overdueSec);
  return {
    count: items.length,
    routes: [...routes].sort(),
    maxOverdueSec,
    top: items.slice(0, 10),
  };
}

/** Detects nose-to-tail bus bunching (8–220 m apart on the same route and direction). */
export function summarizeBusBunching(buses: LiveBusPos[], nowSec: number): LiveTelemetry["busBunching"] {
  const groups = new Map<string, { route: string; dir: number; list: LiveBusPos[] }>();
  let activeBuses = 0;

  for (const b of buses) {
    if (!b.route || b.dir === null || !b.next || nowSec - b.t > MAX_BUS_STALE_S) continue;
    activeBuses += 1;
    const key = `${b.route}|${b.dir}`;
    let grp = groups.get(key);
    if (!grp) {
      grp = { route: b.route, dir: b.dir, list: [] };
      groups.set(key, grp);
    }
    grp.list.push(b);
  }

  let bunchedPairs = 0;
  const bunchedRoutes = new Set<string>();
  const top: BusBunchGroup[] = [];

  for (const grp of groups.values()) {
    const { list } = grp;
    if (list.length < 2) continue;
    let pairs = 0;
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        if (list[i].id === list[j].id) continue;
        const d = metersApart(list[i].lat, list[i].lon, list[j].lat, list[j].lon);
        if (d >= MIN_BUNCH_DIST_M && d <= MAX_BUNCH_DIST_M) pairs += 1;
      }
    }
    if (pairs > 0) {
      bunchedPairs += pairs;
      bunchedRoutes.add(grp.route);
      top.push({ route: grp.route, dir: grp.dir, bunchedPairs: pairs });
    }
  }

  top.sort((a, b) => b.bunchedPairs - a.bunchedPairs);
  return {
    activeBuses,
    bunchedPairs,
    bunchedRoutes: [...bunchedRoutes].sort().slice(0, 25),
    top: top.slice(0, 10),
  };
}

export function emptyLiveTelemetry(): LiveTelemetry {
  return {
    terminalHolds: { count: 0, routes: [], maxOverdueSec: 0, top: [] },
    busBunching: { activeBuses: 0, bunchedPairs: 0, bunchedRoutes: [], top: [] },
  };
}

export async function loadLiveTelemetry(): Promise<LiveTelemetry> {
  return libCached("transit:live-ops-telemetry", 60_000, async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const busKey = process.env.MTA_BUSTIME_KEY;
    const [subwayData, busData] = await Promise.all([
      Promise.resolve(routesCached("subway", () => loadTrips("subway")))
        .then((res) => res as { trips?: TransitTrip[] })
        .catch(() => ({ trips: [] as TransitTrip[] })),
      busKey
        ? Promise.resolve(routesCached("bus", () => loadBuses(busKey)))
            .then((res) => res as { buses?: LiveBusPos[] })
            .catch(() => ({ buses: [] as LiveBusPos[] }))
        : Promise.resolve({ buses: [] as LiveBusPos[] }),
    ]);

    return {
      terminalHolds: summarizeTerminalHolds(subwayData.trips ?? [], nowSec),
      busBunching: summarizeBusBunching(busData.buses ?? [], nowSec),
    };
  });
}
