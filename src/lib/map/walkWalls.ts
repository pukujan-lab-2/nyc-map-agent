import type { Map as MapLibreMap } from "maplibre-gl";

/**
 * Building walls stop the walker. Walking straight down Knickerbocker Avenue, where the street bends
 * at Starr Street, the eye walked into a building and the screen showed its inside (owner, 2026-11-30).
 * A step that would end inside a footprint, or closer to a wall than WALL_MARGIN_M, slides along the
 * wall instead, or stops. Someone already inside (a footprint drawn over a sidewalk, say) can walk out.
 */

/** Points in local metres: east, north. */
type Pt = [number, number];
/** How close the eye may come to a wall: far enough that the camera's near plane stays outside it. */
export const WALL_MARGIN_M = 0.6;

function inside(p: Pt, ring: readonly Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function nearEdge(p: Pt, ring: readonly Pt[], margin: number): boolean {
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1], b = ring[i];
    const ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey;
    const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / L2)) : 0;
    if (Math.hypot(a[0] + t * ex - p[0], a[1] + t * ey - p[1]) < margin) return true;
  }
  return false;
}

/** True when the point is inside a footprint or within `margin` metres of a wall. Pure. */
export function blockedAt(p: Pt, rings: ReadonlyArray<readonly Pt[]>, margin = WALL_MARGIN_M): boolean {
  return rings.some((r) => inside(p, r) || nearEdge(p, r, margin));
}

/** Where a step from `from` towards `to` ends: all the way, else along one axis (sliding), else nowhere. Pure. */
export function stepPast(from: Pt, to: Pt, rings: ReadonlyArray<readonly Pt[]>, margin = WALL_MARGIN_M): Pt {
  if (blockedAt(from, rings, margin)) return to; // already in a wall: let them walk out
  for (const c of [to, [to[0], from[1]] as Pt, [from[0], to[1]] as Pt]) if (!blockedAt(c, rings, margin)) return c;
  return from;
}

/** Footprints around the walker, re-read when they have moved 25 m. */
export class WallIndex {
  private origin: [number, number] | null = null;
  private rings: Pt[][] = [];
  private loadedAt = 0;

  private kx(lat: number) { return 111_320 * Math.cos((lat * Math.PI) / 180); }

  private load(map: MapLibreMap, lng: number, lat: number) {
    const source = map.getSource("city3d") ? { id: "city3d", layer: "buildings" } : map.getSource("openmaptiles") ? { id: "openmaptiles", layer: "building" } : null;
    this.origin = [lng, lat];
    this.rings = [];
    this.loadedAt = performance.now();
    if (!source) return;
    const kx = this.kx(lat);
    for (const f of map.querySourceFeatures(source.id, { sourceLayer: source.layer })) {
      const g = f.geometry;
      const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
      for (const poly of polys) {
        const ring = (poly[0] as number[][]).map(([x, y]): Pt => [(x - lng) * kx, (y - lat) * 111_320]);
        if (ring.some(([x, y]) => Math.abs(x) < 60 && Math.abs(y) < 60)) this.rings.push(ring);
      }
    }
  }

  /** The step from one point to another (lng, lat), stopped or slid at walls. */
  step(map: MapLibreMap, from: [number, number], to: [number, number]): [number, number] {
    const far = !this.origin || Math.hypot((from[0] - this.origin[0]) * this.kx(from[1]), (from[1] - this.origin[1]) * 111_320) > 25;
    // Buildings load after the walk starts: with none yet, look again every second.
    if (far || (!this.rings.length && performance.now() - this.loadedAt > 1000)) this.load(map, from[0], from[1]);
    const [lng0, lat0] = this.origin!, kx = this.kx(lat0);
    const loc = (p: [number, number]): Pt => [(p[0] - lng0) * kx, (p[1] - lat0) * 111_320];
    const end = stepPast(loc(from), loc(to), this.rings);
    return [lng0 + end[0] / kx, lat0 + end[1] / 111_320];
  }
}
