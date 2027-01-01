/**
 * Where the walker may stand in the cartoon city (#341): never inside a building, never against a wall,
 * and on the sidewalk rather than in the road when Street view opens. The cartoon city's worker plans
 * the footprints and streets; the layer hands them here, and the walk code asks before each step.
 * Pure apart from the one plan it holds. No three.js.
 */
// Kept free of the planner's imports: the walk code is in the app's first download.
type Pt = [number, number];
interface CelAnchor { lng: number; lat: number }
const celLocal = (lng: number, lat: number, at: CelAnchor): Pt => [(lng - at.lng) * 111_320 * Math.cos((at.lat * Math.PI) / 180), (lat - at.lat) * 111_320];
function pointInRing([x, y]: Pt, r: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** How high the cartoon city's sidewalk stands above the road (celCityPlan's KERB_H), in metres. */
export const CEL_KERB_H = 0.15;

/** How close to a wall the eye may come, in metres. */
export const WALL_GAP_M = 0.6;
/** How far from a wall, trunk or bench Street view opens, where there is room, in metres. */
export const OPEN_GAP_M = 1.5;

interface CelGround {
  at: CelAnchor;
  /** Building outlines in metres round `at`. */
  rings: Pt[][];
  /** Street centrelines with half the roadway and the sidewalk width, in metres round `at`. */
  segs: Array<{ a: Pt; b: Pt; hw: number; sw: number }>;
}

interface Held extends CelGround {
  kx: number;
  cells: Map<string, number[]>;
  buildingCount: number;
}

const CELL = 20;
let held: Held | null = null;

/** The ground as the cartoon city planned it, and the posts today's prop layers stand on it. */
let planned: CelGround | null = null;
const posts = new Map<string, Array<[number, number]>>();

/** Indexes the planned outlines and the props' posts (0.4 m squares) together. */
function index(): void {
  if (!planned) {
    held = null;
    return;
  }
  const g = planned;
  const kx = 111_320 * Math.cos((g.at.lat * Math.PI) / 180);
  const rings: Pt[][] = [...g.rings];
  for (const list of posts.values()) {
    for (const [lng, lat] of list) {
      const [x, y] = [(lng - g.at.lng) * kx, (lat - g.at.lat) * 111_320];
      rings.push([[x - 0.2, y - 0.2], [x + 0.2, y - 0.2], [x + 0.2, y + 0.2], [x - 0.2, y + 0.2]]);
    }
  }
  const cells = new Map<string, number[]>();
  rings.forEach((r, i) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of r) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    for (let cx = Math.floor((x0 - 1) / CELL); cx <= Math.floor((x1 + 1) / CELL); cx++) {
      for (let cy = Math.floor((y0 - 1) / CELL); cy <= Math.floor((y1 + 1) / CELL); cy++) {
        const k = `${cx},${cy}`;
        const list = cells.get(k);
        if (list) list.push(i);
        else cells.set(k, [i]);
      }
    }
  });
  held = { ...g, rings, kx, cells, buildingCount: g.rings.length };
}

/** Gives the walk code the ground the cartoon city just planned (or null when it stops drawing). */
export function setCelGround(g: CelGround | null): void {
  if (!g && !planned) return;
  planned = g;
  index();
  changed();
}

/**
 * Today's prop layers register where their poles stand (corner signs, bus stop signs), so Street view
 * does not open with one in your face and a walk does not pass through one (Times Square, 110°). Does
 * not tell the prop layers the ground changed: they call this when they place themselves.
 */
export function setPropPosts(layer: string, at: Array<[number, number]>): void {
  const was = posts.get(layer);
  if (was && was.length === at.length && was.every((q, i) => q[0] === at[i][0] && q[1] === at[i][1])) return;
  posts.set(layer, at);
  postsVersion++;
  index();
}
let postsVersion = 0;
/** Changes when a prop layer's posts do: Street view places the walker again until the first step. */
export const celPostsVersion = () => postsVersion;

