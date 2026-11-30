import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { streetWidth } from "./basemap";

/**
 * The ground at street level: roads, curbs, sidewalks and footways as flat polygons.
 *
 * They used to be the basemap's road lines, widened to metres (#331). MapLibre widens a line by
 * a fixed amount at the depth of its centreline, which is right for a thin line seen from above
 * and wrong for a 9 m road seen from 1.7 m: the edges landed metres off, and moved as the camera
 * passed each vertex. MapLibre also draws each spot from whichever tile level it picked for that
 * distance (zoom 9 and 12 far off, 14 sliced down to 20 near), so a street's shape changed as you
 * walked. On Knickerbocker Avenue the right-hand sidewalk came and went under the asphalt, and
 * the ground broke into wedges (owner, 2026-11-30).
 *
 * Here every road is cut into flat quads from full-detail tiles only (zoom 14 and the slices
 * MapLibre makes of it), once per tile, and kept: a tile's ground never changes after it is made,
 * and a neighbouring tile arriving only adds its own. Fill layers draw them in one fixed order,
 * sidewalk, then curb, then road, then footway, so a road always crosses the sidewalks of the
 * street it meets and nothing depends on which tile loaded first.
 */

type GroundKind = "sidewalk" | "curb" | "road" | "path";
export interface GroundPiece { kind: GroundKind; ring: Array<[number, number]> }
/** A transportation feature as the tiles give it: class, flags and its lines (lng, lat). */
export interface GroundFeature {
  cls: string; oneway?: number; ramp?: number; brunnel?: string; layer?: number;
  lines: Array<Array<[number, number]>>;
}

/** Full-detail tiles: the source's maximum zoom and MapLibre's slices of it. Lower zooms are simplified. */
const GROUND_MIN_TILE_Z = 14;
/** The curb: a strip this wide around the asphalt, between it and the sidewalk (metres). */
const CURB_M = 0.3;
const ROAD_CLASSES = new Set(["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service", "track"]);
const PATH_CLASSES = new Set(["path", "pedestrian"]);
const KINDS: GroundKind[] = ["sidewalk", "curb", "road", "path"];

const GROUND_COLORS: Record<GroundKind, string> = { sidewalk: "#c9c4ba", curb: "#8f8b84", road: "#4b4e54", path: "#bfb6a6" };

/** A strip `width` metres wide along a to b, its ends carried on by half the width so bends close up. */
function quad(a: [number, number], b: [number, number], width: number): Array<[number, number]> | null {
  const kx = 111_320 * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180), ky = 111_320;
  const ex = (b[0] - a[0]) * kx, ey = (b[1] - a[1]) * ky, len = Math.hypot(ex, ey);
  if (len < 0.05) return null;
  const h = width / 2, ux = ex / len, uy = ey / len, nx = -uy * h, ny = ux * h, sx = ux * h, sy = uy * h;
  const pt = (p: [number, number], dx: number, dy: number): [number, number] => [p[0] + dx / kx, p[1] + dy / ky];
  const r = [pt(a, -sx + nx, -sy + ny), pt(b, sx + nx, sy + ny), pt(b, sx - nx, sy - ny), pt(a, -sx - nx, -sy - ny)];
  return [...r, r[0]];
}

/**
 * One tile's ground, from its transportation features. Tunnels and the decks the 3D layer lifts off
 * the street (motorways, trunk roads, anything on layer 2 or above) are not ground. Pure.
 */
export function groundForTile(features: readonly GroundFeature[]): GroundPiece[] {
  const out: GroundPiece[] = [];
  for (const f of features) {
    if (f.brunnel === "tunnel") continue;
    if (f.brunnel === "bridge" && (f.cls === "motorway" || f.cls === "trunk" || (f.layer ?? 1) >= 2)) continue;
    const path = PATH_CLASSES.has(f.cls);
    if (!path && !ROAD_CLASSES.has(f.cls)) continue;
    const w = streetWidth(f.cls, f.oneway ?? 0, f.ramp ?? 0);
    const strips: Array<[GroundKind, number]> = path
      ? [["path", w.road]]
      : [...(w.sidewalk >= 1 ? [["sidewalk", w.road + 2 * w.sidewalk] as [GroundKind, number]] : []), ["curb", w.road + 2 * CURB_M], ["road", w.road]];
    for (const line of f.lines) {
      for (let i = 1; i < line.length; i++) {
        for (const [kind, width] of strips) {
          const ring = quad(line[i - 1], line[i], width);
          if (ring) out.push({ kind, ring });
        }
      }
    }
  }
  return out;
}

/**
 * The ground made so far, one entry per tile. Append-only: a tile is made once, and nothing that
 * arrives later changes it. `prune` only lets go of tiles far from the walker.
 */
export class GroundPlan {
  private tiles = new Map<string, { pieces: GroundPiece[]; at: [number, number] }>();

  has(key: string): boolean { return this.tiles.has(key); }

  /** Makes a tile's ground if it is new; true when it was. */
  add(key: string, features: readonly GroundFeature[], at: [number, number] = [0, 0]): boolean {
    if (this.tiles.has(key)) return false;
    this.tiles.set(key, { pieces: groundForTile(features), at });
    return true;
  }

