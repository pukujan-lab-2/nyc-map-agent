import { crossingAt, crossingLine, stopName } from "@/lib/transit/crossing";
import { playTripWalk, type Pos, type TripWalk, type WalkLeg, type WalkPortal, type WalkStation } from "@/lib/store/tripWalk";
import type { StaticSystem } from "./model";
import type { StepMap } from "./walkMap";

/**
 * A notice's chosen alternative, played as a trip when it leaves the station (owner, 2026-11-28): walk out, take a
 * bus, go to another station. The trip player plays it in its Auto view (3D in the station to the exit, Street out
 * of the exit to the stop and boarding, 3D behind the bus, Street to the next entrance, 3D down). Steps that stay
 * on the line (ride past and come back, change platforms) give no trip, and the notice keeps its own view.
 *
 * The 161 St elevator outage, step-free "To the B or D": walk east along 161 St to Grand Concourse, a Bx1 or Bx2
 * to Tremont Av, then the elevator at East Tremont Av and Grand Concourse. `noticeTrip` is pure; `playNoticeTrip`
 * also asks Bus Time where the bus stop stands, and hands the trip to the player.
 */
export interface NoticeTripStep { text: string; map: StepMap }
/** A bus stop as /api/transit/bus-stops gives it. */
export interface BusStopSpot { name: string; at: Pos; routes: string[] }
export interface NoticeTripOpts {
  /** Where the rider starts when that is not inside the first station the steps name: the street, by the broken elevator. */
  start?: { at: Pos; label: string };
  /** Bus Time's stops near a point, for where each bus is boarded. */
  stops?: (near: Pos) => BusStopSpot[];
  /** A name for this walk that stays the same each time it is played (the notice and the journey). */
  id?: string;
}

/**
 * A step's words as one trip line: "Going in: walk down 8 Av …" is said "Going in, walk down 8 Av …", because the
 * player says a line a sentence at a time and a short walk can end before the part after the colon (42 St, 2026-11-29).
 */
const oneLine = (t: string) => t.replace(/^([^:.]{1,40}):\s+/, "$1, ").replace(/\.$/, "");

const M_PER_DEG = 111_320;
function metres(a: Pos, b: Pos): number {
  return Math.hypot((b[0] - a[0]) * M_PER_DEG * Math.cos((a[1] * Math.PI) / 180), (b[1] - a[1]) * M_PER_DEG);
}
const WALK_MPS = 1.3;
const BUS_MPS = 5;
const TRAIN_MPS = 9;
/** Bus Time's stop for the route is taken when it is this close to the station the notice boards at. */
const STOP_NEAR_M = 350;
const norm = (r: string) => r.toUpperCase().replace(/(\+|-SBS)$/, "");

/** Which side of the bus's way a point is on: negative is its right, the kerb it stops at. */
function side(p: Pos, a: Pos, b: Pos): number {
  const k = M_PER_DEG * Math.cos((a[1] * Math.PI) / 180);
  const [ux, uy] = [(b[0] - a[0]) * k, (b[1] - a[1]) * M_PER_DEG];
  return ux * ((p[1] - a[1]) * M_PER_DEG) - uy * ((p[0] - a[0]) * k);
}

type Here = { kind: "station"; id: string } | { kind: "street"; at: Pos };

