/**
 * Multimodal trip search via a self-hosted OpenTripPlanner 2 (GTFS GraphQL
 * `planConnection`). OTP does the routing (subway, bus, LIRR, Metro-North,
 * ferry, SIR, with GTFS-rt); this file is thin glue that ranks its itineraries
 * and maps them onto the app's Trip/Leg contract. See docs/OTP.md.
 */
import { lastWalkLabel } from "./arrivalWalk";
import { z } from "zod";
import type { Leg, LngLatTuple, TripCore } from "../../../src/features/agent/schema";
import { elevatorStatus, routeWalk, serviceAlerts } from "./services";
import { noticesFor, stationOn, type AccessData } from "./access";
import { distM, legStation, openDataEntrances, type Station, type StationEntrances } from "./transit";
import { nyLocalToDate, openPortal, safe, toNyLocal } from "./trip";
import { decodePolyline } from "./polyline";
import { OTP_CONTAINER, waker } from "./sablier";
import { realStop } from "./busStops";
import { crossingAt, crossingLine } from "./crossing";

export { decodePolyline };

const OTP_URL = (process.env.OTP_URL ?? "http://nyc-map-otp:8080").replace(/\/$/, "");
/** On the VPS it sleeps when idle (#44) and loads its graph in under a minute; wait that long first. */
const OTP_WAKE_S = 75;

const QUERY = `query Plan($o: PlanLabeledLocationInput!, $d: PlanLabeledLocationInput!, $dt: PlanDateTimeInput!, $modes: PlanModesInput) {
  planConnection(origin: $o, destination: $d, dateTime: $dt, modes: $modes, first: 8, searchWindow: "PT90M") {
    edges { node {
      start end duration numberOfTransfers walkDistance
      legs {
        mode duration distance realTime headsign transitLeg
        start { scheduledTime estimated { time } }
        end { scheduledTime estimated { time } }
        from { name lat lon stop { gtfsId name } }
        to { name lat lon stop { gtfsId name } }
        route { gtfsId shortName longName color }
        legGeometry { points }
        intermediateStops { name lat lon }
        steps { relativeDirection streetName lat lon }
      }
    } }
  }
}`;

const place = z.object({ name: z.string().nullable(), lat: z.number(), lon: z.number(), stop: z.object({ gtfsId: z.string(), name: z.string() }).nullable().optional() });
const time = z.object({ scheduledTime: z.string(), estimated: z.object({ time: z.string() }).nullable().optional() });
const otpLeg = z.object({
  mode: z.string(), duration: z.number(), distance: z.number(), realTime: z.boolean().nullable().optional(), headsign: z.string().nullable().optional(), transitLeg: z.boolean().nullable().optional(),
  start: time, end: time, from: place, to: place,
  route: z.object({ gtfsId: z.string(), shortName: z.string().nullable(), longName: z.string().nullable(), color: z.string().nullable() }).nullable().optional(),
  legGeometry: z.object({ points: z.string() }).nullable().optional(),
  intermediateStops: z.array(z.object({ name: z.string(), lat: z.number(), lon: z.number() })).nullable().optional(),
  steps: z.array(z.object({ relativeDirection: z.string().nullable(), streetName: z.string().nullable(), lat: z.number(), lon: z.number() })).nullable().optional(),
});
const itinerary = z.object({ start: z.string(), end: z.string(), duration: z.number(), numberOfTransfers: z.number(), walkDistance: z.number(), legs: z.array(otpLeg) });
export type OtpItinerary = z.infer<typeof itinerary>;
const response = z.object({ data: z.object({ planConnection: z.object({ edges: z.array(z.object({ node: itinerary })) }) }) });

