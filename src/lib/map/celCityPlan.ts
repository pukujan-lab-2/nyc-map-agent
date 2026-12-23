/**
 * The cel-shaded city's plan (#341): from the city tiles' footprints, the basemap's road lines and the
 * placed shop signs, where every wall, roof, kit piece, street surface, crosswalk, kerb and ink line
 * goes. Pure (no three.js), in local metres around an origin: x east, y north, z up.
 * `three/celCity.ts` turns the plan into meshes.
 */
import { streetWidth } from "./basemap";
import polygonClipping from "polygon-clipping";
import { CEL, WALLS, roofOf } from "./celPalette";
import { cornerOffset, crossingsNear, dirOf } from "./signPlacement";

export type Pt = [number, number];
export type P3 = [number, number, number];

/** The pilot block: Broadway at Dongan Avenue, Elmhurst, around Joju (83-25 Broadway). */
export const CEL_PILOT = { lng: -73.879222, lat: 40.7407803, name: "Joju, Broadway at Dongan Av" } as const;
/** Where the cartoon city is planned round: a point on a 200 m grid near the camera. */
export interface CelAnchor { lng: number; lat: number }
/** Where the cartoon city draws: a box round the five boroughs, which the city tiles cover (past them it finds no buildings). */
const NYC = { w: -74.26, e: -73.69, s: 40.49, n: 40.92 };
/** The street surface reaches this far round the anchor; the anchor moves before the walker gets near its edge. */
export const CEL_ZONE_M = 400;
/** Buildings are drawn this far from the camera; windows, shops and props only within `CEL_NEAR_M`. */
const CEL_FAR_M = 600;
const CEL_NEAR_M = 160;
/** How far round the anchor buildings are planned: the tiles the worker needs cover this circle. */
export const CEL_PLAN_REACH_M = CEL_ZONE_M + CEL_FAR_M / 2;
/** The anchor grid, and how far the camera may wander from its anchor before the city is planned round a new one. */
const ANCHOR_GRID_M = 200;
export const CEL_REANCHOR_M = 160;

export interface CelBudget {
  zoneM: number;
  planReachM: number;
  quickM: number;
  nearM: number;
  reanchorM: number;
  includeCityParks: boolean;
}

export const DESKTOP_CEL_BUDGET: CelBudget = {
  zoneM: CEL_ZONE_M,
  planReachM: CEL_PLAN_REACH_M,
  quickM: 140,
  nearM: CEL_NEAR_M,
  reanchorM: CEL_REANCHOR_M,
  includeCityParks: true,
};

export const COMPACT_CEL_BUDGET: CelBudget = {
  zoneM: 260,
  planReachM: 340,
  quickM: 110,
  nearM: 105,
  reanchorM: 110,
  includeCityParks: false,
};

export function celBudgetFor(compact: boolean): CelBudget {
  return compact ? COMPACT_CEL_BUDGET : DESKTOP_CEL_BUDGET;
}
/** Storey height used to count floors from a roof height. */
const FLOOR_H = 3.2;
/** Ground floor of a shop building: the kit's shop front is 3.75 m tall. */
const SHOP_H = 3.75;
const KERB_H = 0.15;

const M_PER_DEG_LAT = 111_320;
function kxAt(lat: number): number {
  return M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
}
function toLocal(lng: number, lat: number, o: { lng: number; lat: number }): Pt {
  return [(lng - o.lng) * kxAt(o.lat), (lat - o.lat) * M_PER_DEG_LAT];
}
/** Whether the camera is where the cartoon city draws: anywhere in New York City. */
export function inCelCoverage(lng: number, lat: number): boolean {
  return lng > NYC.w && lng < NYC.e && lat > NYC.s && lat < NYC.n;
}
/** The grid point nearest a place: the city is planned round it, so it moves in steps, not with every step taken. */
export function anchorNear(lng: number, lat: number): CelAnchor {
  // One fixed east-west scale for the whole city, so the grid lines never shift.
  const stepLat = ANCHOR_GRID_M / M_PER_DEG_LAT, stepLng = ANCHOR_GRID_M / kxAt(40.7);
  return { lng: Math.round(lng / stepLng) * stepLng, lat: Math.round(lat / stepLat) * stepLat };
}

// ---- Inputs ----

export interface CelBuildingIn { ring: Pt[]; h: number; base?: number; facade?: string; store?: number }
export interface CelRoadIn { line: Pt[]; cls: string; oneway?: number; ramp?: number; brunnel?: string }
export interface CelTreeIn { lng: number; lat: number; top?: number }
export interface CelShopIn { name: string; lng: number; lat: number; brg: number; fw?: number; w?: number; sw: number; cat: string; kind?: string; fl: number; main?: number }

// ---- Outputs ----

export type Piece =
  | "window" | "window_wide" | "door" | "stoop" | "fire_escape" | "water_tower" | "shop_frame" | "shop_glass" | "shop_pier"
  | "shop_door" | "awning" | "gate_box" | "cross" | "produce" | "cafe_table" | "cornice" | "tree" | "lamp"
  | "traffic_light" | "fence" | "bench" | "slide" | "swing" | "climber" | "sign_pole" | "hydrant";
/** Pieces the weakest tier leaves out. Traffic lights stay: they tell you where you may cross. */
export const PROP_PIECES: ReadonlySet<Piece> = new Set(["stoop", "fire_escape", "water_tower", "produce", "cafe_table", "tree", "lamp", "fence", "bench", "slide", "swing", "climber", "hydrant"]);
/** What lies on the ground besides streets: lawns and woods, playground surfacing, and sports courts. */
export type GreenKind = "park" | "grass" | "wood" | "playground" | "pitch";

/** One kit piece: at `p`, its +X along `t`, +Z out along `n` (both unit, horizontal), scaled by `s`. */
export interface Placement { piece: Piece; p: P3; t: Pt; n: Pt; s: P3; tint?: number }
/**
 * A building as drawn: its outline and any holes (outline counter-clockwise, holes clockwise), and the
 * walls to put up, each from its own bottom: a wall a neighbour as tall stands against is left out, and
 * one above a lower neighbour starts at that neighbour's roof.
 */
/** A wall from `a` to `c`, outward to its right, from `from` metres up to `top` (the roof when left out). */
type CelWall = [Pt, Pt, number, number?];
interface CelBuilding { rings: Pt[][]; walls: CelWall[]; h: number; base: number; wall: number; roof: number; style: CelStyle }
interface CelSign { name: string; cat: string; p: P3; t: Pt; n: Pt; w: number; h: number }

// ---- Buildings ----

type CelStyle = "brownstone" | "rowhouse" | "walkup" | "modern" | "tower";

const floorsOf = (h: number) => Math.max(1, Math.round(h / FLOOR_H));

/** A building's look from the tiles' facade class (PLUTO class, floors and year) and its height. */
export function celStyle(facade: string | undefined, h: number): CelStyle {
  const floors = floorsOf(h);
  if (facade === "glass" || facade === "tower" || h > 40) return "tower";
  if (facade === "brownstone") return "brownstone";
  if (facade === "rowhouse" && floors <= 4) return "rowhouse";
  if (facade === "modern" || facade === "school" || facade === "rowhouse") return floors > 8 ? "tower" : "modern";
  return floors > 9 ? "tower" : "walkup";
}

/** A stable small number from a footprint, so colours and choices never change between rebuilds. */
function hashRing(ring: readonly Pt[]): number {
  let h = 2166136261;
  for (const [x, y] of ring.slice(0, 4)) {
    for (const v of [Math.round(x * 1e6), Math.round(y * 1e6)]) h = Math.imul(h ^ v, 16777619) >>> 0;
  }
  return h;
}