/** The trip a notice's alternative makes, or null when it never leaves the station. */
export function noticeTrip(steps: NoticeTripStep[], sys: StaticSystem, opts: NoticeTripOpts = {}): TripWalk | null {
  const st = (id: string) => sys.stations.features.find((f) => f.properties.id === id);
  const at = (id: string): Pos | undefined => st(id)?.geometry.coordinates as Pos | undefined;
  const station = (id: string): WalkStation | null => {
    const f = st(id);
    return f ? { id, name: f.properties.name, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] } : null;
  };
  const doors = (id: string) => (sys.entrances?.features ?? []).filter((f) => f.properties.id === id).map((f) => ({ at: f.geometry.coordinates as Pos, kind: String(f.properties.kind ?? "Stair") }));
  /** The station's way in or out nearest a point; the one the step names when it names one. */
  const door = (id: string, toward: Pos, named?: Pos): WalkPortal | null => {
    const s = station(id);
    if (!s) return null;
    const all = doors(id);
    const pick = named ? all.find((d) => metres(d.at, named) < 5) ?? { at: named, kind: "Elevator" } : [...all].sort((a, b) => metres(a.at, toward) - metres(b.at, toward))[0];
    const p = pick?.at ?? [s.lon, s.lat];
    const lift = /elevator/i.test(pick?.kind ?? "");
    return { lon: p[0], lat: p[1], label: lift ? "elevator" : "entrance", type: pick?.kind ?? "Station", elevatorOnly: lift, outage: null, note: null };
  };
  const walk = (from: Pos, to: Pos, label: string): WalkLeg => ({ kind: "walk", label, coords: [from, to], durationS: metres(from, to) / WALK_MPS, distanceM: metres(from, to), turns: [] });

  // A shuttle runs in place of the line, and the notice has its own guide for it (the bus corners and the shuttle's
  // route on the map), so it stays in the notice's view.
  if (steps.some((s) => s.map.bus?.some((b) => b.shuttle))) return null;
  const first = steps.flatMap((s) => s.map.stations).find((id) => at(id));
  if (!first) return null;
  let here: Here = opts.start ? { kind: "street", at: opts.start.at } : { kind: "station", id: first };
  const legs: WalkLeg[] = [];
  /** Words of steps that say to walk but give the map nothing to draw ("Walk east along 161 St to Grand Concourse"). */
  let onFoot: string[] = [];
  const posOf = (h: Here): Pos => (h.kind === "street" ? h.at : at(h.id)!);

  /** Up to the street from the station the rider is in, by the way out nearest `toward` (or the one named). */
  const leave = (toward: Pos, label: string, named?: Pos) => {
    if (here.kind !== "station") return;
    const s = station(here.id), p = door(here.id, toward, named);
    if (!s || !p) return;
    // A step's own words are said as they are; with none, "Leave … by the elevator".
    legs.push({ kind: "exit", station: s, portal: p, label: oneLine(label) || `Leave ${s.name}${p.elevatorOnly ? " by the elevator" : ""}` });
    here = { kind: "street", at: [p.lon, p.lat] };
  };
  /** From the street into a station, by the entrance named or the one nearest where the rider is. */
  const enter = (id: string, label: string, named?: Pos) => {
    const s = station(id);
    if (!s) return;
    const from = posOf(here);
    const p = door(id, from, named);
    if (!p) return;
    const to: Pos = [p.lon, p.lat];
    // The step's own words when it says how to walk there ("walk down 8 Av to the Port Authority"); else "Walk to …".
    if (metres(from, to) > 5) legs.push(walk(from, to, onFoot.some((t) => /\bwalk\b/i.test(t)) ? oneLine(onFoot.join(" ")) : [...onFoot, `Walk to ${s.name}`].join(" ")));
    onFoot = [];
    legs.push({ kind: "enter", station: s, portal: p, label: label || `Enter ${s.name}${p.elevatorOnly ? " by the elevator" : ""}` });
    here = { kind: "station", id };
  };

  for (const { text, map: m } of steps) {
    const use = (m.entrances ?? []).filter((e) => e.state === "use" && e.at);
    if (m.ride && at(m.ride.from) && at(m.ride.to)) {
      const r = m.ride;
      const [a, b] = [at(r.from)!, at(r.to)!];
      // Reject zero-distance / same-station rides (audit check E-42: 42 St-Port Authority 0 s leg).
      if (r.from === r.to || metres(a, b) <= 1) continue;
      if (here.kind === "street") enter(r.from, "", use.find((e) => e.station === r.from)?.at);
      else if (here.id !== r.from) here = { kind: "station", id: r.from };
      legs.push({ kind: "ride", mode: "subway", route: r.line, label: text, coords: [a, b], durationS: metres(a, b) / TRAIN_MPS, stops: [], underground: true, geometrySource: "straight-line",
        fromStop: station(r.from)?.name, toStop: station(r.to)?.name });
      here = { kind: "station", id: r.to };
      // "...and leave the station by the elevator at...": out by the entrance the step names.
      const out = use.find((e) => e.station === r.to);
      if (out?.at) leave(out.at, "", out.at);
      continue;
    }
    const bus = m.bus?.[0];
    if (bus) {
      const ids = bus.stops.map((s) => s.station).filter((id) => at(id));
      const boardId = ids[0];
      // One stop named: the bus goes back to where the walk began (the 4 to 170 St, then the Bx1 back to 161 St).
      const alightId = ids.length > 1 ? ids.at(-1)! : first !== boardId ? first : undefined;
      if (!boardId || !alightId) continue;
      const [a, b] = [at(boardId)!, at(alightId)!];
      // Bus Time's stop for this route near the station, on the bus's right as it heads for the next station.
      const spots = (opts.stops?.(a) ?? []).filter((s) => s.routes.some((r) => norm(r) === norm(bus.route)) && metres(s.at, a) <= STOP_NEAR_M);
      const spot = [...spots].sort((x, y) => (Math.sign(side(x.at, a, b)) - Math.sign(side(y.at, a, b))) || metres(x.at, a) - metres(y.at, a))[0];
      const stopAt = spot?.at ?? a;
      const stopLabel = spot ? stopName(spot.name) : `${station(boardId)?.name ?? "the station"}`;
      leave(stopAt, "");
      const from = posOf(here);
      const c = spot ? crossingAt(from, stopAt, [stopAt, b], stopLabel) : null;
      const words = [...onFoot, `Walk to the ${bus.route} stop${spot ? ` at ${stopLabel}` : ""}.`, ...(c ? [crossingLine(c, bus.route)] : [])];
      onFoot = [];
      if (metres(from, stopAt) > 5) legs.push(walk(from, stopAt, words.join(" ")));
      legs.push({ kind: "ride", mode: "bus", route: bus.route, label: text, coords: [stopAt, b], durationS: metres(stopAt, b) / BUS_MPS, stops: [], underground: false, geometrySource: "straight-line",
        fromStop: stopLabel, toStop: station(alightId)?.name });
      here = { kind: "street", at: b };
      // "There, use the elevator at East Tremont Av and Grand Concourse": walk to it and go down.
      const into = use.find((e) => e.station === alightId) ?? use.find((e) => e.station !== boardId);
      if (into) enter(into.station, "", into.at);
      continue;
    }
    const w = m.walk?.find((x) => at(x.from) && at(x.to));
    if (w) {
      if (here.kind === "station" && here.id !== w.from) here = { kind: "station", id: w.from };
      leave(at(w.to)!, "", use.find((e) => e.station === w.from)?.at);
      onFoot.push(text);
      enter(w.to, "", use.find((e) => e.station === w.to)?.at);
      continue;
    }
    // "Coming out: follow signs to the Port Authority Bus Terminal exit and take the elevator up there": out by the
    // elevator the step names at the station the rider is in.
    const out = here.kind === "station" ? use.find((e) => e.station === (here as { id: string }).id) : undefined;
    if (out?.at && /\b(?:coming out|exit|leave|up there)\b/i.test(text)) { leave(out.at, text, out.at); continue; }
    if (/\bwalk\b/i.test(text)) onFoot.push(text);
  }
  // Nothing left the station: the notice keeps its own view.
  if (!legs.some((l) => l.kind === "walk" || l.kind === "exit" || (l.kind === "ride" && l.mode === "bus"))) return null;
  const startAt = opts.start?.at ?? at(first)!;
  const end = legs.at(-1)!;
  const endAt: Pos = "portal" in end ? [end.portal.lon, end.portal.lat] : end.coords.at(-1)!;
  const endName = "portal" in end ? end.station.name : end.kind === "ride" ? end.toStop ?? "the stop" : "the street";
  return {
    id: opts.id ?? `notice-trip:${legs.map((l) => l.kind).join("-")}:${startAt.join(",")}`,
    origin: { label: opts.start?.label ?? station(first)?.name ?? "here", at: startAt },
    destination: { label: endName, at: endAt },
    legs,
  };
}