/** ISO with offset for a New York local time, e.g. 2026-10-23T09:00:00-04:00. */
export function nyIso(local: string): string {
  const base = local.slice(0, 16);
  const off = Math.round((Date.parse(`${base}:00Z`) - nyLocalToDate(base).getTime()) / 60000);
  const a = Math.abs(off);
  return `${base}:00${off < 0 ? "-" : "+"}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}

const RAIL_ONLY = { transit: { transit: [{ mode: "SUBWAY" }, { mode: "RAIL" }, { mode: "FERRY" }, { mode: "TRAM" }] } };
const BUS_ONLY = { transit: { transit: [{ mode: "BUS" }] } };

/**
 * What the rider asked for (owner, 2026-10-26): the fastest way (any mode), the subway or the bus
 * only, the least walking, or (#625) a trip that rides a ferry.
 */
export type TripPrefer = "fastest" | "subway" | "bus" | "ferry" | "less-walking";

/** `wheelchair`: the rider uses elevators only (#133); OTP then avoids stairs on the street and prefers accessible stops. */
export interface OtpClient { plan(o: LngLatTuple, d: LngLatTuple, local: string, arriveBy: boolean, prefer?: TripPrefer, wheelchair?: boolean): Promise<OtpItinerary[]> }

/** The plan query with OTP's wheelchair routing switched on. */
export const WHEELCHAIR_QUERY = QUERY.replace("modes: $modes,", "modes: $modes, preferences: { accessibility: { wheelchair: { enabled: true } } },");

export const httpOtp: OtpClient = {
  async plan(o, d, local, arriveBy, prefer = "fastest", wheelchair = false) {
    // Not ready in time: ask anyway; if it is down, planTrip falls back to the built-in router.
    if (!(await waker.ready(OTP_CONTAINER, OTP_WAKE_S))) console.warn(`[otp] not ready after ${OTP_WAKE_S} s of waking`);
    const loc =([lon, lat]: LngLatTuple) => ({ location: { coordinate: { latitude: lat, longitude: lon } } });
    const dt = arriveBy ? { latestArrival: nyIso(local) } : { earliestDeparture: nyIso(local) };
    const once = async (query: string, modes?: unknown) => {
      const res = await fetch(`${OTP_URL}/otp/gtfs/v1`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(12000),
        body: JSON.stringify({ query, variables: { o: loc(o), d: loc(d), dt, modes } }),
      });
      if (!res.ok) throw new Error(`OTP returned ${res.status}`);
      return response.parse(await res.json()).data.planConnection.edges.map((e) => e.node);
    };
    // Wheelchair routing first when asked; an OTP that rejects it still plans the trip, and the app's own step-free check ranks it.
    const ask = (modes?: unknown) => (wheelchair ? once(WHEELCHAIR_QUERY, modes).catch(() => once(QUERY, modes)) : once(QUERY, modes));
    if (prefer === "subway") return ask(RAIL_ONLY);
    if (prefer === "bus") return ask(BUS_ONLY);
    // All modes, plus a rail-only search so a strong bus option cannot crowd the
    // subway/LIRR alternative out of the result page.
    const [all, rail] = await Promise.all([ask(), ask(RAIL_ONLY).catch(() => [])]);
    return [...all, ...rail];
  },
};

const transit = (i: OtpItinerary) => i.legs.filter((l) => l.route);
/** Route bullet: MTA SBS "Q53-SBS" → "Q53+"; ferries use the route name. */
export function bullet(l: Pick<z.infer<typeof otpLeg>, "mode" | "route">): string {
  const r = l.route!;
  // NYC Ferry short names are codes ("RS"); riders know the route name ("Rockaway").
  if (l.mode === "FERRY" && r.longName) return r.longName.replace(/\s+(Route|Ferry Route)$/i, "");
  const s = (r.shortName || r.longName || r.gtfsId.split(":")[1] || "?").replace(/-SBS$/i, "+");
  return s;
}
const signature = (i: OtpItinerary) => transit(i).map(bullet).join(">") || "walk";

/**
 * Top N itineraries: earliest arrival (latest departure for arrive-by), then
 * fewer transfers, then less walking. One per distinct route sequence.
 * "less-walking" puts the shortest walk first; "subway" and "bus" keep only rides on those.
 */
export function rankItineraries(items: OtpItinerary[], n = 3, arriveBy = false, prefer: TripPrefer = "fastest"): OtpItinerary[] {
  const t = (s: string) => new Date(s).getTime();
  const fits = (i: OtpItinerary) => prefer === "bus" ? transit(i).every((l) => l.mode === "BUS")
    : prefer === "subway" ? transit(i).every((l) => l.mode !== "BUS")
    : prefer === "ferry" ? transit(i).some((l) => l.mode === "FERRY") : true;
  const time = (a: OtpItinerary, b: OtpItinerary) => (arriveBy ? t(b.start) - t(a.start) : t(a.end) - t(b.end));
  const sorted = items.filter(fits).sort((a, b) => prefer === "less-walking"
    ? a.walkDistance - b.walkDistance || time(a, b) || a.numberOfTransfers - b.numberOfTransfers
    : time(a, b) || a.numberOfTransfers - b.numberOfTransfers || a.walkDistance - b.walkDistance);
  const seen = new Set<string>(); const out: OtpItinerary[] = [];
  for (const i of sorted) { const k = signature(i); if (seen.has(k)) continue; seen.add(k); out.push(i); if (out.length === n) break; }
  return out;
}

/** "BROADWAY/WHITNEY AV" → "Broadway/Whitney Av" (MTA bus stop names are upper case). */
export function stopName(s: string): string {
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase()).replace(/\b(\d+)(St|Nd|Rd|Th)\b/g, (_, n: string, x: string) => n + x.toLowerCase());
}

const MODE: Record<string, "subway" | "bus" | "rail" | "ferry" | "tram"> = { SUBWAY: "subway", BUS: "bus", RAIL: "rail", FERRY: "ferry", TRAM: "tram", MONORAIL: "tram" };
const NOUN = { subway: "train", bus: "bus", rail: "train", ferry: "ferry", tram: "tram" } as const;
const local = (s: string) => toNyLocal(new Date(s));
const ll = (p: { lon: number; lat: number }): LngLatTuple => [p.lon, p.lat];

async function nearestStation(at: LngLatTuple, src: StationEntrances): Promise<Station | null> {
  const all = await src.stations();
  const best = all.reduce<Station | null>((b, s) => (!b || distM(s.at, at) < distM(b.at, at) ? s : b), null);
  return best && distM(best.at, at) < 250 ? best : null;
}

type OtpLeg = OtpItinerary["legs"][number];
const isSubway = (l: OtpLeg | undefined) => Boolean(l?.route) && MODE[l!.mode] === "subway";
/**
 * A walk on the street between two rides that are not both the subway (owner, 2026-11-28): train, walk,
 * bus, or bus, walk, train. It starts at a station exit or ends at an entrance, and is a street walk, not
 * a transfer inside the station.
 */
function streetChange(legs: OtpLeg[], i: number): boolean {
  const l = legs[i], a = legs[i - 1], b = legs[i + 1];
  return Boolean(l && !l.route && a?.route && b?.route && !(isSubway(a) && isSubway(b)));
}
const geometry = (l: OtpLeg): LngLatTuple[] => {
  const c = l.legGeometry?.points ? decodePolyline(l.legGeometry.points) : [];
  return c.length >= 2 ? c : [ll(l.from), ll(l.to)];
};

/** Map one OTP itinerary onto a Trip (extras: subway exits, elevators, alerts). */
export async function itineraryToTrip(
  it: OtpItinerary,
  origin: { label: string; at: LngLatTuple },
  destination: { label: string; at: LngLatTuple },
  src: StationEntrances = openDataEntrances,
  access: { data: AccessData | null; stepFree: boolean } = { data: null, stepFree: false },
): Promise<TripCore> {
  const legs: Leg[] = [];
  const elevators: string[] = [];
  const routes: string[] = [];
  let exitAdvice: string | null = null;
  let exitFrom: LngLatTuple | null = null;
  const lastTransit = it.legs.reduce((k, l, i) => (l.route ? i : k), -1);
  for (let i = 0; i < it.legs.length; i++) {
    const l = it.legs[i];
    const coords = l.legGeometry?.points ? decodePolyline(l.legGeometry.points) : [];
    const geom: LngLatTuple[] = coords.length >= 2 ? coords : [ll(l.from), ll(l.to)];
    if (!l.route) {
      const prev = it.legs[i - 1]; const next = it.legs[i + 1];
      if (next && streetChange(it.legs, i)) {
        // From the exit the train leg picked to the next stop, on the street.
        const from = exitFrom ?? ll(l.from);
        exitFrom = null;
        const toName = stopName(next.from.stop?.name ?? next.from.name ?? "the stop");
        const bus = MODE[next.mode] === "bus";
        const route = bullet(next);
        const to = bus ? await realStop(ll(next.from), route) : ll(next.from);
        const w = await safe(routeWalk(from, to), { coords: [from, to], distanceM: distM(from, to), durationS: distM(from, to) / 1.35, turns: [] });
        const c = bus ? crossingAt(from, to, geometry(next), toName) : null;
        const label = bus ? `Walk to the ${route} stop at ${toName}.${c ? ` ${crossingLine(c, route)}` : ""}` : `Walk to ${toName}`;
        legs.push({ kind: "walk", label, coords: w.coords.length >= 2 ? w.coords : [from, to], durationS: w.durationS, distanceM: w.distanceM, turns: w.turns });
        continue;
      }
      if (exitFrom && prev && !next) {
        const from = exitFrom;
        const w = await safe(routeWalk(from, destination.at), { coords: [from, destination.at], distanceM: distM(from, destination.at), durationS: distM(from, destination.at) / 1.35, turns: [] });
        legs.push({ kind: "walk", label: lastWalkLabel(stopName(prev.to.stop?.name ?? prev.to.name ?? "the stop"), destination.label), coords: w.coords.length >= 2 ? w.coords : [from, destination.at], durationS: w.durationS, distanceM: w.distanceM, turns: w.turns });
        continue;
      }
      const toName = next ? stopName(next.from.stop?.name ?? next.from.name ?? "the stop") : destination.label;
      const label = !prev ? `Walk to ${toName}` : !next ? lastWalkLabel(stopName(prev.to.stop?.name ?? prev.to.name ?? "the stop"), destination.label) : `Transfer: walk to ${toName}`;
      legs.push({ kind: prev && next ? "transfer" : "walk", label, coords: geom, durationS: l.duration, distanceM: l.distance,
        turns: (l.steps ?? []).filter((s) => s.relativeDirection && !/DEPART|CONTINUE/.test(s.relativeDirection)).map((s) => ({ at: [s.lon, s.lat] as LngLatTuple, text: `Turn ${s.relativeDirection!.toLowerCase().replace(/_/g, " ")} onto ${s.streetName || "the path"}` })) });
      continue;
    }
    const mode = MODE[l.mode] ?? "bus";
    const b = bullet(l); routes.push(b);
    const fromStop = stopName(l.from.stop?.name ?? l.from.name ?? "");
    const toStop = stopName(l.to.stop?.name ?? l.to.name ?? "");
    const stops = (l.intermediateStops ?? []).map((s) => ({ at: [s.lon, s.lat] as LngLatTuple, text: stopName(s.name) }));
    if (mode === "subway") elevators.push(...(await safe(elevatorStatus(fromStop), [])), ...(await safe(elevatorStatus(toStop), [])));
    // The way in, when it matters (#133): with Elevators only on, or a notice closing one of the station's entrances.
    // Other trips keep OTP's walk to the platform, as before.
    const firstRide = !legs.some((x) => x.kind === "ride");
    // Off a bus (or a ferry) and on to the subway on foot: always the way in, nearest where the walk starts.
    const afterStreet = mode === "subway" && streetChange(it.legs, i - 1);
    const inSt = (firstRide || afterStreet) && mode === "subway"
      ? (access.data ? stationOn(access.data.stations, b, ll(l.from), fromStop) : undefined) ?? (afterStreet ? (await safe(nearestStation(ll(l.from), src), null)) ?? undefined : undefined)
      : undefined;
    if (inSt && (afterStreet || (access.data && (access.stepFree || noticesFor(inSt, access.data).length)))) {
      const walkIn = legs[legs.length - 1];
      const toward = afterStreet && walkIn?.kind === "walk" ? walkIn.coords[0] : origin.at;
      const enter = await openPortal(inSt, await safe(src.entrances(inSt.complexId), []), toward, "entry", elevators, access.data, access.stepFree);
      const portalAt: LngLatTuple = [enter.lon, enter.lat];
      const prev = legs[legs.length - 1];
      if (prev && prev.kind === "walk") {
        const w = await safe(routeWalk(prev.coords[0], portalAt), { coords: [prev.coords[0], portalAt], distanceM: distM(prev.coords[0], portalAt), durationS: distM(prev.coords[0], portalAt) / 1.35, turns: [] });
        legs[legs.length - 1] = { ...prev, coords: w.coords.length >= 2 ? w.coords : [prev.coords[0], portalAt], distanceM: w.distanceM, durationS: w.durationS, turns: w.turns };
      }
      legs.push({ kind: "enter", station: legStation(inSt), portal: enter, label: `Enter ${inSt.name} at the ${enter.label}${enter.note ? `. ${enter.note}` : ""}` });
    }
    legs.push({
      kind: "ride", route: b, mode, fromStop, toStop, numStops: stops.length + 1, color: l.route.color ? `#${l.route.color}` : undefined, headsign: l.headsign ?? undefined,
      label: `${b} ${NOUN[mode]} ${fromStop} → ${toStop}${l.headsign ? ` (toward ${l.headsign})` : ""}`,
      coords: geom, durationS: l.duration, stops, underground: mode === "subway", geometrySource: "gtfs-shape",
    });
    // The way out (owner, 2026-11-28): after the last ride, toward the destination; before a walk to a bus,
    // toward that bus's stop, so train, walk, bus comes up the stairs nearest the stop.
    const midExit = mode === "subway" && i !== lastTransit && streetChange(it.legs, i + 1);
    if ((i === lastTransit && mode === "subway") || midExit) {
      const st = (access.data ? stationOn(access.data.stations, b, ll(l.to), toStop) : undefined) ?? await safe(nearestStation(ll(l.to), src), null);
      if (st) {
        const toward = midExit ? ll(it.legs[i + 2].from) : destination.at;
        const exit = await openPortal(st, await safe(src.entrances(st.complexId), []), toward, "exit", elevators, access.data, access.stepFree);
        legs.push({ kind: "exit", station: legStation(st), portal: exit, label: `Use the ${exit.label} at ${st.name}${exit.note ? `. ${exit.note}` : ""}` });
        if (midExit) { exitFrom = [exit.lon, exit.lat]; continue; }
        exitAdvice = `Use the ${exit.label} at ${st.name}.${exit.elevatorOnly ? " It is elevator-only." : ""}${exit.note ? ` ${exit.note}` : ""}`;
        // The walk on from the exit starts at that exit when a closure or Elevators only moved it.
        const next = it.legs[i + 1];
        if (next && !next.route && (access.stepFree || exit.note)) exitFrom = [exit.lon, exit.lat];
      }
    }
  }
  if (!legs.length) legs.push({ kind: "walk", label: `Walk to ${destination.label}`, coords: [origin.at, destination.at], durationS: it.duration, distanceM: it.walkDistance, turns: [] });
  const alerts = await safe(serviceAlerts(routes, Math.floor(new Date(it.start).getTime() / 1000)), []);
  const rt = it.legs.some((l) => l.realTime);
  return {
    id: crypto.randomUUID(), mode: routes.length ? "transit" : "walk", origin, destination,
    departIso: local(it.start), arriveIso: local(it.end), legs, routes, alerts, elevators: [...new Set(elevators)], hazards: [], weather: null, exitAdvice,
    context: [], skips: [], impacts: [], stubbed: rt ? [] : ["Scheduled times (no live predictions for these trips yet)."], planner: "otp",
  };
}
