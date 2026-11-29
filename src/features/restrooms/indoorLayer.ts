import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { api } from "@/lib/api/client";

/**
 * One building's indoor plan on the map, a floor at a time (#249): the rooms,
 * corridors and areas OpenStreetMap maps there, drawn under the restroom
 * icons, with the mapped restrooms in green. Only buildings with a plan on
 * the server get one (docs/restroom-indoor-coverage.md); nothing is drawn
 * anywhere else.
 */
const SRC = "restroom-indoor";
const FILL = "restroom-indoor-fill";
const LINE = "restroom-indoor-line";
/** Drawn under these, so the restroom icons and the walk stay on top. */
const ABOVE = ["restroom-pick-route", "restroom-pick"];
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

export interface IndoorPlan {
  building: { id: string; name: string | null };
  levels: number[];
  features: GeoJSON.Feature<GeoJSON.Polygon, { kind: "room" | "corridor" | "area"; level: number; name: string | null; toilets: boolean }>[];
}

const plans = new Map<string, Promise<IndoorPlan | null>>();
/** The plan for a building, once per session; null when the server has none. */
export function loadPlan(building: string): Promise<IndoorPlan | null> {
  let p = plans.get(building);
  if (!p) {
    p = api
      .GET("/api/v1/indoor-plan", { params: { query: { building } } })
      .then(({ data }) => (data ? (data as unknown as IndoorPlan) : null))
      .catch(() => null);
    plans.set(building, p);
  }
  return p;
}

/** The plan's corners, for framing the map on it. */
export function planBounds(plan: IndoorPlan): Array<[number, number]> {
  const pts = plan.features.flatMap((f) => f.geometry.coordinates[0]);
  if (!pts.length) return [];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]];
}

function install(map: MapLibreMap): void {
  if (!map.getSource(SRC)) map.addSource(SRC, { type: "geojson", data: EMPTY });
  const before = ABOVE.find((id) => map.getLayer(id));
  if (!map.getLayer(FILL)) {
    map.addLayer(
      {
        id: FILL,
        type: "fill",
        source: SRC,
        paint: {
          "fill-color": ["case", ["get", "toilets"], "#15803d", ["==", ["get", "kind"], "room"], "#475569", "#1e293b"],
          "fill-opacity": 0.85,
        },
      },
      before,
    );
  }
  if (!map.getLayer(LINE)) map.addLayer({ id: LINE, type: "line", source: SRC, paint: { "line-color": "#94a3b8", "line-width": 0.8 } }, before);
}

/** What to draw next. A call that waits for the style must not land after a newer one and undo it. */
let latest: { plan: IndoorPlan | null; level: number | null } = { plan: null, level: null };
let waiting = false;

/**
 * Draws `level` of the plan (or clears with null). isStyleLoaded() also waits
 * for tiles, which on a slow phone can be seconds after the style is ready,
 * so this tries straight away and waits only when the style itself is not.
 */
export function showPlanOnMap(map: MapLibreMap, plan: IndoorPlan | null, level: number | null): void {
  latest = { plan, level };
  try {
    install(map);
  } catch {
    if (!waiting) {
      waiting = true;
      map.once("idle", () => {
        waiting = false;
        showPlanOnMap(map, latest.plan, latest.level);
      });
    }
    return;
  }
  const data: GeoJSON.FeatureCollection = plan && level !== null ? { type: "FeatureCollection", features: plan.features.filter((f) => f.properties.level === level) } : EMPTY;
  void map.getSource<GeoJSONSource>(SRC)?.setData(data);
}
