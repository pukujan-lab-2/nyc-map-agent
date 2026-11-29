/**
 * When a walk has arrived at its restroom (#249): within {@link ARRIVE_M} of
 * the restroom itself, never just the end of the route, which the router
 * leaves on the street and can be a block away. The target lives in
 * src/lib/store/restroomWalk.ts so the street-view mini map can point to it.
 */
export { setRestroomWalk as setWalkTarget, useRestroomWalk as useWalkTarget } from "@/lib/store/restroomWalk";

/** Within this many metres of the restroom the walk has arrived (owner, 2026-11-29: "about 25 m"). */
export const ARRIVE_M = 25;
/** A location fix's own error counts for at most this much. */
const SLACK_M = 10;

export function hasArrived(distanceM: number, accuracyM: number | null): boolean {
  return distanceM - Math.min(Math.max(accuracyM ?? 0, 0), SLACK_M) <= ARRIVE_M;
}

/** Degrees clockwise from north, from `from` to `to`: where to face the restroom's building. */
export function bearingTo(from: { lon: number; lat: number }, to: { lon: number; lat: number }): number {
  const k = Math.cos(((from.lat + to.lat) / 2) * (Math.PI / 180));
  const deg = (Math.atan2((to.lon - from.lon) * k, to.lat - from.lat) * 180) / Math.PI;
  return (deg + 360) % 360;
}
