import { EYE_HEIGHT_M } from "@/lib/map/walk";
import type { LngLatTuple } from "./schema";
import { along, bearing as headingOf, cumulative, type Segment } from "./flythrough";

/**
 * The trip preview's street camera: on foot the preview looks through the
 * rider's eyes, 1.7 m up like street view (src/lib/map/walk.ts), from the start
 * until the train and again from getting off (owner, 2026-11-07). Pure, so it is
 * tested without a map.
 */

/**
 * The street the eye looks at, metres ahead. 1.7 m up, 19 m ahead is an 85°
 * tilt, the map's own ceiling outside street view, so the camera is never clamped.
 */
export const LOOK_AHEAD_M = 19;
/**
 * MapLibre keeps the camera above the ground (6.15 raises any camera below
 * sea level), so the eye cannot follow the rider down. Over the first
 * SINK_M of the stairs it sinks to EYE_FLOOR_M while the station shows in x-ray below...
 */
const SINK_M = 1.5;
const EYE_FLOOR_M = 0.4;
/** ...then over the next DIVE_M it rises behind and above the rider, looking down through the ground. */
const DIVE_M = 3;
const CHASE_BACK_M = 24;
const CHASE_UP_M = 14;
/**
 * Seconds the camera takes to ease from one kind of view to the next: into the rider's eyes, up from
 * them to the steady view over a ride, and on to the next stretch of a long ride. Long enough that it
 * reads as a glide, never a cut or a whip pan (owner, 2026-11-29).
 */
export const EYE_BLEND_S = 1.5;

/**
 * What the Auto view (hybrid, owner 2026-11-28) shows for a leg: Street, through the rider's eyes, on a
 * walk along the street and through a station whose inside we have (Fulton St); 3D, the chase camera,
 * everywhere else: the stairs and platforms of a station we have no inside for, a walk below the street,
 * and the ride, train or bus.
 */
export function hybridView(seg: Segment): "street" | "3d" {
  if (seg.kind === "walk") return seg.underground ? "3d" : "street";
  if (seg.kind === "descend" || seg.kind === "ascend") return seg.inside ? "street" : "3d";
  return "3d";
}

type EyeRig = { eye: LngLatTuple; eyeAlt: number; look: LngLatTuple; lookAlt: number };

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

function offset(at: LngLatTuple, east: number, north: number): LngLatTuple {
  return [at[0] + east / (111_320 * Math.cos((at[1] * Math.PI) / 180)), at[1] + north / 111_320];
}

/**
 * Eye and aim for a rider at `at` facing `bearing`, `depth` metres below the
 * street (0 on the street, negative on the stairs). On the street it is a
 * pedestrian's eye; going down it sinks, then rises behind the rider and looks
 * down at them through the dimmed ground. The aim is moved up its ray to the
 * ground, where the map centre has to sit.
 *
 * Without `dive` (a station walked at eye level, drawn over the map below the
 * street) the eye only sinks to the ground, and above the street it climbs
 * with the rider to an elevated platform.
 */
export function eyeRig(at: LngLatTuple, bearing: number, depth = 0, dive = true): EyeRig {
  const r = (bearing * Math.PI) / 180, fx = Math.sin(r), fy = Math.cos(r);
  const z = Math.min(0, depth);
  const up = dive ? 0 : Math.max(0, depth);
  const s = dive ? smooth((-z - SINK_M) / DIVE_M) : 0;
  const lerp = (a: number, b: number) => a + (b - a) * s;
  const ahead = offset(at, fx * LOOK_AHEAD_M, fy * LOOK_AHEAD_M);
  const behind = offset(at, -fx * CHASE_BACK_M, -fy * CHASE_BACK_M);
  const eye: LngLatTuple = [lerp(at[0], behind[0]), lerp(at[1], behind[1])];
  const eyeAlt = lerp(Math.max(EYE_FLOOR_M, EYE_HEIGHT_M + z), CHASE_UP_M) + up;
  let look: LngLatTuple = [lerp(ahead[0], at[0]), lerp(ahead[1], at[1])];
  let lookAlt = z + up;
  if (lookAlt < 0) {
    const t = eyeAlt / (eyeAlt - lookAlt);
    look = [eye[0] + (look[0] - eye[0]) * t, eye[1] + (look[1] - eye[1]) * t];
    lookAlt = 0;
  }
  return { eye, eyeAlt, look, lookAlt };
}

/** A camera pose as MapLibre's jumpTo takes it. */
export type Cam = { center: LngLatTuple; zoom: number; pitch: number; bearing: number; elevation: number };

/** Ease from one pose to another; `t` runs 0..1 and is smoothed at both ends. Bearing turns the short way. */
export function blendCam(a: Cam, b: Cam, t: number): Cam {
  const k = smooth(t);
  const lerp = (x: number, y: number) => x + (y - x) * k;
  const turn = ((b.bearing - a.bearing + 540) % 360) - 180;
  return {
    center: [lerp(a.center[0], b.center[0]), lerp(a.center[1], b.center[1])],
    zoom: lerp(a.zoom, b.zoom),
    pitch: lerp(a.pitch, b.pitch),
    bearing: (((a.bearing + turn * k) % 360) + 360) % 360,
    elevation: lerp(a.elevation, b.elevation),
  };
}

