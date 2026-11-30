/**
 * Which shop a street-level tap lands on. Plain math, no three.js: the sign
 * layer (three/storefronts.ts) draws from the same sizes, so what you can tap
 * is exactly what you can see.
 *
 * A tap used to take the nearest sign within 12 m of wherever its ray entered
 * a building, and only on buildings the city data flags as retail. On Broadway
 * at Fulton Street 27 of 41 shops sit on buildings without that flag, so a tap
 * on them did nothing; a tap on a bare wall opened the shop next door; and a
 * shop upstairs could never be picked (owner, 2026-11-10).
 */
export interface StorefrontSign {
  name: string; cat: string; brg: number; sw: number; fl: number; lng: number; lat: number;
  main?: number; dir?: string; kind?: string; w?: number;
  /** The shop's own frontage along its wall, metres, once placed on the wall as drawn (`frontages`). */
  fw?: number;
}

export const PLATE_H = 0.8;
export const MAIN_PLATE_H = 1.2;
export const FACADE_H = 2.9;
/** Plate centre above the pavement on the ground floor: the sign sits on top of the shop front. */
export const BASE_M = FACADE_H + PLATE_H / 2;
export const FLOOR_M = 3.5;
/**
 * The shop front and its sign lie on the building's wall, a few centimetres out, and win the
 * depth test by polygon offset (three/storefronts.ts). At 6 and 15 cm with nothing else, a front
 * wider than its wall hung past the corner and shimmered against the next wall as you walked.
 */
export const FACADE_GAP_M = 0.03;
export const WALL_GAP_M = 0.05;
/** A wall edge shorter than this is a corner chamfer or jog, not a shop front. */
export const MIN_FRONT_M = 2.5;
/** The small "Directory" board beside a mall's main sign. */
export const BOARD = { w: 1.2, z: 1.6 };

const plateWidth = (s: { sw: number }) => Math.max(0.8, s.sw);
/** Height of the plate's centre: its floor, never sunk into the pavement. */
const plateZ = (s: { fl: number; main?: number }) => Math.max(BASE_M + s.fl * FLOOR_M, (s.main ? MAIN_PLATE_H : PLATE_H) / 2 + 0.3);
/** Width of the painted shop front under a ground-floor sign: never wider than its own wall. */
export const facadeWidth = (s: { sw: number; w?: number; fw?: number }) => s.fw ?? Math.min(Math.max(s.sw + 1.2, 2.4), s.w ?? 8, 8);
/** A ground-floor shop's sign runs across its whole front, over the door; others keep their plate. */
export const signWidth = (s: { sw: number; w?: number; fw?: number; fl: number; main?: number }) => (!s.fl && !s.main ? facadeWidth(s) : plateWidth(s));
/** How far along the wall the Directory board sits from its main sign. */
export const boardOffset = (s: { sw: number }) => plateWidth(s) / 2 + 0.9;

/** The flat pieces a sign draws on its wall: offset along the wall, half width, bottom and top (metres). */
function faces(s: StorefrontSign): Array<{ dx: number; half: number; z0: number; z1: number }> {
  const h = s.main ? MAIN_PLATE_H : PLATE_H, zc = plateZ(s);
  const out = [{ dx: 0, half: signWidth(s) / 2, z0: zc - h / 2, z1: zc + h / 2 }];
  if (!s.fl) out.push({ dx: 0, half: facadeWidth(s) / 2, z0: 0, z1: FACADE_H });
  if (s.main) out.push({ dx: boardOffset(s), half: BOARD.w / 2, z0: BOARD.z - PLATE_H / 2, z1: BOARD.z + PLATE_H / 2 });
  return out;
}

export interface PickRay {
  lng: number; lat: number; alt: number;
  /** Unit direction: east, north, up. */
  dir: [number, number, number];
  /** Camera-to-screen distance in pixels, to turn a finger's width into metres. */
  f?: number;
}

/**
 * The sign whose plate, shop front or directory board the ray passes through
 * first, seen from the front. `maxT` is how far the ray travels before a wall
 * or landmark stops it, so a shop behind a building is not picked through it.
 * Small or distant signs get a 12 px margin so the target is never under 24 px.
 */
export function pickSign<T extends StorefrontSign>(ray: PickRay, signs: readonly T[], maxT = Infinity): T | null {
  const kx = 111_320 * Math.cos((ray.lat * Math.PI) / 180), ky = 111_320;
  const [dx, dy, dz] = ray.dir;
  let best: T | null = null, bestScore = Infinity;
  for (const s of signs) {
    const b = (s.brg * Math.PI) / 180;
    const nx = Math.sin(b), ny = Math.cos(b); // out of the wall
    const tx = -Math.cos(b), ty = Math.sin(b); // along the wall
    const facing = dx * nx + dy * ny;
    if (facing > -0.02) continue; // edge-on, or seen from behind (through the building)
    // The wall plane through the sign, in metres from the camera.
    const px = (s.lng - ray.lng) * kx + nx * WALL_GAP_M, py = (s.lat - ray.lat) * ky + ny * WALL_GAP_M;
    const t = (px * nx + py * ny) / facing;
    if (!(t > 0) || t > maxT) continue;
    const u = (dx * t - px) * tx + (dy * t - py) * ty, z = ray.alt + dz * t;
    const slack = Math.max(0.2, ray.f ? (12 * t) / ray.f : 0);
    for (const f of faces(s)) {
      if (Math.abs(u - f.dx) > f.half + slack || z < f.z0 - slack || z > f.z1 + slack) continue;
      // Nearest wall first; on one wall, the piece whose middle is closest to the tap.
      const score = t + 0.05 * Math.hypot(u - f.dx, z - (f.z0 + f.z1) / 2);
      if (score < bestScore) { best = s; bestScore = score; }
    }
  }
  return best;
}