export const celGroundReady = () => held !== null;
/** Read-only snapshot of the current street segments and anchor for lightweight 2D phone overlays. */
export const getCelGround = (): Readonly<CelGround> | null => held;

const toLL = (h: Held, p: Pt) => ({ lon: h.at.lng + p[0] / h.kx, lat: h.at.lat + p[1] / 111_320 });

function segDist(p: Pt, a: Pt, b: Pt): { d: number; q: Pt } {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  const q: Pt = [a[0] + t * dx, a[1] + t * dy];
  return { d: Math.hypot(p[0] - q[0], p[1] - q[1]), q };
}

/** Whether a point (metres round the held anchor) is inside a building (or prop post, unless `buildingsOnly`) or within the gap of one. */
function blocked(h: Held, p: Pt, gap = WALL_GAP_M, buildingsOnly = false): boolean {
  const list = h.cells.get(`${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`) ?? [];
  for (const i of list) {
    if (buildingsOnly && i >= h.buildingCount) continue;
    const r = h.rings[i];
    if (pointInRing(p, r)) return true;
    for (let k = 0; k < r.length; k++) if (segDist(p, r[k], r[(k + 1) % r.length]).d < gap) return true;
  }
  return false;
}

/**
 * One walking step from `from` to `to`, kept out of buildings: the whole step if it ends clear, else
 * only its east-west or north-south part (so the walker slides along a wall), else no step. Someone
 * already inside (a bad start) may walk anywhere, so they can walk out.
 */
export function clearStep(from: { lon: number; lat: number }, to: { lon: number; lat: number }): { lon: number; lat: number } {
  const h = held;
  if (!h) return to;
  const a = celLocal(from.lon, from.lat, h.at), b = celLocal(to.lon, to.lat, h.at);
  if (blocked(h, a) || !blocked(h, b)) return to;
  for (const c of [[b[0], a[1]], [a[0], b[1]]] as Pt[]) if (!blocked(h, c)) return toLL(h, c);
  return from;
}

/**
 * A camera point moved out of any building (or trunk, or bench) it is in or within `gap` metres of: just
 * past `gap` outside the nearest wall that leads somewhere clear, onto a street if one can. Used for a
 * route followed through a building corner, and with a wider gap where Street view opens.
 */
export function outOfWalls(p: { lon: number; lat: number }, gap = WALL_GAP_M, buildingsOnly = false): { lon: number; lat: number } {
  const h = held;
  if (!h) return p;
  const x = celLocal(p.lon, p.lat, h.at);
  if (!blocked(h, x, gap, buildingsOnly)) return p;
  // Every wall nearby is a way out, nearest first: in a dense block the nearest one often backs onto a
  // neighbour, so stepping out through it lands in the next building (#341: West 44th Street).
  const exits: Array<{ d: number; out: Pt }> = [];
  const seen = new Set<number>();
  const cx = Math.floor(x[0] / CELL), cy = Math.floor(x[1] / CELL);
  for (let i = -3; i <= 3; i++) {
    for (let j = -3; j <= 3; j++) {
      for (const k of h.cells.get(`${cx + i},${cy + j}`) ?? []) {
        if (seen.has(k) || (buildingsOnly && k >= h.buildingCount)) continue;
        seen.add(k);
        const r = h.rings[k];
        for (let e = 0; e < r.length; e++) {
          const a = r[e], b = r[(e + 1) % r.length];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (l < 0.3) continue;
          const s = segDist(x, a, b);
          // Outlines run counter-clockwise, so outward is to the right of each wall.
          const n: Pt = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
          exits.push({ d: s.d, out: [s.q[0] + n[0] * (gap + 0.3), s.q[1] + n[1] * (gap + 0.3)] });
        }
      }
    }
  }
  exits.sort((u, v) => u.d - v.d);
  // Out onto a street's sidewalk if any exit leads there, not into a light well or a gap between buildings.
  const onStreet = (q: Pt) => h.segs.some((sg) => segDist(q, sg.a, sg.b).d < sg.hw + sg.sw + 1);
  const clear = exits.filter((e) => !blocked(h, e.out, gap, buildingsOnly));
  const best = clear.find((e) => onStreet(e.out)) ?? clear[0];
  if (best) return toLL(h, best.out);
  // No room for the wider gap anywhere near: the walking gap will do.
  return gap > WALL_GAP_M ? outOfWalls(p, WALL_GAP_M, buildingsOnly) : p;
}

