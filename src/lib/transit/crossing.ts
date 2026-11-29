type LngLatTuple = [number, number];

/**
 * Where to cross for the bus (owner, 2026-11-28, from the hybrid walk prototype): from a station exit
 * to a bus stop, say which side of the street the stop is on and whether to cross for it. The street is
 * the one the bus runs on, taken from its route line beside the stop; the stop's name ("Jerome Av/Bedford
 * Park Blvd") names that street and the corner to cross at. Pure, so it is tested without the network.
 *
 * Shared by the trip planner (server/features/agent/otp.ts) and a notice detour played as a trip
 * (src/features/transit/noticeTrip.ts).
 *
 * Buses in New York stop at the kerb on their right, so a stop drawn on the route line is taken to be on
 * the right of the way the bus goes.
 */

/** Closer to the route line than this, a point's side is not known from its position. */
const STOP_ON_LINE_M = 2.5;
const EXIT_ON_LINE_M = 4;
/** Further than this from the route line, the exit is not on the bus's street at all. */
const OFF_STREET_M = 120;

type Xy = [number, number];
const M_PER_DEG = 111_320;

function toXy(origin: LngLatTuple): (p: LngLatTuple) => Xy {
  const kx = M_PER_DEG * Math.cos((origin[1] * Math.PI) / 180);
  return (p) => [(p[0] - origin[0]) * kx, (p[1] - origin[1]) * M_PER_DEG];
}

/** Signed metres from the nearest piece of the line (positive: left of the way it runs), and that piece's direction. */
function sideOf(p: Xy, line: Xy[]): { off: number; dir: Xy } | null {
  let best: { d: number; off: number; dir: Xy } | null = null;
  for (let i = 0; i < line.length - 1; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const v: Xy = [b[0] - a[0], b[1] - a[1]];
    const len = Math.hypot(v[0], v[1]);
    if (len < 0.5) continue;
    const u: Xy = [v[0] / len, v[1] / len];
    const t = Math.max(0, Math.min(len, (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1]));
    const q: Xy = [a[0] + u[0] * t, a[1] + u[1] * t];
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    const off = u[0] * (p[1] - a[1]) - u[1] * (p[0] - a[0]);
    if (!best || d < best.d) best = { d, off, dir: u };
  }
  return best && { off: best.off, dir: best.dir };
}

/** The compass side a normal points to: "north", "east", "south" or "west". */
function compass(v: Xy): string {
  const deg = ((Math.atan2(v[0], v[1]) * 180) / Math.PI + 360) % 360;
  return ["north", "east", "south", "west"][Math.round(deg / 90) % 4];
}

/** "BROADWAY/WHITNEY AV" → "Broadway/Whitney Av" (MTA bus stop names are upper case). */
export function stopName(s: string): string {
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase()).replace(/\b(\d+)(St|Nd|Rd|Th)\b/g, (_, n: string, x: string) => n + x.toLowerCase());
}

/** "Jerome Av/Bedford Park Blvd" → the street the stop is on, and the street it is at. */
export function stopStreets(name: string): { on: string | null; at: string | null } {
  const [on, at] = name.split("/").map((s) => s.trim()).filter(Boolean);
  return { on: on ?? null, at: at ?? null };
}

interface Crossing {
  /** The stop is across the street from where you come up. Null: the exit's side is not known. */
  cross: boolean | null;
  /** The side of the street the stop is on. */
  side: string;
  /** The street the bus runs on, when the stop's name gives it. */
  street: string | null;
  /** The cross street at the stop, where to cross. */
  at: string | null;
}

/**
 * Which side of the bus's street the stop is on, and whether the walk from `from` crosses it.
 * `route` is the bus's line from the stop on, first point at the stop. Null when there is no line to go by.
 */
export function crossingAt(from: LngLatTuple, stop: LngLatTuple, route: LngLatTuple[], stopName: string): Crossing | null {
  const xy = toXy(stop);
  const line = route.map(xy);
  const s = sideOf([0, 0], line);
  if (!s) return null;
  // On the line itself: the kerb on the bus's right.
  const stopSide = Math.abs(s.off) >= STOP_ON_LINE_M ? Math.sign(s.off) : -1;
  // The normal toward the stop's side: left of the way the bus runs is (-dy, dx).
  const side = compass(stopSide > 0 ? [-s.dir[1], s.dir[0]] : [s.dir[1], -s.dir[0]]);
  const e = sideOf(xy(from), line);
  const cross = !e || Math.abs(e.off) < EXIT_ON_LINE_M || Math.abs(e.off) > OFF_STREET_M ? null : Math.sign(e.off) !== stopSide;
  const { on, at } = stopStreets(stopName);
  return { cross, side, street: on, at };
}

/**
 * The sentence for the walk: "Cross Jerome Av at Bedford Park Blvd. The Bx95 stop is on the east side."
 * Not crossing: "The Bx95 stop is on this side of Jerome Av, the east side."
 */
export function crossingLine(c: Crossing, bus: string): string {
  const street = c.street ?? "the street";
  if (c.cross === true) return `Cross ${street}${c.at ? ` at ${c.at}` : ""}. The ${bus} stop is on the ${c.side} side.`;
  if (c.cross === false) return `The ${bus} stop is on this side of ${street}, the ${c.side} side.`;
  return `The ${bus} stop is on the ${c.side} side of ${street}.`;
}