/** Points in local metres: east, north. */
type Pt = [number, number];

function inside(p: Pt, ring: readonly Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Where on a drawn wall a front goes: its point and facing, the wall's length, and the edge itself. */
export interface WallSpot {
  x: number; y: number; brg: number; w: number;
  /** Which outline and edge of `rings`, how far along it the shop's own point falls, its start and direction. */
  ring: number; edge: number; t: number; a: Pt; u: Pt;
}

/** Smallest and largest front, and the gap left between neighbouring fronts (metres). */
export const FRONT_MIN_M = 2.4, FRONT_MAX_M = 9, FRONT_GAP_M = 0.3;

/**
 * Each shop's frontage on one wall: the wall is shared between the shops on it, each taking the
 * stretch from halfway to its neighbour on one side to halfway to the one on the other (or the wall's
 * end). Joju had a 3 m front drawn on whatever edge the tiles gave it; its share of the real wall is
 * what a rider sees (owner, 2026-11-30). `t` is how far along the wall each shop's point falls, `len`
 * the wall's length. Returns each shop's front width and its middle along the wall, in input order. Pure.
 */
export function frontages(ts: readonly number[], len: number): Array<{ width: number; mid: number }> {
  const order = ts.map((t, i) => ({ t: Math.max(0, Math.min(len, t)), i })).sort((p, q) => p.t - q.t);
  const out = new Array<{ width: number; mid: number }>(ts.length);
  order.forEach(({ t, i }, k) => {
    const lo = k ? (order[k - 1].t + t) / 2 : 0;
    const hi = k < order.length - 1 ? (t + order[k + 1].t) / 2 : len;
    const room = hi - lo - (k ? FRONT_GAP_M / 2 : 0) - (k < order.length - 1 ? FRONT_GAP_M / 2 : 0);
    const width = Math.max(Math.min(room, FRONT_MAX_M), Math.min(FRONT_MIN_M, len));
    // A front narrower than its stretch stays by the shop's own point, inside the stretch.
    const half = width / 2;
    const mid = Math.max(lo + half, Math.min(hi - half, t));
    out[i] = { width: Math.round(width * 10) / 10, mid: Math.max(half, Math.min(len - half, mid)) };
  });
  return out;
}

/**
 * The drawn building wall a shop front belongs on, in local metres. The city tiles snap each shop to
 * a precise footprint, but the walls are drawn from footprints simplified for the tiles, so a front
 * could stand tens of centimetres in front of its wall or hide behind it; and a shop snapped to a
 * corner chamfer stood sideways on the sidewalk (Eyeglass Factory on Broadway, owner, 2026-11-29).
 *
 * With `facing` (the tiles' bearing), this takes the nearest wall edge within `maxD` metres whose
 * outward side faces within 35° of it: the same wall, as drawn. Without it, the nearest wall edge at
 * least MIN_FRONT_M long: a shop moved off a sliver. Either way a front `need` metres wide is placed
 * on the edge, as near the point as fits, facing out of its building. `cut(a, b)` marks an edge that
 * is only where a map tile clipped the footprint. Pure; null keeps the tiles' placement.
 */
export function wallFor(
  p: Pt, rings: ReadonlyArray<readonly Pt[]>, need: number,
  cut: (a: Pt, b: Pt) => boolean = () => false, maxD = 8, facing?: number,
): WallSpot | null {
  let best: WallSpot | null = null, bestD = maxD;
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i];
      const ex = b[0] - a[0], ey = b[1] - a[1], len = Math.hypot(ex, ey);
      if (len < (facing === undefined ? MIN_FRONT_M : 0.5) || cut(a, b)) continue;
      const ux = ex / len, uy = ey / len;
      const t = Math.max(0, Math.min(len, (p[0] - a[0]) * ux + (p[1] - a[1]) * uy));
      const d = Math.hypot(a[0] + ux * t - p[0], a[1] + uy * t - p[1]);
      if (d >= bestD) continue;
      // Out of the building: the side of the edge's middle that is not inside the footprint.
      let nx = uy, ny = -ux;
      const mx = a[0] + ex / 2, my = a[1] + ey / 2;
      if (inside([mx + nx * 0.3, my + ny * 0.3], ring)) { nx = -nx; ny = -ny; }
      const brg = ((Math.atan2(nx, ny) * 180) / Math.PI + 360) % 360;
      if (facing !== undefined && Math.abs(((brg - facing + 540) % 360) - 180) > 35) continue;
      const half = Math.min(need, len) / 2;
      const tc = Math.max(half, Math.min(len - half, t));
      bestD = d;
      best = { x: a[0] + ux * tc, y: a[1] + uy * tc, brg, w: Math.round(len * 10) / 10, ring: rings.indexOf(ring), edge: i, t, a: [a[0], a[1]], u: [ux, uy] };
    }
  }
  return best;
}