/**
 * Build the trip and play it in the trip player. Asks Bus Time (/api/transit/bus-stops) where each bus is boarded
 * first; without it, the station stands in for the stop. False when the alternative never leaves the station.
 */
export async function playNoticeTrip(steps: NoticeTripStep[], sys: StaticSystem, opts: Omit<NoticeTripOpts, "stops"> = {}): Promise<boolean> {
  return playNoticeTrips([{ steps, ...(opts.start ? { start: opts.start } : {}) }], sys, opts.id);
}

/**
 * Several detours played one after another as one trip (an elevator outage's step-free ways: going in, then coming
 * out; owner, 2026-11-29). Each detour is built on its own, from its own start; one that never leaves the station
 * adds nothing (OutageWalkCard hands over only when every detour does). False when none leaves the station.
 */
export async function playNoticeTrips(parts: Array<{ steps: NoticeTripStep[]; start?: NoticeTripOpts["start"] }>, sys: StaticSystem, id?: string): Promise<boolean> {
  // Let the walk card that handed over stop its own voice first: stopping it cancels what is being said, and the
  // trip's first line must not be what gets cancelled.
  await new Promise((r) => setTimeout(r, 0));
  const near = new Map<string, BusStopSpot[]>();
  const boards = parts.flatMap((p) => p.steps).flatMap((s) => s.map.bus?.[0]?.stops[0]?.station ?? []);
  await Promise.all(boards.map(async (id) => {
    const f = sys.stations.features.find((x) => x.properties.id === id);
    if (!f) return;
    const [lon, lat] = f.geometry.coordinates;
    const got = await fetch(`/api/transit/bus-stops?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) as { stops?: Array<{ name: string; lat: number; lon: number; routes: string[] }> } | null;
    near.set(id, (got?.stops ?? []).map((s) => ({ name: s.name, at: [s.lon, s.lat], routes: s.routes })));
  }));
  const stops = (p: Pos) => [...near.values()].flat().filter((s) => metres(s.at, p) <= STOP_NEAR_M);
  const trips = parts.flatMap((p) => noticeTrip(p.steps, sys, { ...(p.start ? { start: p.start } : {}), stops }) ?? []);
  if (!trips.length) return false;
  const first = trips[0], last = trips.at(-1)!;
  return playTripWalk({ id: id ?? first.id, origin: first.origin, destination: last.destination, legs: trips.flatMap((t) => t.legs) });
}
