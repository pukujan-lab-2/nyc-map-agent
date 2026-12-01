/**
 * Reading the tiles the cartoon city is planned from (#341), off the main thread: the city tiles'
 * buildings, storefronts and tree props (z16) and the basemap's streets (OpenMapTiles z14).
 * No DOM and no three.js, so the cartoon city's worker can use it.
 */
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import type { CelBuildingIn, CelRoadIn, CelShopIn, CelTreeIn, GreenKind, Pt } from "./celCityPlan";
import type { TileId } from "./celTileIds";

export interface CityTile { buildings: CelBuildingIn[]; trees: CelTreeIn[]; shops: CelShopIn[]; benches: Pt[]; hydrants: Pt[] }

type Geo = { type: string; coordinates: unknown };

/** A tile's own square in lng/lat, without the buffer its features spill into. */
export function tileBounds(t: TileId): { w: number; e: number; s: number; n: number } {
  const n = 2 ** t.z;
  const lng = (x: number) => (x / n) * 360 - 180;
  const lat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return { w: lng(t.x), e: lng(t.x + 1), n: lat(t.y), s: lat(t.y + 1) };
}

/**
 * A ring cut to the tile's square (Sutherland-Hodgman). Tiles carry a buffer, so a building on a tile
 * border came twice, from each side, overlapping; cut to their squares the two halves meet exactly.
 */