/**
 * How much room Street view wants ahead of the eye when it opens, in metres. A wall 3 m off still fills
 * the whole picture (Joju, from across Broadway, facing 314°: 3.3 m), so the eye looks for 6.
 */
export const ROOM_AHEAD_M = 6;
/**
 * Room is measured along the view and 10° either side of it, where a wall just off centre still fills
 * the view, and 20° either side, where only something closer than 2.5 m does (a trunk at the edge of
 * the picture, 5th Avenue at 47th Street). Returns how far short of that the eye is: 0 when it has room.
 */
function roomShort(p: { lon: number; lat: number }, bearing: number, need: number): number {
  const centre = Math.min(...[-10, 0, 10].map((d) => roomAhead(p, bearing + d)));
  const side = Math.min(...[-20, 20].map((d) => roomAhead(p, bearing + d)));
  return Math.max(0, need - centre) + Math.max(0, 2.5 - side) + trunkOnLine(p, bearing);
}

/**
 * How squarely a trunk or post (anything under 2 m across) stands in the middle of the view, from 0 (none
 * within 20 degrees of the line of view and 12 m ahead, 30 degrees within 4 m, 45 within 1.5 m) to 1 (dead centre, right in front). Street view's
 * lens is about 90 degrees wide, so a trunk 4 m out and 15 degrees off centre still fills the middle of the
 * picture (Knickerbocker & Willoughby facing 307), and the room-ahead rays 10 degrees apart pass either
 * side of it. Nearness and angle are weighed together, so on a sidewalk lined with trees a step to the
 * side scores better than standing in the row.
 */
const TRUNK_REACH_M = 12;
const TRUNK_ANGLE = (20 * Math.PI) / 180;
const TRUNK_ANGLE_NEAR = (30 * Math.PI) / 180;
const TRUNK_ANGLE_CLOSE = (45 * Math.PI) / 180;
function trunkOnLine(p: { lon: number; lat: number }, bearing: number): number {
  const h = held;
  if (!h) return 0;
  const o = celLocal(p.lon, p.lat, h.at);
  const r = (bearing * Math.PI) / 180, dx = Math.sin(r), dy = Math.cos(r);
  const seen = new Set<number>();
  let worst = 0;
  for (let k = 0; k <= Math.ceil(TRUNK_REACH_M / CELL); k++) {
    const q: Pt = [o[0] + dx * k * CELL, o[1] + dy * k * CELL];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const idx of h.cells.get(`${Math.floor(q[0] / CELL) + i},${Math.floor(q[1] / CELL) + j}`) ?? []) {
        if (seen.has(idx)) continue;
        seen.add(idx);
        const ring = h.rings[idx];
        const xs = ring.map((v) => v[0]), ys = ring.map((v) => v[1]);
        if (Math.max(...xs) - Math.min(...xs) > 2 || Math.max(...ys) - Math.min(...ys) > 2) continue;
        // Its middle and its corners: a bench 1.9 m long reaches well to the side of its middle.
        const pts: Pt[] = [[xs.reduce((a, v) => a + v, 0) / xs.length, ys.reduce((a, v) => a + v, 0) / ys.length], ...ring];
        for (const [x, y] of pts) {
          const along = (x - o[0]) * dx + (y - o[1]) * dy, across = Math.abs((x - o[0]) * dy - (y - o[1]) * dx);
          if (along <= 0.2 || along >= TRUNK_REACH_M) continue;
          // Close up a thing looks wide even off centre (Times Square facing 200: a post 1.8 m out, 26 degrees
          // left; Whitney Av facing 135: a bench back right below the eye).
          const cone = along < 1.5 ? TRUNK_ANGLE_CLOSE : along < 4 ? TRUNK_ANGLE_NEAR : TRUNK_ANGLE;
          const a = Math.atan2(across, along) / cone;
          const v = Math.max(0, 1 - a * a) * (1 - along / TRUNK_REACH_M);
          if (v > worst) worst = v;
        }
      }
    }
  }
  // Ignore a trunk far down the line (dead centre at 11 m scores 0.08) or at the edge of the cone: it is small there.
  return worst < 0.1 ? 0 : worst;
}