function ringArea(r: readonly Pt[]): number {
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

function pointInRing([x, y]: Pt, r: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * A ring with its in-line vertices removed: a vertex goes when the walls either side of it turn by
 * less than about 8 degrees, or when it is under 0.25 m from the one before. `raw` (lng/lat) is kept
 * in step, since tile cuts are judged on it. Pure.
 */
export function straighten(ring: readonly Pt[], raw: readonly Pt[]): [Pt[], Pt[]] {
  let r = [...ring], w = [...raw];
  for (let pass = 0; pass < 3; pass++) {
    const keep: number[] = [];
    for (let i = 0; i < r.length; i++) {
      const a = r[(i + r.length - 1) % r.length], b = r[i], c = r[(i + 1) % r.length];
      const d1 = sub(b, a), d2 = sub(c, b);
      const l1 = len(d1), l2 = len(d2);
      if (l1 < 0.25) continue;
      const cross = (d1[0] * d2[1] - d1[1] * d2[0]) / (l1 * l2 || 1), dot = d1[0] * d2[0] + d1[1] * d2[1];
      if (Math.abs(cross) < 0.14 && dot > 0) continue;
      keep.push(i);
    }
    if (keep.length === r.length || keep.length < 3) break;
    r = keep.map((i) => r[i]);
    w = keep.map((i) => w[i]);
  }
  return [r, w];
}

/** Whether an edge lies on a z16 tile's border, where the tiles cut a footprint in two: not a wall. */
export function onTileBorder(a: Pt, b: Pt): boolean {
  const n = 2 ** 16;
  const tx = (lng: number) => ((lng + 180) / 360) * n;
  const ty = (lat: number) => ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * n;
  const near = (v: number) => Math.abs(v - Math.round(v)) < 0.003; // about 1.4 m at z16
  if (Math.abs(a[0] - b[0]) < 1e-9) return near(tx(a[0]));
  if (Math.abs(a[1] - b[1]) < 1e-9) return near(ty(a[1]));
  return false;
}

/** Distance from p to segment ab, closest point q on it, and unit direction t. */
function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function closestOnSeg(p: Pt, a: Pt, b: Pt): { d: number; q: Pt; t: Pt } | null {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-4) return null;
  const k = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  const q: Pt = [a[0] + k * dx, a[1] + k * dy];
  const l = Math.sqrt(l2);
  return { d: Math.hypot(p[0] - q[0], p[1] - q[1]), q, t: [dx / l, dy / l] };
}

/** A uniform grid over segments or boxes, so "what is near here" never scans the whole city. */
class Grid<T> {
  private cells = new Map<string, T[]>();
  constructor(private size: number) {}
  private key(i: number, j: number) {
    return `${i},${j}`;
  }
  add(item: T, minX: number, minY: number, maxX: number, maxY: number) {
    for (let i = Math.floor(minX / this.size); i <= Math.floor(maxX / this.size); i++) {
      for (let j = Math.floor(minY / this.size); j <= Math.floor(maxY / this.size); j++) {
        const k = this.key(i, j);
        const list = this.cells.get(k);
        if (list) list.push(item);
        else this.cells.set(k, [item]);
      }
    }
  }
  /** Calls `f` for each item in the cells within `r` of (x, y), possibly more than once; stops when `f` returns true. */
  some(x: number, y: number, r: number, f: (item: T) => boolean): boolean {
    for (let i = Math.floor((x - r) / this.size); i <= Math.floor((x + r) / this.size); i++) {
      for (let j = Math.floor((y - r) / this.size); j <= Math.floor((y + r) / this.size); j++) {
        const list = this.cells.get(this.key(i, j));
        if (list) for (const it of list) if (f(it)) return true;
      }
    }
    return false;
  }
}

// ---- Streets ----

/** Roads drawn as street: no footways (OSM maps sidewalks again down their middle), rail, tunnels or raised decks. */
const DRIVEN = new Set(["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service"]);
const CROSSWALK = new Set(["primary", "secondary", "tertiary", "minor"]);
const CENTRE_LINE = new Set(["primary", "secondary", "tertiary"]);
const SIGNAL_CLASSES = new Set(["primary", "secondary", "tertiary"]);

interface Seg { a: Pt; b: Pt; hw: number; sw: number; cls: string; road: number; two: boolean }

function keepRoad(r: CelRoadIn): boolean {
  return DRIVEN.has(r.cls) && r.brunnel !== "tunnel" && !(r.brunnel === "bridge" && (r.cls === "motorway" || r.cls === "trunk"));
}

/** Cuts a polyline to the part inside a circle of radius `rad` around the origin. */
export function clipToCircle(line: readonly Pt[], rad: number): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  const inside = (p: Pt) => Math.hypot(p[0], p[1]) <= rad;
  const cross = (a: Pt, b: Pt): Pt => {
    // Solve |a + t(b - a)| = rad for the t in [0, 1] where the segment leaves or enters.
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const A = dx * dx + dy * dy, B = 2 * (a[0] * dx + a[1] * dy), C = a[0] ** 2 + a[1] ** 2 - rad * rad;
    const disc = Math.sqrt(Math.max(0, B * B - 4 * A * C));
    const ts = [(-B - disc) / (2 * A), (-B + disc) / (2 * A)].filter((t) => t >= 0 && t <= 1);
    const t = inside(a) ? Math.max(...ts) : Math.min(...ts);
    return [a[0] + t * dx, a[1] + t * dy];
  };
  for (let i = 0; i < line.length; i++) {
    const p = line[i];
    if (i === 0) {
      if (inside(p)) cur.push(p);
      continue;
    }
    const q = line[i - 1];
    if (inside(q) && inside(p)) cur.push(p);
    else if (inside(q) && !inside(p)) {
      cur.push(cross(q, p));
      out.push(cur);
      cur = [];
    } else if (!inside(q) && inside(p)) cur = [cross(q, p), p];
    else if (segDist([0, 0], q, p) < rad) {
      out.push([cross(q, p), cross(p, q)]);
    }
  }
  if (cur.length > 1) out.push(cur);
  return out.filter((l) => l.length > 1);
}

function circle(c: Pt, r: number, n: number): Pt[] {
  return Array.from({ length: n }, (_, i) => [c[0] + r * Math.cos((i / n) * Math.PI * 2), c[1] + r * Math.sin((i / n) * Math.PI * 2)] as Pt);
}

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const add = (a: Pt, b: Pt, k = 1): Pt => [a[0] + b[0] * k, a[1] + b[1] * k];
const len = (a: Pt) => Math.hypot(a[0], a[1]);
const unit = (a: Pt): Pt => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l];
};
const left = (a: Pt): Pt => [-a[1], a[0]];

interface Leg { dir: Pt; hw: number; cls: string; room: number }

/** Lines meet at a shared vertex; three or more distinct directions make an intersection. */
function intersections(segs: Seg[]): Array<{ at: Pt; legs: Leg[] }> {
  const nodes = new Map<string, { at: Pt; legs: Leg[] }>();
  const key = (p: Pt) => `${Math.round(p[0] * 4)},${Math.round(p[1] * 4)}`;
  const push = (p: Pt, q: Pt, s: Seg) => {
    const k = key(p);
    const n = nodes.get(k) ?? { at: p, legs: [] };
    const dir = unit(sub(q, p));
    // The same road seen twice (tile buffers) or a straight line through: one leg per direction.
    if (!n.legs.some((l) => l.dir[0] * dir[0] + l.dir[1] * dir[1] > 0.97)) n.legs.push({ dir, hw: s.hw, cls: s.cls, room: len(sub(q, p)) });
    nodes.set(k, n);
  };
  for (const s of segs) {
    push(s.a, s.b, s);
    push(s.b, s.a, s);
  }
  return [...nodes.values()].filter((n) => n.legs.length >= 3);
}

/**
 * The rounded kerb corner between two neighbouring legs: the patch of road between the two kerb lines
 * and an arc of radius `r` tangent to both, as a polygon, plus the arc itself.
 */
export function fillet(at: Pt, l1: Leg, l2: Leg, r: number): { patch: Pt[]; arc: Pt[]; centre: Pt } | null {
  // l2 is counter-clockwise of l1. The kerb lines facing each other: l1's left edge, l2's right edge.
  const e1 = add(at, left(l1.dir), l1.hw), e2 = add(at, left(l2.dir), -l2.hw);
  const cross = l1.dir[0] * l2.dir[1] - l1.dir[1] * l2.dir[0];
  if (cross < 0.2) return null; // nearly straight or reflex: no corner to round
  // Corner P = e1 + u l1.dir = e2 + v l2.dir.
  const d = sub(e2, e1);
  const u = (d[0] * l2.dir[1] - d[1] * l2.dir[0]) / cross;
  const P = add(e1, l1.dir, u);
  const half = Math.acos(Math.max(-1, Math.min(1, l1.dir[0] * l2.dir[0] + l1.dir[1] * l2.dir[1]))) / 2;
  const centre = add(P, unit(add(l1.dir, l2.dir)), r / Math.sin(half));
  const along = r / Math.tan(half);
  if (along + Math.max(0, u) > Math.min(l1.room, l2.room) * 0.8) return null;
  const T1 = add(P, l1.dir, along), T2 = add(P, l2.dir, along);
  const a1 = Math.atan2(T1[1] - centre[1], T1[0] - centre[0]);
  let da = Math.atan2(T2[1] - centre[1], T2[0] - centre[0]) - a1;
  // The short way round is the side facing the corner P.
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  const steps = 8;
  const arc: Pt[] = [];
  for (let i = 0; i <= steps; i++) arc.push([centre[0] + r * Math.cos(a1 + (da * i) / steps), centre[1] + r * Math.sin(a1 + (da * i) / steps)]);
  return { patch: [P, ...arc], arc, centre };
}

/**
 * Streets that cross, or end on another street, without sharing a vertex there (common once tiles are
 * simplified) are cut at the crossing point, so both carry the same vertex and the crossing gets its
 * crosswalks and rounded corners. A street ending within 2 m of another is snapped onto it. Pure.
 */
export function splitAtCrossings(segs: readonly Seg[]): Seg[] {
  const grid = new Grid<number>(30);
  segs.forEach((s, i) => grid.add(i, Math.min(s.a[0], s.b[0]) - 2, Math.min(s.a[1], s.b[1]) - 2, Math.max(s.a[0], s.b[0]) + 2, Math.max(s.a[1], s.b[1]) + 2));
  const cuts: Array<Array<{ t: number; p: Pt }>> = segs.map(() => []);
  const snapA: Array<Pt | null> = segs.map(() => null), snapB: Array<Pt | null> = segs.map(() => null);
  segs.forEach((s, i) => {
    const r = sub(s.b, s.a), L = len(r);
    const seen = new Set<number>();
    const x0 = Math.min(s.a[0], s.b[0]), x1 = Math.max(s.a[0], s.b[0]), y0 = Math.min(s.a[1], s.b[1]), y1 = Math.max(s.a[1], s.b[1]);
    grid.some((x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) / 2 + 2, (j) => {
      if (j <= i || seen.has(j)) return false;
      seen.add(j);
      const o = segs[j];
      if (o.road === s.road) return false;
      const q = sub(o.b, o.a), M = len(q);
      const den = r[0] * q[1] - r[1] * q[0];
      if (Math.abs(den) < 1e-9) return false;
      const d = sub(o.a, s.a);
      const t = (d[0] * q[1] - d[1] * q[0]) / den, u = (d[0] * r[1] - d[1] * r[0]) / den;
      // A real crossing, or one street ending on the other (up to 2 m short or over).
      const et = 2 / L, eu = 2 / M;
      if (!(t > -et && t < 1 + et && u > -eu && u < 1 + eu)) return false;
      // Where the two lines meet: on both, so each street can be cut or stretched to it.
      const p: Pt = add(s.a, r, t);
      const mark = (k: number, w: number) => {
        if (w > 1e-6 && w < 1 - 1e-6) cuts[k].push({ t: w, p });
        else if (w <= 1e-6) snapA[k] = p;
        else snapB[k] = p;
      };
      mark(i, t);
      mark(j, u);
      return false;
    });
  });
  const out: Seg[] = [];
  segs.forEach((s, i) => {
    const a = snapA[i] ?? s.a, b = snapB[i] ?? s.b;
    const pts = [a, ...cuts[i].sort((x, y) => x.t - y.t).map((c) => c.p), b];
    for (let k = 1; k < pts.length; k++) if (len(sub(pts[k], pts[k - 1])) > 0.05) out.push({ ...s, a: pts[k - 1], b: pts[k] });
  });
  return out;
}

interface StreetPlan { roads: Pt[][]; markings: Array<{ pts: Pt[]; yellow: boolean }>; kerbs: Array<[Pt, Pt, Pt]>; kerbInk: Array<[Pt, Pt]>; lamps: Array<{ p: Pt; n: Pt }>; lights: Array<{ p: Pt; n: Pt }>; segs: Seg[]; paved: (p: Pt, pad?: number) => boolean }