/**
 * The ride, Google Maps' transit preview style (owner, 2026-11-29: "simulation too fast"). The camera
 * rises over the line, tilted a little and turned so the train runs up the screen, and holds still
 * while the train's marker moves along the line and the stops tick past. A long ride is shown a few
 * stops at a time: when the train reaches the end of one stretch, the camera glides on to the next.
 */
export const RIDE_PITCH = 40;
/** Seconds the camera glides from one stretch of a long ride to the next: about a screen's height, so slower than the 1.5 s into and out of the ride. */
export const RIDE_GLIDE_S = 2.5;
/** Stops, and metres of line, one steady view shows at most. */
export const RIDE_WINDOW_STOPS = 8;
export const RIDE_WINDOW_M = 6000;
/** Rides framed whole MapLibre zooms: never so far out the line is a thread, never so close it races. */
const RIDE_MIN_ZOOM = 11;
const RIDE_MAX_ZOOM = 15.5;

/** One steady view of a ride: the stretch from f0 to f1 of its path (0..1). */
export interface RideWindow { f0: number; f1: number }

/**
 * Split a ride into the stretches one steady view each shows: at most RIDE_WINDOW_STOPS stops and
 * RIDE_WINDOW_M metres, each starting at the stop the last one ended on. A ride that fits is one view.
 */
export function rideWindows(seg: Segment): RideWindow[] {
  const total = cumulative(seg.coords).at(-1) ?? 0;
  const stops = (seg.stops ?? []).map((x) => x.f).filter((f) => f > 0 && f < 1).sort((a, b) => a - b);
  if (total <= RIDE_WINDOW_M && stops.length < RIDE_WINDOW_STOPS) return [{ f0: 0, f1: 1 }];
  const out: RideWindow[] = [];
  let f0 = 0, count = 0;
  for (const f of stops) {
    count++;
    if (count >= RIDE_WINDOW_STOPS || (f - f0) * total >= RIDE_WINDOW_M) {
      out.push({ f0, f1: f });
      f0 = f;
      count = 0;
    }
  }
  // Too few stops for the length (an express run, a long bridge): cut the rest by distance alone.
  while ((1 - f0) * total > RIDE_WINDOW_M * 1.25) {
    const f1 = f0 + RIDE_WINDOW_M / total;
    out.push({ f0, f1 });
    f0 = f1;
  }
  // A last stretch of a stop or two goes with the one before, so the camera does not move again for it.
  const last = out.at(-1);
  if (last && (1 - f0) * total < RIDE_WINDOW_M / 3 && count < RIDE_WINDOW_STOPS / 3) last.f1 = 1;
  else out.push({ f0, f1: 1 });
  return out;
}

/** Which steady view shows the train at fraction f of the ride's path. */
export function rideWindowAt(windows: RideWindow[], f: number): number {
  const i = windows.findIndex((w) => f < w.f1);
  return i < 0 ? windows.length - 1 : i;
}

/** The way a ride runs overall, start to end: up the screen in every one of its views, so the camera never turns mid-ride. */
export function rideHeading(seg: Segment): number {
  return headingOf(seg.coords[0], seg.coords[seg.coords.length - 1]);
}

/**
 * The still camera over one stretch of a ride: turned to `heading`, tilted RIDE_PITCH, and zoomed so the
 * stretch fills the clear part of a `width` x `height` pixel map (the panels already in the map's padding).
 */
export function rideFrame(seg: Segment, w: RideWindow, heading: number, width: number, height: number): Cam {
  const cum = cumulative(seg.coords);
  const total = cum.at(-1) || 1;
  const pts: LngLatTuple[] = [along(seg.coords, w.f0), ...seg.coords.filter((_, i) => cum[i] / total > w.f0 && cum[i] / total < w.f1), along(seg.coords, w.f1)];
  const lat0 = pts[0][1];
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const r = (heading * Math.PI) / 180;
  const fwd = [Math.sin(r), Math.cos(r)], right = [Math.cos(r), -Math.sin(r)];
  // Each point in metres, as across (u) and up (v) the turned screen.
  const uv = pts.map((p) => {
    const e = (p[0] - pts[0][0]) * kx, n = (p[1] - lat0) * 111_320;
    return [e * right[0] + n * right[1], e * fwd[0] + n * fwd[1]];
  });
  const us = uv.map((p) => p[0]), vs = uv.map((p) => p[1]);
  const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
  const [cu, cv] = [(u0 + u1) / 2, (v0 + v1) / 2];
  const center: LngLatTuple = [pts[0][0] + (cu * right[0] + cv * fwd[0]) / kx, lat0 + (cu * right[1] + cv * fwd[1]) / 111_320];
  // Tilted, the stretch up the screen is foreshortened; the far end shrinks most, so leave a margin.
  const tilt = Math.cos((RIDE_PITCH * Math.PI) / 180);
  const mpp = Math.max((u1 - u0) / Math.max(1, width * 0.8), ((v1 - v0) * tilt) / Math.max(1, height * 0.7), 1);
  const zoom = Math.log2((40_075_016.686 * Math.cos((center[1] * Math.PI) / 180)) / (512 * mpp));
  return { center, zoom: Math.min(RIDE_MAX_ZOOM, Math.max(RIDE_MIN_ZOOM, zoom)), pitch: RIDE_PITCH, bearing: heading, elevation: 0 };
}