/**
 * How far the eye at `p` can look along `bearing` (degrees from north) before it meets a wall, a tree
 * trunk, a bench, a lamp or a traffic light the cartoon city holds, up to `max` metres.
 */
export function roomAhead(p: { lon: number; lat: number }, bearing: number, max = 12): number {
  const h = held;
  if (!h) return max;
  const o = celLocal(p.lon, p.lat, h.at);
  const r = (bearing * Math.PI) / 180, dx = Math.sin(r), dy = Math.cos(r);
  let best = max;
  const seen = new Set<number>();
  for (let k = 0; k <= Math.ceil(max / CELL); k++) {
    const q: Pt = [o[0] + dx * k * CELL, o[1] + dy * k * CELL];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const idx of h.cells.get(`${Math.floor(q[0] / CELL) + i},${Math.floor(q[1] / CELL) + j}`) ?? []) {
        if (seen.has(idx)) continue;
        seen.add(idx);
        const ring = h.rings[idx];
        for (let e = 0; e < ring.length; e++) {
          const a = ring[e], b = ring[(e + 1) % ring.length];
          // Ray o + t (dx, dy) against the segment a + u (b - a).
          const ex = b[0] - a[0], ey = b[1] - a[1], den = dx * ey - dy * ex;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((a[0] - o[0]) * ey - (a[1] - o[1]) * ex) / den, u = ((a[0] - o[0]) * dy - (a[1] - o[1]) * dx) / den;
          if (t > 0 && u >= 0 && u <= 1 && t < best) best = t;
        }
      }
    }
  }
  return best;
}

/**
 * Where Street view opens when the eye would face something at arm's length (a wall, a trunk, a pole,
 * a bench; owner's audit review, #341): stepped back, away from it, half a metre at a time up to 8 m,
 * and up to 1.5 m to either side,
 * until `need` metres are clear ahead (see roomShort), never into a building. Otherwise the clearest
 * of those spots.
 */
export function backOff(p: { lon: number; lat: number }, bearing: number, need = ROOM_AHEAD_M): { lon: number; lat: number } {
  const h = held;
  if (!h || roomShort(p, bearing, need) === 0) return p;
  const o = celLocal(p.lon, p.lat, h.at);
  const r = (bearing * Math.PI) / 180, dx = Math.sin(r), dy = Math.cos(r);
  let best = { p, short: roomShort(p, bearing, need) };
  // Back first, then a step to either side as well (a trunk dead ahead stays dead ahead going back).
  for (let k = 0; k <= 8; k += 0.5) {
    for (const side of [0, 1, -1, 1.5, -1.5]) {
      if (!k && !side) continue;
      const q: Pt = [o[0] - dx * k + dy * side, o[1] - dy * k - dx * side];
      if (blocked(h, q)) continue;
      const ll = toLL(h, q), short = roomShort(ll, bearing, need);
      if (short === 0) return ll;
      // A little against every metre moved, so a near spot wins over a far one that is barely better.
      if (short + 0.03 * (k + Math.abs(side)) < best.short) best = { p: ll, short: short + 0.03 * (k + Math.abs(side)) };
    }
  }
  return best.p;
}

/**
 * Where to stand on opening Street view: a point in the roadway moves to the middle of the nearest
 * sidewalk, the way Google's street view puts you on the pavement. Off the road it stays.
 */
