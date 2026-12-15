import type { SharedLocation } from "@/lib/geo/sharedLocation";
import { metresApart, type Pos } from "@/lib/geo/walkFix";

// Local estimates for a subway departure. Use the first part of the actual
// ride geometry so curves and nearby tracks in the other direction matter.
function project(track: Pos[], point: Pos) {
  let length = 0, along = 0, distance = Infinity;
  const x = 111320 * Math.cos(point[1] * Math.PI / 180);
  for (let i = 1; i < track.length && length < 1500; i++) {
    const a = track[i-1], b = track[i];
    const dx = (b[0]-a[0])*x, dy = (b[1]-a[1])*111320;
    const size = Math.hypot(dx, dy);
    if (!size) continue;
    const px = (point[0]-a[0])*x, py = (point[1]-a[1])*111320;
    const fraction = Math.max(0, Math.min(1, (px*dx + py*dy)/(size*size)));
    const gap = Math.hypot(px-dx*fraction, py-dy*fraction);
    if (gap < distance) { distance = gap; along = length + fraction*size; }
    length += size;
  }
  return { along, distance };
}

type Sample = { point: Pos; at: number; along: number; speed: number | null };
export type Departure = { last: Sample; start: Sample; moving: number; boarded: boolean };

/** One observation per location timestamp. No timers advance the ride on signal loss. */
export function departure(prev: Departure | null, track: Pos[], fix: SharedLocation, now: number): Departure | null {
  if (fix.status !== "on" || !fix.coords || track.length < 2) return null;
  const at = fix.fixAt;
  if (at == null || at > now || now - at > 15000 || fix.error || fix.accuracy == null || fix.accuracy > 45) return null;
  if (prev && at <= prev.last.at) return prev;
  const point: Pos = [fix.coords.lon, fix.coords.lat];
  const { along, distance } = project(track, point);
  if (distance > 55 || along > 1500) return null;
  const speed = fix.speed != null && fix.speed >= 0 ? fix.speed : null;
  const sample = { point, along, at, speed };
  const waiting = metresApart(track[0], point) <= 120 && (speed == null || speed < 3);
  const reset = waiting ? { start: sample, last: sample, moving: 0, boarded: false } : null;
  if (!prev) return reset;
  const seconds = (at - prev.last.at) / 1000;
  if (seconds > 25 || (speed != null && speed > 32)) return reset;
  const delta = along - prev.last.along;
  if (delta < -20 || metresApart(prev.last.point, point) > 32*seconds + 20) return reset;
  if (seconds < 1) return prev;
  if (speed != null && speed < 3) return reset;
  // Use measured distance when the browser omits speed. Require a stationary
  // or walking baseline, then multiple fixes moving forward beyond GPS noise.
  if (delta < 3 * seconds) return reset;
  const moving = prev.moving + 1;
  const elapsed = (at - prev.start.at) / 1000;
  const travelled = along - prev.start.along;
  const boarded = moving >= 3 && elapsed >= 8 && travelled >= 110 && travelled / elapsed >= 6;
  return { start: prev.start, last: sample, moving, boarded };
}