  forTile(key: string): readonly GroundPiece[] | undefined { return this.tiles.get(key)?.pieces; }

  /** Drops tiles whose middle is more than `km` from the point; returns how many went. */
  prune(lng: number, lat: number, km: number): number {
    let n = 0;
    const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
    for (const [k, t] of this.tiles) if (Math.hypot((t.at[0] - lng) * kx, (t.at[1] - lat) * 111.32) > km) { this.tiles.delete(k); n++; }
    return n;
  }

  /** Every piece, as GeoJSON polygons tagged with their kind. */
  geojson(): GeoJSON.FeatureCollection<GeoJSON.Polygon, { kind: GroundKind }> {
    const features: Array<GeoJSON.Feature<GeoJSON.Polygon, { kind: GroundKind }>> = [];
    for (const { pieces } of this.tiles.values()) {
      for (const p of pieces) features.push({ type: "Feature", properties: { kind: p.kind }, geometry: { type: "Polygon", coordinates: [p.ring] } });
    }
    return { type: "FeatureCollection", features };
  }
}

// ---- On the map ----

const SOURCE = "street-ground";
const GROUND_LAYERS = KINDS.map((k) => `street-ground-${k}`);
const BASEMAP = "openmaptiles";
type TiledFeature = { _x: number; _y: number; _z: number; properties: Record<string, string | number | boolean | null | undefined>; geometry: GeoJSON.Geometry };

const mounted = new WeakMap<MapLibreMap, () => void>();

/** Draws the street-level ground while `on`, and takes it away again. Safe to call repeatedly. */
export function setStreetGround(map: MapLibreMap, on: boolean, sidewalkPattern?: string): void {
  let had = mounted.get(map);
  // A new style drops our source and layers with it: make them again.
  if (had && !map.getSource(SOURCE)) { had(); mounted.delete(map); had = undefined; }
  if (!on) {
    if (had) { had(); mounted.delete(map); }
    return;
  }
  if (had) {
    // The sidewalk texture arrives a moment after street view starts.
    if (sidewalkPattern && map.getLayer(GROUND_LAYERS[0])) map.setPaintProperty(GROUND_LAYERS[0], "fill-pattern", sidewalkPattern);
    return;
  }
  if (!map.getSource(BASEMAP)) return;
  const plan = new GroundPlan();
  map.addSource(SOURCE, { type: "geojson", data: plan.geojson(), buffer: 64, tolerance: 0 });
  const before = map.getStyle().layers?.find((l) => /^(road|bridge|tunnel)_/.test(l.id))?.id;
  KINDS.forEach((kind, i) => {
    map.addLayer({
      id: GROUND_LAYERS[i], type: "fill", source: SOURCE, filter: ["==", ["get", "kind"], kind],
      paint: { "fill-color": GROUND_COLORS[kind], "fill-antialias": false, ...(kind === "sidewalk" && sidewalkPattern ? { "fill-pattern": sidewalkPattern } : {}) },
    }, before);
  });
  let pending = 0, lastScan = 0;
  const scan = () => {
    pending = 0;
    lastScan = performance.now();
    const byTile = new Map<string, { features: GroundFeature[]; at: [number, number] }>();
    for (const f of map.querySourceFeatures(BASEMAP, { sourceLayer: "transportation" }) as unknown as TiledFeature[]) {
      if (f._z < GROUND_MIN_TILE_Z) continue;
      const key = `${f._z}/${f._x}/${f._y}`;
      if (plan.has(key)) continue;
      const g = f.geometry;
      const lines = g.type === "LineString" ? [g.coordinates as Array<[number, number]>] : g.type === "MultiLineString" ? (g.coordinates as Array<Array<[number, number]>>) : [];
      if (!lines.length) continue;
      const p = f.properties;
      let entry = byTile.get(key);
      if (!entry) {
        const n = 2 ** f._z;
        const lng = ((f._x + 0.5) / n) * 360 - 180, lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (f._y + 0.5)) / n))) * 180) / Math.PI;
        byTile.set(key, (entry = { features: [], at: [lng, lat] }));
      }
      entry.features.push({ cls: String(p.class ?? ""), oneway: Number(p.oneway ?? 0), ramp: Number(p.ramp ?? 0), brunnel: p.brunnel ? String(p.brunnel) : undefined, layer: p.layer == null ? undefined : Number(p.layer), lines });
    }
    let added = false;
    for (const [key, t] of byTile) added = plan.add(key, t.features, t.at) || added;
    const c = map.getCenter();
    if (plan.prune(c.lng, c.lat, 3) > 0) added = true;
    if (added) void map.getSource<GeoJSONSource>(SOURCE)?.setData(plan.geojson());
  };
  // Tiles arrive in bursts: scan at most every 400 ms.
  const onData = (e: { sourceId?: string }) => {
    if (e.sourceId !== BASEMAP || pending) return;
    pending = window.setTimeout(scan, Math.max(0, 400 - (performance.now() - lastScan)));
  };
  map.on("sourcedata", onData);
  scan();
  mounted.set(map, () => {
    map.off("sourcedata", onData);
    if (pending) clearTimeout(pending);
    if (!map.style) return;
    for (const id of GROUND_LAYERS) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(SOURCE)) map.removeSource(SOURCE);
  });
}