export function toSidewalk(p: { lon: number; lat: number }): { lon: number; lat: number } {
  const h = held;
  if (!h) return p;
  const x = celLocal(p.lon, p.lat, h.at);
  let best: { d: number; q: Pt; s: { hw: number; sw: number } } | null = null;
  for (const s of h.segs) {
    const r = segDist(x, s.a, s.b);
    if (r.d < s.hw && (!best || r.d < best.d)) best = { d: r.d, q: r.q, s };
  }
  if (!best || best.s.sw < 1) return p;
  const dx = x[0] - best.q[0], dy = x[1] - best.q[1];
  const l = Math.hypot(dx, dy);
  // Straight on the centreline: step to its right-hand side.
  let ux = l > 0.05 ? dx / l : 0, uy = l > 0.05 ? dy / l : 0;
  if (l <= 0.05) {
    const seg = h.segs.find((s) => segDist(x, s.a, s.b).d === best.d)!;
    const sl = Math.hypot(seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]) || 1;
    ux = (seg.b[1] - seg.a[1]) / sl;
    uy = -(seg.b[0] - seg.a[0]) / sl;
  }
  const out: Pt = [best.q[0] + ux * (best.s.hw + best.s.sw / 2), best.q[1] + uy * (best.s.hw + best.s.sw / 2)];
  return blocked(h, out) ? p : toLL(h, out);
}

// ---- Props on the cartoon kerb ----

let version = 0;
const listeners = new Set<() => void>();
/** Changes whenever the held ground does: prop layers fold it into their redraw keys. */
export const celGroundVersion = () => version;
/** Calls `cb` whenever the cartoon city's ground arrives or goes, so prop layers place their props again. */
export function onCelGround(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
function changed() {
  version++;
  for (const cb of listeners) cb();
}

/** How far back from the kerb a pole, sign or hydrant stands, in metres. */
export const KERB_SETBACK_M = 0.6;

/**
 * Where a pole, sign, bus stop or hydrant stands in the cartoon city: one standing within `setback`
 * metres of the cartoon road moves to that far behind the kerb on its own side; one inside a building
 * comes out in front of it. Elsewhere, or with no cartoon ground, it stays. A subway stair passes half
 * its width plus a margin, so the whole stairway stands on the sidewalk.
 */
export function toKerb(lng: number, lat: number, setback = KERB_SETBACK_M): [number, number] {
  const h = held;
  if (!h) return [lng, lat];
  let x = celLocal(lng, lat, h.at);
  for (let pass = 0; pass < 2; pass++) {
    let best: { d: number; q: Pt; s: { hw: number; a: Pt; b: Pt } } | null = null;
    for (const s of h.segs) {
      const r = segDist(x, s.a, s.b);
      if (r.d < s.hw + setback - 0.05 && (!best || r.d < best.d)) best = { d: r.d, q: r.q, s };
    }
    if (!best) break;
    let ux = x[0] - best.q[0], uy = x[1] - best.q[1];
    const l = Math.hypot(ux, uy);
    if (l > 0.05) {
      ux /= l;
      uy /= l;
    } else {
      const sl = Math.hypot(best.s.b[0] - best.s.a[0], best.s.b[1] - best.s.a[1]) || 1;
      ux = (best.s.b[1] - best.s.a[1]) / sl;
      uy = -(best.s.b[0] - best.s.a[0]) / sl;
    }
    // Moved off one street, a corner pole may now stand in the crossing street: one more pass.
    x = [best.q[0] + ux * (best.s.hw + setback), best.q[1] + uy * (best.s.hw + setback)];
  }
  const p = outOfWalls(toLL(h, x), WALL_GAP_M, true);
  return [p.lon, p.lat];
}

/** Whether a point stands on the cartoon road (for checks and tests). */
export function onCelRoad(lng: number, lat: number): boolean {
  const h = held;
  if (!h) return false;
  const x = celLocal(lng, lat, h.at);
  return h.segs.some((s) => segDist(x, s.a, s.b).d < s.hw);
}

// The corner audit (scripts/audit-cel-corners.ts) checks the room ahead of every view it shoots.
if ((import.meta.env.DEV || import.meta.env.VITE_E2E) && typeof window !== "undefined") Object.assign(window, { __celRoomAhead: roomAhead, __celTrunkAhead: trunkOnLine });
