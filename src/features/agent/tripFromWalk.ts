import type { TripWalk } from "@/lib/store/tripWalk";
import { trip, type Trip } from "./schema";

/**
 * A walk handed over from elsewhere (a notice's alternative that leaves the station, src/lib/store/tripWalk.ts) as a
 * Trip the player plays. Its times are rough, from the legs' own lengths; nothing about it is a planned trip.
 */
export function tripFromWalk(w: TripWalk, now = new Date()): Trip {
  const seconds = w.legs.reduce((s, l) => s + ("durationS" in l ? l.durationS : 60), 0);
  const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  return trip.parse({
    id: w.id, mode: "transit", origin: w.origin, destination: w.destination,
    departIso: iso(now), arriveIso: iso(new Date(now.getTime() + seconds * 1000)),
    legs: w.legs, routes: [...new Set(w.legs.flatMap((l) => (l.kind === "ride" ? [l.route] : [])))],
    alerts: [], elevators: [], hazards: [], context: [], stubbed: [],
  });
}