/**
 * Streets near the origin as one surface: roads, rounded corners, crosswalks, centre lines and kerbs.
 * Segments are taken whole, never cut at the circle: each piece of ground then depends only on the tile
 * data, not on where the circle sits, so walking on (and the plan moving with you) never changes the
 * shape of the street under you. Segments more than `rad` + 150 m away are left out.
 */
export function planStreets(roads: Array<CelRoadIn & { local: Pt[] }>, rad: number): StreetPlan {
  const raw: Seg[] = [];
  roads.forEach((r, road) => {
    if (!keepRoad(r)) return;
    const w = streetWidth(r.cls, r.oneway ?? 0, r.ramp ?? 0);
    const part = r.local;
    for (let i = 1; i < part.length; i++) {
      if (len(sub(part[i], part[i - 1])) < 0.05 || segDist([0, 0], part[i - 1], part[i]) > rad + 150) continue;
      raw.push({ a: part[i - 1], b: part[i], hw: w.road / 2, sw: w.sidewalk, cls: r.cls, road, two: Math.abs(r.oneway ?? 0) !== 1 });
    }
  });
  const segs = splitAtCrossings(raw);
  const grid = new Grid<Seg>(20);
  for (const s of segs) grid.add(s, Math.min(s.a[0], s.b[0]) - s.hw, Math.min(s.a[1], s.b[1]) - s.hw, Math.max(s.a[0], s.b[0]) + s.hw, Math.max(s.a[1], s.b[1]) + s.hw);

  const out: StreetPlan = { roads: [], markings: [], kerbs: [], kerbInk: [], lamps: [], lights: [], segs, paved: () => false };
  for (const s of segs) {
    const u = unit(sub(s.b, s.a)), nn = left(u);
    out.roads.push([add(s.a, nn, s.hw), add(s.a, nn, -s.hw), add(s.b, nn, -s.hw), add(s.b, nn, s.hw)]);
    out.roads.push(circle(s.b, s.hw, 16), circle(s.a, s.hw, 16));
  }

  // Rounded corners at each intersection, between each pair of neighbouring legs.
  const nodes = intersections(segs);
  const patches: Pt[][] = [];
  const arcs: Array<{ arc: Pt[]; centre: Pt }> = [];
  for (const n of nodes) {
    const legs = [...n.legs].sort((p, q) => Math.atan2(p.dir[1], p.dir[0]) - Math.atan2(q.dir[1], q.dir[0]));
    // Crossings with an avenue (a primary, secondary or tertiary street) are signalled: a traffic light
    // on every other corner, on the sidewalk behind the rounded kerb, facing the crossing. OSM's own
    // signal points are not in the basemap tiles, so this is the rule NYC mostly follows.
    const signalled = n.legs.some((l) => SIGNAL_CLASSES.has(l.cls));
    legs.forEach((l, i) => {
      const f = fillet(n.at, l, legs[(i + 1) % legs.length], 4);
      if (!f) return;
      patches.push(f.patch);
      arcs.push(f);
      out.roads.push(f.patch);
      if (signalled && i % 2 === 0) {
        const mid = f.arc[Math.floor(f.arc.length / 2)];
        const into = unit(sub(f.centre, mid));
        out.lights.push({ p: add(mid, into, 1.0), n: unit(sub(n.at, add(mid, into, 1.0))) });
      }
    });
  }
  const patchGrid = new Grid<Pt[]>(20);
  for (const poly of patches) {
    const xs = poly.map((q) => q[0]), ys = poly.map((q) => q[1]);
    patchGrid.add(poly, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
  }
  const inPatch = (p: Pt) => patchGrid.some(p[0], p[1], 0, (poly) => pointInRing(p, poly));
  const paved = (p: Pt, pad = 0) => grid.some(p[0], p[1], 1, (s) => segDist(p, s.a, s.b) < s.hw + pad) || inPatch(p);
  out.paved = paved;

  // Crosswalks: zebra bars along each leg, just outside the crossing road's kerb line.
  const crossAt: Array<{ c: Pt; r: number }> = [];
  for (const n of nodes) {
    for (const l of n.legs) {
      if (!CROSSWALK.has(l.cls) || l.hw < 3) continue;
      let clear = 0;
      for (const o of n.legs) {
        if (o === l) continue;
        const sin = Math.abs(l.dir[0] * o.dir[1] - l.dir[1] * o.dir[0]);
        if (sin < 0.3) continue; // the same street carrying on
        clear = Math.max(clear, o.hw / Math.max(sin, 0.5));
      }
      const d = clear + 4 + 1.6;
      if (d + 1.6 > l.room) continue;
      const c = add(n.at, l.dir, d), across = left(l.dir);
      crossAt.push({ c, r: Math.max(l.hw, 3) + 1 });
      for (let k = -l.hw + 0.5; k <= l.hw - 0.5; k += 1.2) {
        const m = add(c, across, k);
        const p0 = add(add(m, l.dir, -1.5), across, -0.3), p1 = add(add(m, l.dir, -1.5), across, 0.3);
        const p2 = add(add(m, l.dir, 1.5), across, 0.3), p3 = add(add(m, l.dir, 1.5), across, -0.3);
        out.markings.push({ pts: [p0, p1, p2, p3], yellow: false });
      }
    }
  }
  const nearCrossing = (p: Pt) => crossAt.some((x) => len(sub(p, x.c)) < x.r + 1.5);

  // Double yellow centre lines on two-way main streets, stopped short of crossings and other roads.
  for (const s of segs) {
    if (!s.two || !CENTRE_LINE.has(s.cls)) continue;
    const u = unit(sub(s.b, s.a)), nn = left(u), L = len(sub(s.b, s.a));
    for (let k = 0; k < L; k += 1) {
      const m0 = add(s.a, u, k), m1 = add(s.a, u, Math.min(L, k + 1));
      const mid = add(m0, u, 0.5);
      if (nearCrossing(mid) || grid.some(mid[0], mid[1], 1, (o) => o.road !== s.road && segDist(mid, o.a, o.b) < o.hw + 1)) continue;
      for (const off of [-0.18, 0.18]) {
        const q0 = add(m0, nn, off - 0.06), q1 = add(m0, nn, off + 0.06), q2 = add(m1, nn, off + 0.06), q3 = add(m1, nn, off - 0.06);
        out.markings.push({ pts: [q0, q1, q2, q3], yellow: true });
      }
    }
  }

  // Kerbs: every 0.5 m along each road edge and corner arc; a sample counts when the ground just
  // outside it is not road. Runs of counted samples become kerb stones with an ink line on top.
  // A straight edge becomes one stone per unbroken run; a curve one per sample step.
  const kerbRun = (pts: Pt[], outward: (i: number) => Pt, straight: boolean) => {
    let start: { p: Pt; n: Pt } | null = null, prev: Pt | null = null;
    const flush = () => {
      if (start && prev && prev !== start.p) {
        out.kerbs.push([start.p, prev, start.n]);
        out.kerbInk.push([start.p, prev]);
      }
    };
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], n = outward(i);
      const ok = !paved(add(p, n, 0.12));
      if (!ok) {
        flush();
        start = prev = null;
        continue;
      }
      if (!start) start = { p, n };
      else if (!straight) {
        out.kerbs.push([prev!, p, n]);
        out.kerbInk.push([prev!, p]);
        start = { p, n };
      }
      prev = p;
    }
    if (straight) flush();
  };
  for (const s of segs) {
    const u = unit(sub(s.b, s.a)), nn = left(u), L = len(sub(s.b, s.a));
    for (const side of [1, -1]) {
      const pts: Pt[] = [];
      for (let k = 0; k <= L; k += 0.5) pts.push(add(add(s.a, u, k), nn, side * s.hw));
      pts.push(add(s.b, nn, side * s.hw));
      kerbRun(pts, () => [nn[0] * side, nn[1] * side], true);
    }
    // Bends: the round joint's rim, where it is not covered by the road either side.
    const rim = circle(s.b, s.hw, 32);
    rim.push(rim[0]);
    kerbRun(rim, (i) => unit(sub(rim[i], s.b)), false);
  }
  // Corners: the kerb follows the arc, and the sidewalk lies toward the arc's centre.
  for (const { arc, centre } of arcs) kerbRun(arc, (i) => unit(sub(centre, arc[i])), false);

  // Street lights every 32 m along both sides of streets with a real sidewalk, facing the road.
  for (const s of segs) {
    if (s.sw < 2 || s.cls === "service") continue;
    const u = unit(sub(s.b, s.a)), nn = left(u), L = len(sub(s.b, s.a));
    for (const side of [1, -1]) {
      for (let k = 10; k < L - 6; k += 32) {
        const p = add(add(s.a, u, k), nn, side * (s.hw + 0.7));
        if (paved(p, 0.5) || nearCrossing(p)) continue;
        out.lamps.push({ p, n: [-nn[0] * side, -nn[1] * side] });
      }
    }
  }
  return out;
}

// ---- The whole plan: a base built once per visit, and the detail around the walker ----

/** Which of a footprint's edges are walls you can see, and which one faces the street. */
interface Edge {
  a: Pt; b: Pt; t: Pt; n: Pt; len: number;
  /** A neighbour at least as tall stands against this wall: nothing of it shows. */
  party: boolean;
  /** A lower neighbour (a podium, a shorter house) hides the wall up to this height. */
  below: number;
  cut: boolean; street: number;
}
interface Foot { b: CelBuildingIn; rings: Pt[][]; edges: Edge[]; centre: Pt; style: CelStyle; hash: number; area: number }

