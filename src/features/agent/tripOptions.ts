import type { Leg, Trip, TripCore } from "./schema";

/**
 * A trip's route options and steps, as Google Maps' transit directions lists them (owner, 2026-11-29:
 * "where is the train I'm taking or transferred to, or alternative routes?"). Pure, so it is tested
 * without the sheet.
 */
export type RideLeg = Extract<Leg, { kind: "ride" }>;

export interface RouteOption {
  trip: TripCore;
  /** The trains and buses in order, for the bullets with arrows between them. */
  rides: RideLeg[];
  /** "09:12", "10:47" as the planner gives them, in New York time. */
  departs: string;
  arrives: string;
  minutes: number;
  walkMinutes: number;
  /** Where you change, in order: "DeKalb Av". */
  transfers: string[];
  /** Every entrance and exit it uses has an elevator or a ramp. */
  stepFree: boolean;
  /** It changes trains fewer times than the fastest option. */
  fewerTransfers: boolean;
  fastest: boolean;
}

const hhmm = (local: string) => local.slice(11, 16);
const minutesBetween = (a: string, b: string) => Math.max(1, Math.round((Date.parse(`${b}:00Z`) - Date.parse(`${a}:00Z`)) / 60000));
const ridesOf = (t: TripCore) => t.legs.filter((l): l is RideLeg => l.kind === "ride");

/** The trip and its alternatives, earliest arrival first, so the rows keep their order whichever one is picked. */
export function routeOptions(trip: Trip): RouteOption[] {
  const { alternatives, ...main } = trip;
  const all: TripCore[] = [main, ...alternatives];
  const sorted = [...all].sort((a, b) => a.arriveIso.localeCompare(b.arriveIso) || minutesBetween(a.departIso, a.arriveIso) - minutesBetween(b.departIso, b.arriveIso));
  const fastest = sorted[0];
  const fastestRides = ridesOf(fastest).length;
  const leastRides = Math.min(...all.map((t) => ridesOf(t).length));
  return sorted.map((t) => {
    const rides = ridesOf(t);
    const doors = t.legs.filter((l) => l.kind === "enter" || l.kind === "exit");
    return {
      trip: t,
      rides,
      departs: hhmm(t.departIso),
      arrives: hhmm(t.arriveIso),
      minutes: minutesBetween(t.departIso, t.arriveIso),
      walkMinutes: Math.round(t.legs.reduce((s, l) => s + (l.kind === "walk" || l.kind === "transfer" ? l.durationS : 0), 0) / 60),
      transfers: rides.slice(1).map((r) => r.fromStop).filter((s): s is string => Boolean(s)),
      stepFree: doors.length > 0 && doors.every((l) => (l.kind === "enter" || l.kind === "exit") && (l.portal.stepFree === true || l.portal.elevatorOnly)),
      fewerTransfers: t !== fastest && rides.length > 0 && rides.length < fastestRides && rides.length === leastRides,
      fastest: t === fastest,
    };
  });
}

export interface TripStep {
  /** "Board the F at Jackson Hts-Roosevelt Av" */
  text: string;
  /** "Toward Coney Island-Stillwell Av · 35 stops · get off at W 8 St-NY Aquarium" */
  detail?: string;
  /** The line, drawn as its bullet before the words. */
  ride?: RideLeg;
  /** What the map shows when the step is tapped. */
  leg: Leg;
}

const minText = (s: number) => `${Math.max(1, Math.round(s / 60))} min`;

/** The picked option's steps: walk to the station, board which line where and toward where, change, get off, walk to the end. */
export function tripSteps(t: TripCore): TripStep[] {
  let rode = 0;
  return t.legs.map((l): TripStep => {
    if (l.kind === "ride") {
      const first = rode++ === 0;
      const vehicle = l.mode === "bus" ? `${l.route} bus` : l.mode === "ferry" ? `${l.route} ferry` : `${l.route}`;
      const at = l.fromStop ? ` at ${l.fromStop}` : "";
      const toward = l.headsign ? `Toward ${l.headsign}` : null;
      const stops = l.numStops ? (l.numStops === 1 ? "1 stop" : `${l.numStops} stops`) : null;
      const off = l.toStop ? `get off at ${l.toStop}` : null;
      return {
        text: first ? `Board the ${vehicle}${at}` : `Change to the ${vehicle}${at}`,
        detail: [toward, stops, minText(l.durationS), off].filter(Boolean).join(" · "),
        ride: l,
        leg: l,
      };
    }
    if (l.kind === "walk" || l.kind === "transfer" || l.kind === "drive") return { text: l.label.split(". ")[0], detail: minText(l.durationS), leg: l };
    // Entrances and exits: the planner's own line ("Use the W exit on M Berger Place at W 8 St-NY Aquarium").
    return { text: l.label, leg: l };
  });
}
