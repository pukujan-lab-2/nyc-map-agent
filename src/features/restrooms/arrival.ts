/**
 * When a walk has arrived at its restroom (#249): within {@link ARRIVE_M} of
 * the restroom itself, never just the end of the route, which the router
 * leaves on the street and can be a block away. The target lives in
 * src/lib/store/restroomWalk.ts so the street-view mini map can point to it.
 */
export { setRestroomWalk as setWalkTarget, useRestroomWalk as useWalkTarget } from "@/lib/store/restroomWalk";

/** Within this many metres of the restroom the walk has arrived (owner, 2026-11-29: "about 25 m"). */
export const ARRIVE_M = 25;
/** Street view preview gets right up to the storefront before framing the door. */
export const PREVIEW_ARRIVE_M = 14;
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

/** Street view steps back this far from the storefront on arrival: across the street, the whole front and its sign in view. */
export const FRAME_M = 22;
/** Closer full-facade framing used at the end of a Street view preview so the awning, door, and pointer fit cleanly on phones too. */
export const PREVIEW_FRAME_M = 22;
/** Tilted gently upward (90° is level) so the shop awning, sign, and pointer stay clear of the bottom card. */
export const PREVIEW_FRAME_PITCH = 92;

/**
 * Where Street view stands to show the restroom's storefront (owner,
 * 2026-11-29: at the door the store filled the screen). From the storefront,
 * back along the way the rider came, {@link FRAME_M} metres, facing it.
 */
export function framingSpot(target: { lon: number; lat: number }, eye: { lon: number; lat: number }, back = FRAME_M): { lon: number; lat: number; heading: number } {
  const away = bearingTo(target, eye);
  const r = (away * Math.PI) / 180;
  const k = Math.cos(target.lat * (Math.PI / 180));
  return {
    lon: target.lon + (back * Math.sin(r)) / (111_320 * k),
    lat: target.lat + (back * Math.cos(r)) / 110_540,
    heading: (away + 180) % 360,
  };
}

/**
 * Google Street View link standing on the street facing the restroom entrance.
 * Passing the building's own coordinates drops into indoor photo spheres when
 * one exists (e.g. Elmhurst Library); stepping out to the street-side camera
 * eye and aiming back at the doorway opens the outdoor street photo instead.
 */
export function arrivalPhotoUrl(
  target: { lon: number; lat: number },
  eye: { lon: number; lat: number } | null,
): string {
  const r6 = (v: number) => v.toFixed(6);
  if (eye) {
    const k = Math.cos(((target.lat + eye.lat) / 2) * (Math.PI / 180));
    const distM = Math.hypot((eye.lon - target.lon) * k * 111_320, (eye.lat - target.lat) * 110_540);
    if (distM >= 2) {
      // Clamp viewpoint to 12–22 m out along the street-side vector so it lands in the roadway, never inside the building.
      const outM = Math.min(22, Math.max(12, distM));
      const away = bearingTo(target, eye);
      const rad = (away * Math.PI) / 180;
      const lat = target.lat + (outM * Math.cos(rad)) / 110_540;
      const lon = target.lon + (outM * Math.sin(rad)) / (111_320 * Math.cos((target.lat * Math.PI) / 180));
      const heading = Math.round(bearingTo({ lon, lat }, target));
      return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${r6(lat)},${r6(lon)}&heading=${heading}&pitch=5`;
    }
  }
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${r6(target.lat)},${r6(target.lon)}`;
}