/** Everything that does not depend on where the walker stands, in metres around the pilot block. */
export interface CelBase {
  /** The anchor every coordinate is measured from. */
  at: CelAnchor;
  /** Street centrelines with half the roadway and the sidewalk width: where the walker may stand. */
  segs: Array<{ a: Pt; b: Pt; hw: number; sw: number }>;
  /** Parks, lawns and woods: an outline and its holes each, drawn over the sidewalk plate. */
  green: Array<{ kind: GreenKind; rings: Pt[][] }>;
  buildings: CelBuilding[];
  foot: Foot[];
  /** Ground, drawn in this order with no depth writes: the sidewalk plate, roads, then markings. */
  plate: Pt[];
  roads: Pt[][];
  markings: Array<{ pts: Pt[]; yellow: boolean; color?: number }>;
  /** On the sidewalk plate: the joints between its flags and the pits round street trees. */
  walkMarks: Array<{ pts: Pt[]; color: number }>;
  /** Corner street-name signs: the pole on the cartoon kerb, the two names and their streets' bearings. */
  corners: Array<{ p: Pt; a: string; b: string; ba: number; bb: number }>;
  /** Kerb stones: from the road edge outward, KERB_H tall. */
  kerbs: Array<[Pt, Pt, Pt]>;
  /** Lamps and trees. */
  pieces: Placement[];
  ink: Array<[P3, P3]>;
}
export interface CelDetail { pieces: Placement[]; signs: CelSign[]; ink: Array<[P3, P3]> }

/** The frame every plan is drawn in: metres east and north of the pilot block. */
export const celLocal = (lng: number, lat: number, at: CelAnchor = CEL_PILOT): Pt => toLocal(lng, lat, at);

/** A lawn at least this big, in square metres, is part of a park. */
const PARK_LAWN_M2 = 1200;

/** A NYC Parks property in metres round the anchor: an outline and its holes (scripts/build-city-parks.ts). */
interface CityParkLocal { kind: "park" | "playground"; rings: Pt[][] }

/**
 * What a park or playground holds (#341: the owner found Moore Homestead Playground an empty plate):
 * paths, a fence round the edge with gaps where paths go in, trees scattered over the lawn, benches,
 * play equipment, and lines on sports courts. Only parks and playgrounds the street surface reaches.
 * `cityParks` are NYC Parks' own outlines, for parks the basemap leaves out or shows only as a lawn and
 * courts; they place a fence, play equipment and trees but are not drawn as ground. Writes into `base`.
 * Pure apart from that.
 */
function planParks(base: CelBase, roads: Array<CelRoadIn & { local: Pt[] }>, benches: Pt[], footprints: Pt[][], cityParks: readonly CityParkLocal[] = []): void {
  const inside = (p: Pt, kinds: ReadonlySet<GreenKind>) => base.green.some((g) => kinds.has(g.kind) && pointInPolygon(p, g.rings));
  const PARKS: ReadonlySet<GreenKind> = new Set(["park", "playground"]);
  // Many parks come only as lawns (Maria Hernandez Park is seven grass shapes between its paths), so a
  // lawn of a park's size counts as park; a verge or a front lawn is far smaller.
  const parkLike = (g: CelBase["green"][number]) => PARKS.has(g.kind) || (g.kind === "grass" && Math.abs(ringArea(g.rings[0])) > PARK_LAWN_M2);
  const inPark = (p: Pt) => base.green.some((g) => parkLike(g) && pointInPolygon(p, g.rings));
  const inGreen = (p: Pt) => base.green.some((g) => pointInPolygon(p, g.rings));
  const COURTS: ReadonlySet<GreenKind> = new Set(["playground", "pitch"]);
  const near = (p: Pt) => len(p) < CEL_ZONE_M + 40;
  // Paths through parks: footways whose middle lies in a park, as 2 m paved strips.
  const paths: Array<[Pt, Pt]> = [];
  for (const r of roads) {
    if (r.cls !== "path" || r.brunnel === "tunnel") continue;
    for (let i = 1; i < r.local.length; i++) {
      const a = r.local[i - 1], b = r.local[i];
      const mid = add(a, sub(b, a), 0.5);
      const u = unit(sub(b, a)), nn = left(u);
      // In a park, or between two of its lawns (lawns are often mapped up to the path's edge).
      if (!near(mid) || !(inPark(mid) || (inPark(add(mid, nn, 3)) && inPark(add(mid, nn, -3))))) continue;
      paths.push([a, b]);
      base.markings.push({ pts: [add(a, nn, 1), add(a, nn, -1), add(b, nn, -1), add(b, nn, 1)], yellow: false, color: CEL.walk });
      base.markings.push({ pts: circle(b, 1, 10), yellow: false, color: CEL.walk });
    }
  }
  const onPath = (p: Pt, pad: number) => paths.some(([a, b]) => segDist(p, a, b) < pad);
  for (const g of base.green) {
    const outer = g.rings[0];
    if (!outer.some(near)) continue;
    const ccw = ringArea(outer) > 0;
    // A fence round parks and playgrounds, two metres a piece, open where a path goes in. Only on the
    // park's outer edge: not between two of its lawns, or between a lawn and a court.
    if (parkLike(g)) {
      for (let i = 0; i < outer.length; i++) {
        const a = outer[i], b = outer[(i + 1) % outer.length];
        const L = len(sub(b, a));
        if (L < 2) continue;
        const t = unit(sub(b, a));
        const n: Pt = ccw ? [t[1], -t[0]] : [-t[1], t[0]];
        for (let k = 0; k + 2 <= L; k += 2) {
          const c = add(a, t, k + 1);
          if (!near(c) || onPath(c, 2.5) || inGreen(add(c, n, 1.5))) continue;
          base.pieces.push({ piece: "fence", p: [...c, KERB_H], t: [-n[1], n[0]], n, s: [1, 1, 1] });
        }
      }
    }
    // Trees over the lawn of a park: a jittered 12 m grid, clear of paths, play areas, courts and buildings.
    if ((g.kind === "park" && Math.abs(ringArea(outer)) > 400) || (g.kind === "grass" && parkLike(g))) {
      const xs = outer.map((p) => p[0]), ys = outer.map((p) => p[1]);
      for (let x = Math.ceil(Math.min(...xs) / 12) * 12; x < Math.max(...xs); x += 12) {
        for (let y = Math.ceil(Math.min(...ys) / 12) * 12; y < Math.max(...ys); y += 12) {
          const h = hashRing([[x, y]]);
          const p: Pt = [x + ((h % 100) / 100 - 0.5) * 6, y + (((h >> 8) % 100) / 100 - 0.5) * 6];
          if (!near(p) || !pointInPolygon(p, g.rings) || onPath(p, 3) || inside(p, COURTS)) continue;
          if (outer.some((q, i) => segDist(p, q, outer[(i + 1) % outer.length]) < 3)) continue;
          if (footprints.some((f) => pointInRing(p, f))) continue;
          const k = 0.85 + ((h >> 16) % 50) / 100;
          base.pieces.push({ piece: "tree", p: [...p, KERB_H], t: [1, 0], n: [0, -1], s: [k, k, k] });
        }
      }
    }
    // Play equipment in a playground: a climbing frame in the middle, a slide and swings either side.
    if (g.kind === "playground") {
      const c = outer.reduce((s, p) => add(s, p, 1 / outer.length), [0, 0] as Pt);
      let long: Pt = [1, 0], best = 0;
      outer.forEach((p, i) => {
        const d = sub(outer[(i + 1) % outer.length], p);
        if (len(d) > best) {
          best = len(d);
          long = unit(d);
        }
      });
      const nrm: Pt = [long[1], -long[0]];
      for (const [piece, off] of [["climber", 0], ["slide", 6], ["swing", -6]] as Array<[Piece, number]>) {
        const p = add(c, long, off);
        if (pointInPolygon(p, g.rings) && near(p)) base.pieces.push({ piece, p: [...p, KERB_H], t: long, n: nrm, s: [1, 1, 1] });
      }
    }
    // Lines on a sports court: its outline drawn 0.8 m in from the edge.
    if (g.kind === "pitch") {
      for (let i = 0; i < outer.length; i++) {
        const a = outer[i], b = outer[(i + 1) % outer.length];
        if (len(sub(b, a)) < 2) continue;
        const t = unit(sub(b, a));
        const inward: Pt = ccw ? [-t[1], t[0]] : [t[1], -t[0]];
        const a1 = add(a, inward, 0.8), b1 = add(b, inward, 0.8);
        base.markings.push({ pts: [add(a1, inward, -0.06), add(b1, inward, -0.06), add(b1, inward, 0.06), add(a1, inward, 0.06)], yellow: false, color: CEL.stripe });
      }
    }
  }
  // NYC Parks properties.
  const placedOf = (piece: Piece) => base.pieces.filter((p) => p.piece === piece).map((p): Pt => [p.p[0], p.p[1]]);
  const fences = placedOf("fence"), trees = placedOf("tree");
  const play = [...placedOf("climber"), ...placedOf("slide"), ...placedOf("swing")];
  const within = (list: readonly Pt[], p: Pt, r: number) => list.some((q) => len(sub(p, q)) < r);
  const inFootprint = (p: Pt) => footprints.some((f) => pointInRing(p, f));
  for (const cp of cityParks) {
    const outer = cp.rings[0];
    if (!outer.some(near)) continue;
    const ccw = ringArea(outer) > 0;
    const edgeDist = (p: Pt) => Math.min(...cp.rings.flatMap((r) => r.map((q, i) => segDist(p, q, r[(i + 1) % r.length]))));
    // A fence round the property, open at paths, and not along a building's wall or where one is already.
    for (let i = 0; i < outer.length; i++) {
      const a = outer[i], b = outer[(i + 1) % outer.length];
      const L = len(sub(b, a));
      if (L < 2) continue;
      const t = unit(sub(b, a));
      const n: Pt = ccw ? [t[1], -t[0]] : [-t[1], t[0]];
      for (let k = 0; k + 2 <= L; k += 2) {
        const c = add(a, t, k + 1);
        if (!near(c) || onPath(c, 2.5) || within(fences, c, 1.2) || inFootprint(add(c, n, 1.5)) || inFootprint(add(c, n, -1.5))) continue;
        fences.push(c);
        base.pieces.push({ piece: "fence", p: [...c, KERB_H], t: [-n[1], n[0]], n, s: [1, 1, 1] });
      }
    }
    // Play equipment on the playground's paving: clear of courts, lawns, paths and buildings, 3 m in from
    // its edge, as near its middle as that allows. Not where the basemap's playground already has some.
    if (cp.kind === "playground") {
      const c0 = outer.reduce((sum, p) => add(sum, p, 1 / outer.length), [0, 0] as Pt);
      if (within(play, c0, 40)) continue;
      const open = (p: Pt) => near(p) && pointInPolygon(p, cp.rings) && !base.green.some((g) => pointInPolygon(p, g.rings)) && !onPath(p, 2) && !inFootprint(p) && edgeDist(p) >= 3;
      const xs = outer.map((p) => p[0]), ys = outer.map((p) => p[1]);
      const spots: Pt[] = [];
      for (let x = Math.min(...xs); x <= Math.max(...xs); x += 3) for (let y = Math.min(...ys); y <= Math.max(...ys); y += 3) if (open([x, y])) spots.push([x, y]);
      spots.sort((u, v) => len(sub(u, c0)) - len(sub(v, c0)));
      const at = spots[0];
      if (at) {
        let long: Pt = [1, 0], best = 0;
        outer.forEach((p, i) => {
          const d = sub(outer[(i + 1) % outer.length], p);
          if (len(d) > best) {
            best = len(d);
            long = unit(d);
          }
        });
        const nrm: Pt = [long[1], -long[0]];
        for (const [piece, off] of [["climber", 0], ["slide", 6], ["swing", -6]] as Array<[Piece, number]>) {
          const p = add(at, long, off);
          if (!open(p)) continue;
          play.push(p);
          base.pieces.push({ piece, p: [...p, KERB_H], t: long, n: nrm, s: [1, 1, 1] });
        }
      }
    }
    // Trees in a park: the same jittered 12 m grid as the lawns, not within 6 m of a tree already there.
    if (cp.kind === "park" && Math.abs(ringArea(outer)) > 400) {
      const xs = outer.map((p) => p[0]), ys = outer.map((p) => p[1]);
      for (let x = Math.ceil(Math.min(...xs) / 12) * 12; x < Math.max(...xs); x += 12) {
        for (let y = Math.ceil(Math.min(...ys) / 12) * 12; y < Math.max(...ys); y += 12) {
          const h = hashRing([[x, y]]);
          const p: Pt = [x + ((h % 100) / 100 - 0.5) * 6, y + (((h >> 8) % 100) / 100 - 0.5) * 6];
          if (!near(p) || !pointInPolygon(p, cp.rings) || onPath(p, 3) || inside(p, COURTS) || inFootprint(p) || edgeDist(p) < 3 || within(trees, p, 6)) continue;
          trees.push(p);
          const k = 0.85 + ((h >> 16) % 50) / 100;
          base.pieces.push({ piece: "tree", p: [...p, KERB_H], t: [1, 0], n: [0, -1], s: [k, k, k] });
        }
      }
    }
  }
  // Benches: the city's own (parallel to the nearest road or park path, facing toward it),
  // and one every 25 m beside park paths.
  // The city's data draws a bench as more than one shape: one bench per 2.5 m.
  const kept: Pt[] = [];
  const checkSeg = (p: Pt, a: Pt, b: Pt, best: { d: number; q: Pt; t: Pt } | null) => {
    const hit = closestOnSeg(p, a, b);
    return hit && (!best || hit.d < best.d) ? hit : best;
  };
  for (const p of benches) {
    if (!near(p) || kept.some((q) => len(sub(p, q)) < 2.5)) continue;
    kept.push(p);
    let best: { d: number; q: Pt; t: Pt } | null = null;
    for (const [a, b] of paths) best = checkSeg(p, a, b, best);
    for (const r of roads) {
      for (let i = 1; i < r.local.length; i++) best = checkSeg(p, r.local[i - 1], r.local[i], best);
    }
    let n: Pt = [0, 1];
    if (best) {
      n = [best.t[1], -best.t[0]];
      const toSeg = sub(best.q, p);
      // Bench backrest sits at -n (z = -0.2 in cel-kit), so +n faces the walkway/road.
      if (n[0] * toSeg[0] + n[1] * toSeg[1] < 0) n = [-n[0], -n[1]];
    }
    base.pieces.push({ piece: "bench", p: [...p, KERB_H], t: [-n[1], n[0]], n, s: [1, 1, 1] });
  }
  for (const [a, b] of paths) {
    const L = len(sub(b, a));
    const t = unit(sub(b, a)), n: Pt = [t[1], -t[0]];
    for (let k = 12; k < L - 4; k += 25) {
      const p = add(add(a, t, k), n, -1.8);
      if (near(p)) base.pieces.push({ piece: "bench", p: [...p, KERB_H], t: [-n[1], n[0]], n, s: [1, 1, 1] });
    }
  }
}