export function clipRing(ring: readonly Pt[], b: ReturnType<typeof tileBounds>): Pt[] {
  let pts = ring[0] && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : [...ring];
  const edges: Array<[(p: Pt) => boolean, (a: Pt, c: Pt) => Pt]> = [
    [(p) => p[0] >= b.w, (a, c) => [b.w, a[1] + ((c[1] - a[1]) * (b.w - a[0])) / (c[0] - a[0])]],
    [(p) => p[0] <= b.e, (a, c) => [b.e, a[1] + ((c[1] - a[1]) * (b.e - a[0])) / (c[0] - a[0])]],
    [(p) => p[1] >= b.s, (a, c) => [a[0] + ((c[0] - a[0]) * (b.s - a[1])) / (c[1] - a[1]), b.s]],
    [(p) => p[1] <= b.n, (a, c) => [a[0] + ((c[0] - a[0]) * (b.n - a[1])) / (c[1] - a[1]), b.n]],
  ];
  for (const [inside, cross] of edges) {
    const out: Pt[] = [];
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i], prev = pts[(i + pts.length - 1) % pts.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(cross(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(cross(prev, cur));
    }
    pts = out;
    if (pts.length < 3) return [];
  }
  return pts;
}

/** A line cut to the tile's square (Liang-Barsky per segment), as the runs that lie inside it. */
export function clipLine(line: readonly Pt[], b: ReturnType<typeof tileBounds>): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  for (let i = 1; i < line.length; i++) {
    const [x0, y0] = line[i - 1], [x1, y1] = line[i];
    const dx = x1 - x0, dy = y1 - y0;
    let t0 = 0, t1 = 1;
    let keep = true;
    for (const [p, q] of [[-dx, x0 - b.w], [dx, b.e - x0], [-dy, y0 - b.s], [dy, b.n - y0]]) {
      if (p === 0) {
        if (q < 0) keep = false;
        continue;
      }
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
    }
    if (!keep || t0 > t1) {
      if (cur.length > 1) out.push(cur);
      cur = [];
      continue;
    }
    const a: Pt = [x0 + t0 * dx, y0 + t0 * dy], c: Pt = [x0 + t1 * dx, y0 + t1 * dy];
    if (!cur.length) cur.push(a);
    cur.push(c);
    if (t1 < 1) {
      if (cur.length > 1) out.push(cur);
      cur = [];
    }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}
const centroid = (ring: number[][]): Pt => [ring.reduce((s, q) => s + q[0], 0) / ring.length, ring.reduce((s, q) => s + q[1], 0) / ring.length];

/** One city tile's buildings, street trees (a trunk with its tallest canopy) and named shops. */
export function decodeCityTile(bytes: ArrayBuffer, t: TileId): CityTile {
  const vt = new VectorTile(new PbfReader(new Uint8Array(bytes)));
  const out: CityTile = { buildings: [], trees: [], shops: [], benches: [], hydrants: [] };
  const box = tileBounds(t);
  const mine = ([lng, lat]: Pt) => lng >= box.w && lng < box.e && lat > box.s && lat <= box.n;
  const b = vt.layers.buildings;
  for (let i = 0; b && i < b.length; i++) {
    const f = b.feature(i);
    const g = f.toGeoJSON(t.x, t.y, t.z).geometry as Geo;
    const p = f.properties;
    const polys = g.type === "Polygon" ? [g.coordinates as Pt[][]] : g.type === "MultiPolygon" ? (g.coordinates as Pt[][][]) : [];
    for (const poly of polys) {
      const ring = poly[0]?.length ? clipRing(poly[0], box) : [];
      if (ring.length >= 3) out.buildings.push({ ring, h: Number(p.h ?? 0), base: Number(p.base ?? 0), facade: typeof p.facade === "string" ? p.facade : undefined, store: Number(p.store ?? 0) });
    }
  }
  const props = vt.layers.props;
  const trunks: Pt[] = [], tops: Array<{ c: Pt; top: number }> = [];
  for (let i = 0; props && i < props.length; i++) {
    const f = props.feature(i);
    const kind = f.properties.kind;
    if (kind !== "trunk" && kind !== "canopy" && kind !== "bench" && kind !== "hydrant") continue;
    const g = f.toGeoJSON(t.x, t.y, t.z).geometry as Geo;
    if (g.type !== "Polygon") continue;
    const c = centroid((g.coordinates as number[][][])[0]);
    if (kind === "bench" || kind === "hydrant") {
      if (mine(c)) (kind === "bench" ? out.benches : out.hydrants).push(c);
      continue;
    }
    if (kind === "trunk") trunks.push(c);
    else tops.push({ c, top: Number(f.properties.height ?? 7) });
  }
  // Points in the buffer belong to the neighbour: each tree and shop is kept by the one tile it is in.
  for (const [lng, lat] of trunks.filter(mine)) {
    const crowns = tops.filter((q) => Math.abs(q.c[0] - lng) < 3e-5 && Math.abs(q.c[1] - lat) < 3e-5);
    out.trees.push({ lng, lat, top: crowns.length ? Math.max(...crowns.map((q) => q.top)) : undefined });
  }
  const shops = vt.layers.storefronts;
  for (let i = 0; shops && i < shops.length; i++) {
    const f = shops.feature(i);
    const g = f.toGeoJSON(t.x, t.y, t.z).geometry as Geo;
    if (g.type !== "Point") continue;
    const [lng, lat] = g.coordinates as Pt;
    if (!mine([lng, lat])) continue;
    const p = f.properties;
    if (typeof p.name !== "string" || !p.name) continue;
    out.shops.push({
      name: p.name, lng, lat, brg: Number(p.brg ?? 0), sw: Number(p.sw ?? 3), w: p.w === undefined ? undefined : Number(p.w),
      cat: typeof p.cat === "string" ? p.cat : "service", kind: typeof p.kind === "string" ? p.kind : undefined, fl: Number(p.fl ?? 0), main: Number(p.main ?? 0),
    });
  }
  return out;
}

/** A named street line, for the corner name signs: the name and the line in lng/lat. */
export interface NamedLine { name: string; coords: Pt[] }
export interface RoadTile { roads: CelRoadIn[]; green: Green[]; names: NamedLine[] }
/** Street classes whose crossings get a corner sign (the same as today's sign layer). */
const SIGN_CLASSES = new Set(["minor", "tertiary", "secondary", "primary", "trunk", "living_street", "residential"]);
/** A lawn, park or wood: its outline and any holes, in lng/lat. */
interface Green { kind: GreenKind; rings: Pt[][] }

/** One basemap tile's street lines (with the class, one-way, ramp and bridge or tunnel tags that set their width), and its parks, lawns and woods. */
export function decodeRoadTile(bytes: ArrayBuffer, t: TileId): RoadTile {
  const vt = new VectorTile(new PbfReader(new Uint8Array(bytes)));
  const box = tileBounds(t);
  const layer = vt.layers.transportation;
  const out: RoadTile = { roads: [], green: [], names: [] };
  for (let i = 0; layer && i < layer.length; i++) {
    const f = layer.feature(i);
    const g = f.toGeoJSON(t.x, t.y, t.z).geometry as Geo;
    const lines = g.type === "LineString" ? [g.coordinates as Pt[]] : g.type === "MultiLineString" ? (g.coordinates as Pt[][]) : [];
    const p = f.properties;
    for (const line of lines.flatMap((l) => clipLine(l, box))) {
      out.roads.push({ line, cls: String(p.class ?? ""), oneway: Number(p.oneway ?? 0), ramp: Number(p.ramp ?? 0), brunnel: typeof p.brunnel === "string" ? p.brunnel : undefined });
    }
  }
  // Street names, clipped to the tile like the lines, so a crossing on a tile edge is not counted twice.
  const named = vt.layers.transportation_name;
  for (let i = 0; named && i < named.length; i++) {
    const f = named.feature(i);
    const p = f.properties;
    if (!SIGN_CLASSES.has(String(p.class)) || p.brunnel === "tunnel" || p.brunnel === "bridge") continue;
    const name = String(p["name:en"] ?? p.name ?? "");
    if (!name) continue;
    const g = f.toGeoJSON(t.x, t.y, t.z).geometry as Geo;
    const lines = g.type === "LineString" ? [g.coordinates as Pt[]] : g.type === "MultiLineString" ? (g.coordinates as Pt[][]) : [];
    for (const coords of lines.flatMap((l) => clipLine(l, box))) out.names.push({ name, coords });
  }
  const greens: Array<[string, (p: Record<string, unknown>) => Green["kind"] | null]> = [
    ["park", () => "park"],
    ["landcover", (p) => (p.class === "grass" ? "grass" : p.class === "wood" ? "wood" : null)],
    ["landuse", (p) => (p.class === "cemetery" ? "grass" : p.class === "playground" ? "playground" : p.class === "pitch" ? "pitch" : null)],
  ];
  for (const [name, kindOf] of greens) {
    const l = vt.layers[name];
    for (let i = 0; l && i < l.length; i++) {
      const f = l.feature(i);
      const kind = kindOf(f.properties);
      if (!kind) continue;
      const g = f.toGeoJSON(t.x, t.y, t.z).geometry as Geo;
      const polys = g.type === "Polygon" ? [g.coordinates as Pt[][]] : g.type === "MultiPolygon" ? (g.coordinates as Pt[][][]) : [];
      for (const poly of polys) {
        const rings = poly.map((r) => clipRing(r, box)).filter((r) => r.length >= 3);
        // Clipping can leave a hole without its outline: then the shape is gone from this tile.
        if (rings.length && clipRing(poly[0], box).length >= 3) out.green.push({ kind, rings });
      }
    }
  }
  return out;
}
