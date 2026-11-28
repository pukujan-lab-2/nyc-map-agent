import type { LngLatTuple } from "../../../src/features/agent/schema";
import { distM } from "./transit";

/**
 * The bus stop where it really stands, from MTA Bus Time (the app's /api/transit/bus-stops), for saying
 * which side of the street it is on. The transit feature owns Bus Time; server/app.ts hands its lookup in
 * here, so this feature does not import another. Without one (tests, no Bus Time key) the planner's own
 * stop position is used.
 */
export interface BusStopSpot { name: string; lat: number; lon: number; routes: string[] }
type Finder = (lat: number, lon: number) => Promise<{ stops: BusStopSpot[] }>;
let finder: Finder | null = null;

export function setBusStopFinder(f: Finder | null) {
  finder = f;
}

/** Bus Time's stop for `route` nearest the planner's, if one is this close. */
const SAME_STOP_M = 80;
const norm = (r: string) => r.toUpperCase().replace(/(\+|-SBS)$/, "");

/** Where the stop for `route` near `at` stands, by Bus Time; `at` itself when Bus Time has nothing better. */
export async function realStop(at: LngLatTuple, route: string, find: Finder | null = finder): Promise<LngLatTuple> {
  if (!find) return at;
  const got = await find(at[1], at[0]).catch(() => null);
  const near = (got?.stops ?? [])
    .filter((s) => s.routes.some((r) => norm(r) === norm(route)))
    .map((s) => ({ at: [s.lon, s.lat] as LngLatTuple, d: distM([s.lon, s.lat], at) }))
    .filter((s) => s.d <= SAME_STOP_M)
    .sort((a, b) => a.d - b.d)[0];
  return near?.at ?? at;
}