/**
 * Two walls in one plane, facing the same way, flicker against each other (#341: the tower at West 44th
 * Street, parts whose footprints only touch along a line). Where that happens the taller wall stays and
 * the other keeps only the heights the taller one leaves open. Rewrites `walls` in place. Pure apart
 * from that.
 */
function shadowWalls(buildings: CelBuilding[]): void {
  type W = { bi: number; a: Pt; c: Pt; from: number; top: number };
  const all: W[] = [];
  buildings.forEach((b, bi) => {
    for (const [a, c, from, top] of b.walls) all.push({ bi, a, c, from, top: top ?? b.h });
  });
  const grid = new Grid<number>(30);
  all.forEach((w, k) => grid.add(k, Math.min(w.a[0], w.c[0]), Math.min(w.a[1], w.c[1]), Math.max(w.a[0], w.c[0]), Math.max(w.a[1], w.c[1])));
  const wins = (o: W, w: W) => o.top > w.top || (o.top === w.top && o.bi < w.bi);
  const out = new Map<number, W[]>();
  all.forEach((w0) => {
    let pieces: W[] = [w0];
    const mx = (w0.a[0] + w0.c[0]) / 2, my = (w0.a[1] + w0.c[1]) / 2;
    const half = Math.hypot(w0.c[0] - w0.a[0], w0.c[1] - w0.a[1]) / 2;
    grid.some(mx, my, half + 1, (k) => {
      const o = all[k];
      if (o.bi === w0.bi || !wins(o, w0)) return false;
      const next: W[] = [];
      for (const w of pieces) {
        const d = sub(w.c, w.a), L = len(d);
        if (L < 0.05) continue;
        const u = unit(d);
        const od = sub(o.c, o.a), M = len(od);
        const same = M > 0.05 && (od[0] * u[0] + od[1] * u[1]) / M > 0.999;
        const off = Math.abs((o.a[0] - w.a[0]) * -u[1] + (o.a[1] - w.a[1]) * u[0]);
        const s0 = Math.max(0, Math.min((o.a[0] - w.a[0]) * u[0] + (o.a[1] - w.a[1]) * u[1], (o.c[0] - w.a[0]) * u[0] + (o.c[1] - w.a[1]) * u[1]));
        const s1 = Math.min(L, Math.max((o.a[0] - w.a[0]) * u[0] + (o.a[1] - w.a[1]) * u[1], (o.c[0] - w.a[0]) * u[0] + (o.c[1] - w.a[1]) * u[1]));
        const up0 = Math.max(w.from, o.from), up1 = Math.min(w.top, o.top);
        if (!same || off > 0.05 || s1 - s0 < 0.05 || up1 - up0 < 0.05) {
          next.push(w);
          continue;
        }
        const at = (t: number): Pt => add(w.a, u, t);
        if (s0 > 0.05) next.push({ ...w, c: at(s0) });
        if (L - s1 > 0.05) next.push({ ...w, a: at(s1) });
        // The shared stretch keeps what lies below and above the other wall.
        if (o.from - w.from > 0.05) next.push({ ...w, a: at(s0), c: at(s1), top: Math.min(w.top, o.from) });
        if (w.top - o.top > 0.05) next.push({ ...w, a: at(s0), c: at(s1), from: Math.max(w.from, o.top) });
      }
      pieces = next;
      return false;
    });
    const list = out.get(w0.bi);
    if (list) list.push(...pieces);
    else out.set(w0.bi, [...pieces]);
  });
  buildings.forEach((b, bi) => {
    b.walls = (out.get(bi) ?? []).map((w) => (w.top < b.h - 0.01 ? [w.a, w.c, w.from, w.top] : [w.a, w.c, w.from]));
  });
}

/** Inside an outline and outside all its holes. Pure. */
function pointInPolygon(p: Pt, rings: readonly Pt[][]): boolean {
  if (!pointInRing(p, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) if (pointInRing(p, rings[i])) return false;
  return true;
}

/**
 * Where two footprints overlap in plan and in height, one wins and the other is cut back to the rest
 * with a polygon difference: the taller wins, else the one listed first. Footprints stacked one above
 * the other (a tower part on its base) do not overlap in height and are left alone. Outlines come back
 * counter-clockwise and holes clockwise; slivers under 2 m² go. Pure.
 */
export function resolveOverlaps<T extends { b: CelBuildingIn; ring: Pt[] }>(cands: readonly T[]): Array<T & { rings: Pt[][]; box: [number, number, number, number] }> {
  const boxOf = (r: readonly Pt[]): [number, number, number, number] => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of r) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    return [x0, y0, x1, y1];
  };
  const boxes = cands.map((c) => boxOf(c.ring));
  const grid = new Grid<number>(25);
  boxes.forEach((bx, i) => grid.add(i, ...bx));
  const wins = (i: number, j: number) => cands[i].b.h > cands[j].b.h || (cands[i].b.h === cands[j].b.h && i < j);
  const apart = (i: number, j: number) => {
    const a = cands[i].b, b = cands[j].b;
    return (a.base ?? 0) >= b.h - 0.5 || (b.base ?? 0) >= a.h - 0.5;
  };
  // Any corner inside the other, even by a few centimetres: slivers along a shared wall overlap too.
  const intrudes = (a: readonly Pt[], b: readonly Pt[]) => a.some((p) => pointInRing(p, b));
  const out: Array<T & { rings: Pt[][]; box: [number, number, number, number] }> = [];
  cands.forEach((c, j) => {
    const [x0, y0, x1, y1] = boxes[j];
    const winners: Pt[][] = [];
    const seen = new Set<number>();
    grid.some((x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) / 2, (i) => {
      if (i === j || seen.has(i)) return false;
      seen.add(i);
      const bi = boxes[i];
      if (bi[0] >= x1 || bi[2] <= x0 || bi[1] >= y1 || bi[3] <= y0) return false;
      if (!wins(i, j) || apart(i, j)) return false;
      if (intrudes(cands[i].ring, c.ring) || intrudes(c.ring, cands[i].ring)) winners.push(cands[i].ring);
      return false;
    });
    if (!winners.length) {
      out.push({ ...c, rings: [c.ring], box: boxes[j] });
      return;
    }
    const close = (r: readonly Pt[]): Array<[number, number]> => [...r.map((p) => [p[0], p[1]] as [number, number]), [r[0][0], r[0][1]]];
    let rest: Array<Array<Array<[number, number]>>> = [];
    try {
      rest = polygonClipping.difference([close(c.ring)], ...winners.map((w) => [close(w)]));
    } catch {
      rest = [[close(c.ring)]];
    }
    for (const poly of rest) {
      const rings = poly.map((r) => r.slice(0, -1).map(([x, y]) => [x, y] as Pt)).filter((r) => r.length >= 3);
      if (!rings.length) continue;
      // Outline counter-clockwise, holes clockwise, whatever order the library hands back.
      const fixed = rings.map((r, k) => ((ringArea(r) > 0) === (k === 0) ? r : [...r].reverse()));
      if (Math.abs(ringArea(fixed[0])) < 2) continue;
      out.push({ ...c, ring: fixed[0], rings: fixed, box: boxOf(fixed[0]) });
    }
  });
  return out;
}

export function planBase(
  input: { buildings: CelBuildingIn[]; roads: CelRoadIn[]; trees: CelTreeIn[]; green?: Array<{ kind: GreenKind; rings: Pt[][] }>; benches?: Pt[]; parks?: Array<{ kind: "park" | "playground"; rings: Pt[][] }>; names?: Array<{ name: string; coords: Pt[] }>; hydrants?: Pt[] },
  at: CelAnchor = CEL_PILOT,
  opts?: { zoneM?: number; planReachM?: number },
): CelBase {
  const zoneM = opts?.zoneM ?? CEL_ZONE_M;
  const reach = opts?.planReachM ?? CEL_PLAN_REACH_M;
  const kx = kxAt(at.lat);
  const loc = (p: Pt): Pt => [(p[0] - at.lng) * kx, (p[1] - at.lat) * M_PER_DEG_LAT];

  // Streets first: building fronts are the walls that face them.
  const st = planStreets(input.roads.map((r) => ({ ...r, local: r.line.map(loc) })), zoneM);
  const segGrid = new Grid<Seg>(25);
  for (const s of st.segs) segGrid.add(s, Math.min(s.a[0], s.b[0]), Math.min(s.a[1], s.b[1]), Math.max(s.a[0], s.b[0]), Math.max(s.a[1], s.b[1]));
  const streetness = (p: Pt) => {
    let best = Infinity;
    segGrid.some(p[0], p[1], 30, (s) => {
      best = Math.min(best, segDist(p, s.a, s.b) - s.hw - s.sw);
      return false;
    });
    return best;
  };
  // Parks, lawns and woods inside the street surface's circle, so the plate never paves over a park.
  const green = (input.green ?? [])
    .map((g) => ({ kind: g.kind, rings: g.rings.map((r) => r.map(loc)) }))
    .filter((g) => g.rings[0].some((p) => len(p) < zoneM + 50));
  const base: CelBase = {
    at, green, buildings: [], foot: [], pieces: [],
    segs: st.segs.map((x) => ({ a: x.a, b: x.b, hw: x.hw, sw: x.sw })),
    plate: circle([0, 0], zoneM, 96),
    roads: st.roads,
    markings: st.markings,
    walkMarks: [],
    corners: [],
    kerbs: st.kerbs,
    ink: st.kerbInk.map(([a, b]) => [[...a, KERB_H + 0.01], [...b, KERB_H + 0.01]]),
  };
  for (const l of st.lamps) base.pieces.push({ piece: "lamp", p: [...l.p, KERB_H], t: left(l.n), n: l.n, s: [1, 1, 1] });
  for (const l of st.lights) base.pieces.push({ piece: "traffic_light", p: [...l.p, KERB_H], t: left(l.n), n: l.n, s: [1, 1, 1] });

  // Footprints: deduplicated (tiles repeat them), counter-clockwise, in local metres.
  const seen = new Set<string>();
  const cands: Array<{ b: CelBuildingIn; ring: Pt[]; hash: number }> = [];
  for (const b of input.buildings) {
    let raw = b.ring;
    if (raw.length > 1 && raw[0][0] === raw[raw.length - 1][0] && raw[0][1] === raw[raw.length - 1][1]) raw = raw.slice(0, -1);
    if (raw.length < 3 || !(b.h > 2)) continue;
    // Most of the loaded tiles lie far down the view: drop those before any real work.
    const p0 = loc(raw[0]);
    if (Math.abs(p0[0]) > reach + 50 || Math.abs(p0[1]) > reach + 50) continue;
    const key = `${raw.length}|${raw.slice(0, 3).map(([x, y]) => `${x.toFixed(7)},${y.toFixed(7)}`).join(";")}|${b.h}|${b.base ?? 0}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let ring = raw.map(loc);
    if (ringArea(ring) < 0) {
      ring = ring.reverse();
      raw = [...raw].reverse();
    }
    // Tiles break a straight front into short pieces (Joju's 4.2 m front came as two 2.1 m walls, too
    // short for a window each): merge pieces that run on in the same direction, and drop slivers.
    [ring, raw] = straighten(ring, raw);
    if (ring.length < 3) continue;
    if (len(ring[0]) > reach || ringArea(ring) < 4) continue;
    cands.push({ b, ring, hash: hashRing(raw) });
  }

  // Overlapping footprints are cut in plan before anything is put up: two walls in one place flicker.
  const raws = resolveOverlaps(cands);
  const inv = (p: Pt): Pt => [at.lng + p[0] / kx, at.lat + p[1] / M_PER_DEG_LAT];
  const fgrid = new Grid<number>(25);
  raws.forEach((f, i) => fgrid.add(i, ...f.box));
  /** The tallest other footprint containing p, or -1. */
  // How high a neighbour stands against a wall, counting only neighbours that reach down to the wall's
  // foot. A part that starts higher up (a tower's upper floors over a setback, on West 44th Street) leaves
  // the wall below it open, so it must not hide the wall (#341: walls missing from the ground to 45 m).
  const neighbourAt = (p: Pt, self: number, bottom: number) => {
    let h = -1;
    fgrid.some(p[0], p[1], 0, (j) => {
      const o = raws[j];
      if (j !== self && o.rings.length && (o.b.base ?? 0) <= bottom + 0.5 && pointInPolygon(p, o.rings)) h = Math.max(h, o.b.h);
      return false;
    });
    return h;
  };

  raws.forEach((f, i) => {
    const b = f.b;
    const bottom = b.base ?? 0;
    const style = celStyle(b.facade, b.h);
    const pal = WALLS[style];
    const wall = pal[f.hash % pal.length];
    const edges: Edge[] = [];
    const rings = f.rings;
    for (const ring of rings) {
      ring.forEach((a, k) => {
        const bb = ring[(k + 1) % ring.length];
        const d = sub(bb, a), L = len(d);
        if (L < 0.05) return;
        const t = unit(d), n: Pt = [t[1], -t[0]];
        const mid = add(a, d, 0.5);
        const cut = onTileBorder(inv(a), inv(bb));
        // A tower's wall right above its own podium is not a shared wall: only a neighbour as tall hides it.
        const nh = cut ? -1 : neighbourAt(add(mid, n, 0.7), i, bottom);
        const party = nh >= b.h - 0.1; // only a neighbour as tall: a lower one leaves the strip above it open
        const below = !party && nh > bottom ? nh : 0;
        edges.push({ a, b: bb, t, n, len: L, party, below, cut, street: party || cut || below ? Infinity : streetness(add(mid, n, 4)) });
      });
    }
    // Walls nobody can see are not put up at all: tile cuts, and walls a neighbour as tall stands against.
    const walls: CelWall[] = edges.filter((e) => !e.cut && !e.party).map((e) => [e.a, e.b, Math.max(bottom, e.below)]);
    base.buildings.push({ rings, walls, h: b.h, base: bottom, wall, roof: roofOf(wall), style });
    // Ink: the roof line, the corners that turn, and the foot of each outside wall; never along a tile cut.
    // Past the block only the roof line, or the far streets turn into a tangle of lines.
    const inside = len(rings[0][0]) < zoneM;
    edges.forEach((e, k) => {
      if (e.cut) return;
      base.ink.push([[...e.a, b.h], [...e.b, b.h]]);
      if (!inside) return;
      const prev = edges[(k + edges.length - 1) % edges.length];
      const joined = prev.b[0] === e.a[0] && prev.b[1] === e.a[1];
      const turn = Math.abs(prev.t[0] * e.t[1] - prev.t[1] * e.t[0]);
      if (joined && turn > 0.35 && !(prev.party && e.party) && !prev.cut) {
        // Not where the corner is tucked against a neighbour: lifted toward the eye, that line shows through
        // the neighbour's wall from far off (#341: a line from top to bottom of the view at Times Square).
        const bis = unit(add(e.n, prev.n));
        const tucked = len(bis) > 0.5 ? neighbourAt(add(e.a, bis, 0.7), i, bottom) : -1;
        const from = Math.max(bottom || KERB_H, e.below, prev.below, tucked);
        if (from < b.h - 0.5) base.ink.push([[...e.a, from], [...e.a, b.h]]);
      }
      if (!e.party && !e.below && !bottom) base.ink.push([[...e.a, KERB_H + 0.01], [...e.b, KERB_H + 0.01]]);
    });
    const outer = rings[0];
    const centre = outer.reduce((s, p) => add(s, p, 1 / outer.length), [0, 0] as Pt);
    base.foot.push({ b, rings, edges, centre, style, hash: f.hash, area: rings.reduce((a, r) => a + ringArea(r), 0) });
  });

  shadowWalls(base.buildings);
  planParks(base, input.roads.map((r) => ({ ...r, local: r.line.map(loc) })), (input.benches ?? []).map(loc), raws.map((r) => r.rings[0]), (input.parks ?? []).map((p) => ({ kind: p.kind, rings: p.rings.map((r) => r.map(loc)) })));

  // Street trees from the tree census, standing on the sidewalk.
  const treeSeen: Pt[] = [];
  for (const tr of input.trees) {
    const p = loc([tr.lng, tr.lat]);
    if (len(p) > zoneM - 2) continue;
    if (treeSeen.some((q) => len(sub(p, q)) < 1.5)) continue;
    treeSeen.push(p);
    const k = Math.max(0.7, Math.min(1.7, (tr.top ?? 7) / 6.5));
    base.pieces.push({ piece: "tree", p: [...p, KERB_H], t: [1, 0], n: [0, -1], s: [k, k, k] });
  }

  // The sidewalk's paving: a joint across it every 1.5 m from the kerb to its back, and a soil pit round
  // each street tree, square to the street. Not on the road, in a building or on a lawn.
  const inBuilding = (p: Pt) => {
    let hit = false;
    fgrid.some(p[0], p[1], 0, (j) => (hit = raws[j].rings.length > 0 && pointInPolygon(p, raws[j].rings)));
    return hit;
  };
  const onLawn = (p: Pt) => base.green.some((g) => pointInPolygon(p, g.rings));
  for (const sg of st.segs) {
    if (sg.sw < 1.2) continue;
    const d = sub(sg.b, sg.a), L = len(d);
    if (L < 2) continue;
    const u = unit(d), nrm: Pt = [-u[1], u[0]];
    for (const side of [1, -1]) {
      for (let t = 0.75; t < L; t += 1.5) {
        const c = add(sg.a, u, t);
        if (len(c) > zoneM - 5) continue;
        const inner = add(c, nrm, side * (sg.hw + 0.35)), outer = add(c, nrm, side * (sg.hw + sg.sw - 0.05));
        const mid = add(inner, sub(outer, inner), 0.5);
        if (st.paved(mid) || inBuilding(mid) || onLawn(mid)) continue;
        base.walkMarks.push({ pts: [add(inner, u, -0.025), add(inner, u, 0.025), add(outer, u, 0.025), add(outer, u, -0.025)], color: CEL.joint });
      }
    }
  }
  for (const p of treeSeen) {
    let best: Seg | null = null, bd = Infinity;
    segGrid.some(p[0], p[1], 20, (sg) => {
      const dd = segDist(p, sg.a, sg.b);
      if (dd < bd) {
        bd = dd;
        best = sg;
      }
      return false;
    });
    if (!best || st.paved(p) || onLawn(p)) continue;
    const u = unit(sub((best as Seg).b, (best as Seg).a)), nrm: Pt = [-u[1], u[0]];
    base.walkMarks.push({ pts: [add(add(p, u, -0.65), nrm, -0.65), add(add(p, u, 0.65), nrm, -0.65), add(add(p, u, 0.65), nrm, 0.65), add(add(p, u, -0.65), nrm, 0.65)], color: CEL.pit });
  }

  /**
   * A point moved onto the cartoon sidewalk: off any street, `setback` metres behind its kerb, and walked
   * on out along `out` (away from a corner) while the rounded kerb still reaches it. Null if it ends on
   * the road or in a building.
   */
  const ontoSidewalk = (p0: Pt, setback: number, out?: Pt): Pt | null => {
    let p = p0;
    for (let pass = 0; pass < 2; pass++) {
      let hit: { q: Pt; d: number; sg: Seg } | null = null;
      segGrid.some(p[0], p[1], 20, (sg) => {
        const d = sub(sg.b, sg.a), l2 = d[0] * d[0] + d[1] * d[1];
        const t = l2 ? Math.max(0, Math.min(1, ((p[0] - sg.a[0]) * d[0] + (p[1] - sg.a[1]) * d[1]) / l2)) : 0;
        const q = add(sg.a, d, t), dd = len(sub(p, q));
        if (dd < sg.hw + setback - 0.05 && (!hit || dd < hit.d)) hit = { q, d: dd, sg };
        return false;
      });
      if (!hit) break;
      const h = hit as { q: Pt; d: number; sg: Seg };
      const away = h.d > 0.05 ? unit(sub(p, h.q)) : ([-unit(sub(h.sg.b, h.sg.a))[1], unit(sub(h.sg.b, h.sg.a))[0]] as Pt);
      p = add(h.q, away, h.sg.hw + setback);
    }
    if (out) for (let k = 0; k < 20 && st.paved(p, setback); k++) p = add(p, out, 0.5);
    return st.paved(p, setback - 0.05) || inBuilding(p) ? null : p;
  };

  // Hydrants from the city's points, on the sidewalk 0.6 m behind the kerb, facing the street.
  for (const h of input.hydrants ?? []) {
    const p = ontoSidewalk(loc(h), 0.6);
    if (!p || len(p) > zoneM - 2) continue;
    let face: Pt = [0, 1], bd = Infinity;
    segGrid.some(p[0], p[1], 20, (sg) => {
      const dd = segDist(p, sg.a, sg.b);
      if (dd < bd) {
        bd = dd;
        const u = unit(sub(sg.b, sg.a)), n: Pt = [-u[1], u[0]];
        face = (n[0] * (sg.a[0] - p[0]) + n[1] * (sg.a[1] - p[1])) > 0 ? n : [-n[0], -n[1]];
      }
      return false;
    });
    base.pieces.push({ piece: "hydrant", p: [...p, KERB_H], t: [-face[1], face[0]], n: face, s: [1, 1, 1] });
  }

  // Corner street-name signs, at the crossings of the basemap's named streets (the same crossings
  // today's sign layer used), each pole behind the cartoon kerb and never in a building (#341).
  const crossings = crossingsNear((input.names ?? []).map((n) => ({ name: n.name, coords: n.coords as Array<[number, number]> })), at, zoneM - 20, 160);
  for (const c of crossings) {
    const cross = loc([c.lng, c.lat]);
    const p0 = add(cross, cornerOffset(c.ba, c.bb) as Pt);
    // At a corner the rounded kerb reaches past each street's edge: walk on out along its diagonal.
    const p = ontoSidewalk(p0, 0.6, unit(sub(p0, cross)));
    if (!p) continue;
    base.corners.push({ p, a: c.a, b: c.b, ba: c.ba, bb: c.bb });
    base.pieces.push({ piece: "sign_pole", p: [...p, KERB_H], t: [1, 0], n: [0, -1], s: [1, 1, 1] });
  }
  return base;
}

/**
 * Puts each shop on the outside wall of the building it belongs to: the nearest wall within 4 m that
 * faces roughly the way the tiles say the shop faces. The shop takes that wall's facing and length.
 * Shops with no such wall keep their own point. Pure.
 */
export function snapShops(base: CelBase, shops: readonly CelShopIn[]): CelShopIn[] {
  const kx = kxAt(base.at.lat);
  return shops.map((s) => {
    if (s.main || s.fl) return s;
    const p = celLocal(s.lng, s.lat, base.at);
    const b = (s.brg * Math.PI) / 180;
    const want: Pt = [Math.sin(b), Math.cos(b)];
    let best: { d: number; e: Edge } | null = null;
    for (const f of base.foot) {
      if (Math.abs(f.centre[0] - p[0]) > 80 || Math.abs(f.centre[1] - p[1]) > 80) continue;
      for (const e of f.edges) {
        if (e.party || e.cut || e.len < 1.5 || e.n[0] * want[0] + e.n[1] * want[1] < 0.5) continue;
        const d = segDist(p, e.a, e.b);
        if (d < 4 && (!best || d < best.d)) best = { d, e };
      }
    }
    if (!best) return s;
    const { e } = best;
    const t = Math.max(0, Math.min(e.len, (p[0] - e.a[0]) * e.t[0] + (p[1] - e.a[1]) * e.t[1]));
    const q = add(e.a, e.t, t);
    return { ...s, lng: base.at.lng + q[0] / kx, lat: base.at.lat + q[1] / M_PER_DEG_LAT, brg: (Math.atan2(e.n[0], e.n[1]) * 180) / Math.PI, w: e.len };
  });
}

/** Windows, doors, stoops, fire escapes, tanks, cornices, shop fronts and signs for the buildings near `eye`. */
export function planDetail(base: CelBase, shops: CelShopIn[], eye: Pt, near = CEL_NEAR_M, zoneM = CEL_ZONE_M): CelDetail {
  const plan: CelDetail = { pieces: [], signs: [], ink: [] };
  // Corner name blades near the walker, nearest first: street A below, street B above, crossed, each
  // readable from both sides (#341; the blades of today's sign layer, on the cartoon pole).
  for (const c of [...base.corners].filter((c) => len(sub(c.p, eye)) < near).sort((x, y) => len(sub(x.p, eye)) - len(sub(y.p, eye)))) {
    [[c.a, c.ba], [c.b, c.bb]].forEach(([name, brg], k) => {
      const u = dirOf(brg as number);
      const z = KERB_H + (k ? 3.58 : 3.28);
      for (const side of [1, -1]) {
        const n: Pt = [u[1] * side, -u[0] * side];
        plan.signs.push({ name: name as string, cat: "street", p: [...add(c.p, n, 0.02), z], t: [-n[1], n[0]], n, w: 1.25, h: 0.26 });
      }
    });
  }
  // Shops on walls: their fronts, awnings and signs. Generic fronts fill the rest of a shop building's front.
  const shopSpans: Array<{ c: Pt; half: number }> = [];
  const ground: Array<{ s: CelShopIn; c: Pt; t: Pt; n: Pt; fw: number }> = [];
  for (const s of shops) {
    if (s.main) continue;
    const [x, y] = celLocal(s.lng, s.lat, base.at);
    if (len(sub([x, y], eye)) > near || len([x, y]) > zoneM) continue;
    const b = (s.brg * Math.PI) / 180;
    const n: Pt = [Math.sin(b), Math.cos(b)], t: Pt = [-Math.cos(b), Math.sin(b)];
    // A front as wide as the storefront layer's placement found, else the shop's sign plus a margin.
    const fw = Math.max(2.4, Math.min(s.fw ?? Math.min(Math.max(s.sw + 1.2, 2.4), s.w ?? 8, 8), 12));
    if (s.fl) {
      plan.signs.push({ name: s.name, cat: s.cat, p: [x + n[0] * 0.08, y + n[1] * 0.08, FLOOR_H * s.fl + 2.2], t, n, w: Math.min(fw - 0.4, 6), h: 0.7 });
      continue;
    }
    ground.push({ s, c: [x, y], t, n, fw });
  }
  for (const g of splitFronts(ground)) {
    shopSpans.push({ c: g.c, half: g.fw / 2 });
    shopFront(plan, g.c, g.t, g.n, g.fw, g.s.kind, g.s.cat, g.s.name);
  }

  for (const f of base.foot) {
    const b = f.b;
    // Near by its nearest wall, not its middle: a long building centred past `near` still has walls by the
    // walker, and they need windows (#341: a blank blue wall across Knickerbocker Av at Harman St).
    if (b.h < 3 || (len(sub(f.centre, eye)) > near && !f.rings[0].some((q, i, r) => segDist(eye, q, r[(i + 1) % r.length]) < near))) continue;
    const bottom = b.base ?? 0;
    const style = f.style;
    const floors = floorsOf(b.h - bottom);
    const open = f.edges.filter((e) => !e.party && !e.cut && e.len >= 1.8);
    const street = open.filter((e) => e.street < 4);
    const front = street.length ? street.reduce((p, q) => (q.len > p.len ? q : p)) : null;
    const isShop = !bottom && (b.store === 1 || shopSpans.some((sp) => front && segDist(sp.c, front.a, front.b) < 2));

    // Cornices along the street walls of older buildings.
    if (style !== "modern" && style !== "tower") {
      // The kit's cornice is centred on its origin: place it at the middle of the wall.
      for (const e of street) plan.pieces.push({ piece: "cornice", p: [...add(e.a, e.t, e.len / 2), b.h - 0.3], t: e.t, n: e.n, s: [e.len + 0.3, 1, 1] });
    }

    // Windows on every open wall, floor by floor; the ground floor of a shop front is the shop.
    const wide = style === "tower" || style === "modern";
    const bay = wide ? 3.4 : 2.6;
    const doorAt = front ? front.len * (style === "brownstone" || style === "rowhouse" ? 0.25 : 0.5) : 0;
    for (const e of open) {
      // One window, centred, on a wall too short for a full bay.
      const cols = e.len >= 1.8 ? Math.max(1, Math.floor((e.len - 0.6) / bay)) : 0;
      if (cols < 1) continue;
      const step = e.len / cols;
      for (let c = 0; c < cols; c++) {
        const along = step * (c + 0.5);
        for (let fl = 0; fl < floors; fl++) {
          const z = bottom + fl * FLOOR_H + 0.9 + (style === "brownstone" && fl === 0 ? 0.6 : 0);
          if (z + 2 > b.h) continue;
          if (fl === 0 && e === front && (isShop || Math.abs(along - doorAt) < step / 2)) continue;
          if (fl === 0 && isShop && e.street < 4) continue;
          if (z < e.below) continue; // behind the lower neighbour
          plan.pieces.push({ piece: wide ? "window_wide" : "window", p: [...add(e.a, e.t, along), z], t: e.t, n: e.n, s: [1, 1, 1] });
        }
      }
    }
    if (!front) continue;

    // Front door: on a stoop for brownstones and row houses, at the sidewalk for walk-ups.
    if (!isShop && front.len >= 3) {
      const at = add(front.a, front.t, doorAt);
      const stoop = (style === "brownstone" || style === "rowhouse") && floors >= 2;
      const rise = style === "rowhouse" ? 0.6 : 1;
      if (stoop) plan.pieces.push({ piece: "stoop", p: [...at, 0], t: front.t, n: front.n, s: [1, rise, style === "rowhouse" ? 0.7 : 1] });
      plan.pieces.push({ piece: "door", p: [...at, stoop ? rise : KERB_H], t: front.t, n: front.n, s: [1, 1, 1] });
    }

    // Generic shop fronts where no named shop stands, along every street wall of a shop building, not only
    // its main front: its ground floor has no windows, so a corner shop's side wall stood blank (#341:
    // a long blue wall across Knickerbocker Av at Harman St).
    if (isShop) {
      for (const e of street) {
        if (e.len < 3) continue;
        const units = Math.max(1, Math.round(e.len / 6));
        const w = e.len / units;
        for (let u = 0; u < units; u++) {
          const c = add(e.a, e.t, w * (u + 0.5));
          if (shopSpans.some((sp) => len(sub(sp.c, c)) < sp.half + w / 2 - 0.5)) continue;
          shopFront(plan, c, e.t, e.n, w, undefined, "generic");
        }
      }
    }

    // Fire escapes on the front of walk-ups three floors and up.
    if (style === "walkup" && floors >= 3 && front.len >= 6) {
      const at = add(front.a, front.t, front.len * 0.3);
      for (let fl = 1; fl < floors; fl++) plan.pieces.push({ piece: "fire_escape", p: [...at, fl * FLOOR_H + 0.1], t: front.t, n: front.n, s: [1, 1, 1] });
    }

    // Water tanks on about a third of the pre-war roofs five floors and up.
    if ((style === "walkup" || (style === "tower" && b.facade !== "glass")) && floors >= 5 && f.area > 120 && f.hash % 3 === 0) {
      plan.pieces.push({ piece: "water_tower", p: [...add(f.centre, front.n, -2), b.h], t: front.t, n: front.n, s: [1, 1, 1] });
    }
  }
  return plan;
}

/**
 * Neighbouring shops on one wall never overlap: where two fronts would, they meet halfway between
 * their own ends, and each is narrowed and re-centred to fit. Pure.
 */
export function splitFronts<T extends { c: Pt; t: Pt; n: Pt; fw: number }>(fronts: readonly T[]): T[] {
  const out = fronts.map((f) => ({ ...f }));
  const same = (a: T, b: T) => a.t[0] * b.t[0] + a.t[1] * b.t[1] > 0.995 && Math.abs((b.c[0] - a.c[0]) * a.n[0] + (b.c[1] - a.c[1]) * a.n[1]) < 1;
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i], b = out[j];
      if (!same(a, b)) continue;
      const along = (b.c[0] - a.c[0]) * a.t[0] + (b.c[1] - a.c[1]) * a.t[1];
      const [lo, hi] = along >= 0 ? [a, b] : [b, a];
      const gap = Math.abs(along) - (lo.fw + hi.fw) / 2;
      if (gap >= 0.1) continue;
      // The edges facing each other move to the middle of the overlap.
      const loEnd = lo.fw / 2 + gap / 2 - 0.05, hiStart = hi.fw / 2 + gap / 2 - 0.05;
      for (const [f, keep, sign] of [[lo, loEnd, 1], [hi, hiStart, -1]] as const) {
        const far = -f.fw / 2; // the end that stays, measured from the centre away from the neighbour
        const width = Math.max(1.2, keep - far);
        const shift = (keep + far) / 2;
        f.c = add(f.c, a.t, sign * (along >= 0 ? 1 : -1) * shift);
        f.fw = width;
      }
    }
  }
  return out;
}

/** Which dressing a shop front gets, by its OSM kind: only a shop of that very kind gets a themed front. */
export function frontKind(kind: string | undefined): "food" | "cafe" | "deli" | "pharmacy" | "bank" | "bar" | "plain" {
  const k = (kind ?? "").toLowerCase();
  if (/^(restaurant|fast_food|food_court)$/.test(k)) return "food";
  if (/^(cafe|bakery|coffee|ice_cream|tea|pastry|confectionery)$/.test(k)) return "cafe";
  if (/^(convenience|deli|greengrocer|kiosk|supermarket|grocery)$/.test(k)) return "deli";
  if (/^(pharmacy|chemist)$/.test(k)) return "pharmacy";
  if (/^(bank|bureau_de_change)$/.test(k)) return "bank";
  if (/^(bar|pub|nightclub|biergarten)$/.test(k)) return "bar";
  return "plain";
}

const FRAME_TINT: Record<string, number> = { bank: 0xd8d0c0, bar: 0x4a2f24, plain: 0xfff1d6, generic: 0xe9dfc9 };

function shopFront(plan: CelDetail, c: Pt, t: Pt, n: Pt, w: number, kind: string | undefined, cat: string, name?: string) {
  const dress = name ? frontKind(kind) : "plain";
  const colour = { food: 0xd9352b, shop: 0x2f6fd1, health: 0x2e9a57, money: 0x3d3f4a, service: 0x8a4fd1, mall: 0x1d1f2a }[cat] ?? 0x8a8f99;
  const a = add(c, t, -w / 2);
  const P = (along: number, z = KERB_H): P3 => [...add(a, t, along), z];
  const door = w >= 4 ? 1.1 : 0;
  plan.pieces.push({ piece: "shop_frame", p: P(w / 2), t, n, s: [w, 1, 1], tint: FRAME_TINT[dress] ?? (name ? colour : FRAME_TINT.generic) });
  plan.pieces.push({ piece: "shop_glass", p: P((w - door) / 2), t, n, s: [w - door - 0.3, 1, 1] });
  if (door) plan.pieces.push({ piece: "shop_door", p: P(w - 0.75), t, n, s: [1, 1, 1] });
  plan.pieces.push({ piece: "shop_pier", p: P(0.15), t, n, s: [1, 1, 1] }, { piece: "shop_pier", p: P(w - 0.15), t, n, s: [1, 1, 1] });
  if (dress === "food" || dress === "cafe" || dress === "deli") plan.pieces.push({ piece: "awning", p: P(w / 2), t, n, s: [w - 0.4, 1, 1], tint: colour });
  if (dress === "deli" || dress === "plain") plan.pieces.push({ piece: "gate_box", p: P(w / 2), t, n, s: [w - 0.6, 1, 1] });
  if (dress === "pharmacy") plan.pieces.push({ piece: "cross", p: P(0.4, 4.6), t, n, s: [1, 1, 1] });
  if (dress === "deli" && w >= 4) plan.pieces.push({ piece: "produce", p: P(w * 0.3), t, n, s: [1, 1, 1] });
  if (dress === "cafe" && w >= 4) plan.pieces.push({ piece: "cafe_table", p: [...add(add(a, t, w * 0.3), n, 1.6), KERB_H], t, n, s: [1, 1, 1] });
  // Ink: the front's outline.
  const z0 = KERB_H, z1 = KERB_H + SHOP_H, out = 0.3;
  const q = (along: number, z: number): P3 => [...add(add(a, t, along), n, out), z];
  plan.ink.push([q(0, z0), q(0, z1)], [q(w, z0), q(w, z1)], [q(0, z1), q(w, z1)]);
  if (name) plan.signs.push({ name, cat, p: [...add(c, n, 0.32), KERB_H + 3.35], t, n, w: Math.max(1.6, w - 0.5), h: 0.62 });
}
