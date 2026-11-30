import type { ExpressionSpecification, Map as MapLibreMap } from "maplibre-gl";
import { DATA_LAYERS, DATA_SOURCES, LAYER_IDS } from "./style";

/**
 * A keyless vector basemap: real streets, water, parks and — from street level
 * up — actual extruded buildings. That is what makes a tilted view read as a
 * city rather than a floating colored plate.
 *
 * Override with `VITE_BASEMAP_STYLE` to point at any MapLibre style URL.
 */
const DEFAULT_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
export const BASEMAP_STYLE_URL = import.meta.env.VITE_BASEMAP_STYLE ?? DEFAULT_STYLE_URL;

/** OpenMapTiles schema names, used only if the style has no 3D buildings yet. */
export const VECTOR_SOURCE = "openmaptiles";

/**
 * MapLibre asks for label fonts only after it has parsed the first tiles, and
 * draws none of a tile until they arrive. Asking for the default style's two
 * fonts as the map starts puts them in the browser's cache by then.
 */
export function warmBasemapFonts(): void {
  if (BASEMAP_STYLE_URL !== DEFAULT_STYLE_URL || typeof fetch !== "function") return;
  for (const font of ["Noto Sans Regular", "Noto Sans Italic"]) {
    void fetch(`https://tiles.openfreemap.org/fonts/${encodeURIComponent(font)}/0-255.pbf`).catch(() => {});
  }
}
const BUILDING_SOURCE_LAYER = "building";

/**
 * Buildings only matter once you are close enough to be among them, so the
 * layer starts well before the citywide view bottoms out.
 */
const BUILDINGS_MIN_ZOOM = 13.2;

function addBuildings(map: MapLibreMap): void {
  if (map.getLayer(LAYER_IDS.buildings)) return;
  const source = map.getSource(VECTOR_SOURCE);
  if (!source || source.type !== "vector") return;
  // The style may already extrude buildings; drawing them twice z-fights.
  const hasExtrusions = (map.getStyle().layers ?? []).some(
    (layer) => layer.type === "fill-extrusion",
  );
  if (hasExtrusions) return;

  map.addLayer({
    id: LAYER_IDS.buildings,
    type: "fill-extrusion",
    source: VECTOR_SOURCE,
    "source-layer": BUILDING_SOURCE_LAYER,
    minzoom: BUILDINGS_MIN_ZOOM,
    paint: {
      "fill-extrusion-color": "#d8d2c8",
      "fill-extrusion-height": ["coalesce", ["get", "render_height"], 12],
      "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
      "fill-extrusion-opacity": 0.95,
    },
  });
}

/**
 * Adds the data sources and layers above whatever basemap the style provides,
 * then lifts the basemap's labels back on top so street names survive the 3D
 * overlay. Idempotent: safe to call again after a style reload.
 */
export function installDataLayers(map: MapLibreMap): void {
  addBuildings(map);

  for (const [id, source] of Object.entries(DATA_SOURCES)) {
    if (!map.getSource(id)) map.addSource(id, source);
  }

  for (const layer of DATA_LAYERS) {
    if (!map.getLayer(layer.id)) map.addLayer(layer);
  }

  for (const layer of map.getStyle().layers ?? []) {
    if (layer.type === "symbol") map.moveLayer(layer.id);
  }

  // The filled areas tint the ground, not the streets: they sit under the
  // basemap's roads, so zoomed in a block reads as a tinted block with its
  // streets still drawn instead of one flat tan sheet (#46).
  const firstRoad = (map.getStyle().layers ?? []).find(
    (l) => l.type === "line" && "source-layer" in l && l["source-layer"] === "transportation",
  )?.id;
  if (firstRoad && map.getLayer(LAYER_IDS.areaFill)) map.moveLayer(LAYER_IDS.areaFill, firstRoad);
}

/**
 * Horizon haze — the cue that sells depth in a tilted view.
 *
 * `range` is measured as a multiple of the camera's distance from the ground,
 * so the numbers that look right from a kilometre up put an opaque grey wall a
 * few metres ahead at street level. Walking gets its own, much more distant
 * haze: enough to fade the far end of the block, never enough to hide the
 * street you are standing on.
 */
export function applyAtmosphere(map: MapLibreMap, street = false): void {
  // MapLibre has no Mapbox-style `setFog`; its horizon haze is the `sky`
  // spec. The previous `map.setFog(...)` did not type-check against
  // maplibre-gl 4.7 and threw at runtime on load.
  if (typeof map.setSky !== "function") return;
  map.setSky({
    "sky-color": "#a9c7ea",
    "horizon-color": "#eaf2fb",
    "fog-color": "#eaf2fb",
    // Street level: fog only at the far end of the view, never on the block.
    "fog-ground-blend": street ? 0.9 : 0.5,
    "horizon-fog-blend": street ? 0.2 : 0.5,
    "sky-horizon-blend": 0.6,
    "atmosphere-blend": 0,
  });
}

/**
 * Real-world widths in metres for the Liberty road layers. The style draws
 * roads in screen pixels that stop growing around z18, so at a 1.7 m eye
 * (z21-22) a street became a hairline on a white page. While walking, roads
 * are re-sized in ground metres and painted asphalt, casings become kerbs
 * and sidewalks, and the bare ground becomes concrete.
 *
 * The tiles carry a road's class and whether it is one-way, but no lane count
 * or width, so each class has a kerb-to-kerb roadway and a sidewalk per side
 * for two-way and one-way streets. Roadways come from the city's street
 * centreline (CSCL, kerb to kerb) and sidewalks from its mapped right-of-way
 * minus that roadway (Digital City Map). One class mixes very different
 * streets: one-way "secondary" is both E 60 St (35 ft of road in 60 ft) and
 * 8th Avenue (68 ft in 100 ft). Each width is set so the paving never runs
 * past the building line of the narrowest common street of its kind, because
 * asphalt laid over a real sidewalk looks worse than a road a little narrow;
 * plain ground fills any gap up to the buildings. Street trees (tree census
 * points) stand ~0.6 m inside the kerb and stay on the sidewalk. Highways,
 * ramps, alleys and park paths have no sidewalk, only a kerb strip.
 */
type StreetWidth = { road: number; sidewalk: number };
const STREET_WIDTH_M: Record<string, { two: StreetWidth; one: StreetWidth }> = {
  // OSM draws a divided highway as two one-way ways, one per carriageway: each gets half the road.
  motorway: { two: { road: 24, sidewalk: 1 }, one: { road: 12, sidewalk: 1 } },
  // A one-way trunk is one side of a divided parkway or boulevard (three lanes).
  trunk: { two: { road: 21, sidewalk: 4.5 }, one: { road: 11, sidewalk: 2 } },
  // Two-way: E 57 St, 60 ft in 100 ft. One-way: 3rd Avenue (70 ft) to one side of Park Avenue or
  // Queens Boulevard's main road (about 35 ft).
  primary: { two: { road: 20, sidewalk: 4.5 }, one: { road: 15, sidewalk: 3 } },
  // Two-way: Broadway in Elmhurst, 50 ft in 80 ft. One-way: from E 50 and E 60 St (35 ft in 60 ft)
  // to 8th Avenue (68 ft in 100 ft); sized to fit the crosstown streets.
  secondary: { two: { road: 15, sidewalk: 4.5 }, one: { road: 14, sidewalk: 2 } },
  // Two-way: 40 ft, two travel and two parking lanes. One-way: one side of Roosevelt Avenue
  // under the 7 train (45 ft in 80 ft for both) to 7th Avenue.
  tertiary: { two: { road: 12, sidewalk: 3 }, one: { road: 10.5, sidewalk: 3 } },
  // Two-way: 36 ft (Whitney Avenue is 34 to 40). One-way: 30 ft, one travel and two parking lanes.
  // Sidewalks: 10 ft, a 30 ft road in a 50 ft street; wider streets show concrete ground beyond.
  minor: { two: { road: 11, sidewalk: 3 }, one: { road: 9, sidewalk: 3 } },
  service: { two: { road: 6, sidewalk: 0.5 }, one: { road: 4, sidewalk: 0.5 } },
  track: { two: { road: 4, sidewalk: 0.5 }, one: { road: 4, sidewalk: 0.5 } },
  // OSM maps most NYC sidewalks again as footways down their middle. Drawn 3 m wide and dashed, they
  // read as a wide dotted band along every sidewalk (owner, 2026-11-30): a slim solid line instead.
  path: { two: { road: 0.8, sidewalk: 0.15 }, one: { road: 0.8, sidewalk: 0.15 } },
  pedestrian: { two: { road: 6, sidewalk: 0.3 }, one: { road: 6, sidewalk: 0.3 } },
};
/** A ramp (motorway or other link): one lane and shoulders, whatever class it joins. */
const RAMP_WIDTH_M: StreetWidth = { road: 6, sidewalk: 0.5 };
/** The Liberty line layers repainted in metres; every other road layer keeps its style. */
const STREET_LAYER = /motorway|trunk_primary|secondary_tertiary|link|minor|^bridge_street|service_track|path_pedestrian/;

/** Roadway and sidewalk for a road feature's class, `oneway` (1 or -1) and `ramp` tags. */
export function streetWidth(cls: string, oneway = 0, ramp = 0): StreetWidth {
  if (ramp === 1) return RAMP_WIDTH_M;
  const row = STREET_WIDTH_M[cls] ?? STREET_WIDTH_M.minor;
  return Math.abs(oneway) === 1 ? row.one : row.two;
}

/** `streetWidth` as a MapLibre expression: the roadway, or the paving out to the building side when `paved`. */
function streetWidthExpression(paved: boolean): ExpressionSpecification {
  const metres = (w: StreetWidth) => (paved ? w.road + 2 * w.sidewalk : w.road);
  const oneway = ["==", ["abs", ["to-number", ["get", "oneway"], 0]], 1] as ExpressionSpecification;
  const byClass = Object.entries(STREET_WIDTH_M).flatMap(([cls, { two, one }]) => [
    cls,
    metres(one) === metres(two) ? metres(two) : (["case", oneway, metres(one), metres(two)] as ExpressionSpecification),
  ]);
  const minor = STREET_WIDTH_M.minor;
  return [
    "case",
    ["==", ["to-number", ["get", "ramp"], 0], 1],
    metres(RAMP_WIDTH_M),
    ["match", ["get", "class"], ...byClass, ["case", oneway, metres(minor.one), metres(minor.two)]],
  ] as unknown as ExpressionSpecification;
}
/**
 * At eye level, decks a three.js layer lifts off the ground (overpasses.ts,
 * motorway and trunk) or the city tiles draw high (OSM layer 2 and up) are
 * not painted again flat on the street below them.
 */
const RAISED_BRIDGE: ExpressionSpecification = [
  "any",
  ["in", ["get", "class"], ["literal", ["motorway", "trunk"]]],
  [">=", ["to-number", ["get", "layer"], 1], 2],
];
/**
 * Metres per CSS pixel at zoom 0 at NYC's latitude (40.7°). MapLibre's world
 * is 512 px wide at zoom 0 (not 256 like raster tiles): 78 271.5 m × cos 40.7°.
 * Using the 256 px figure drew every street at half its width.
 */
export const M_PER_PX_Z0 = 78_271.517 * Math.cos((40.7 * Math.PI) / 180);
const STREET_COLORS = {
  ground: "#b9b5ad",
  asphalt: "#4b4e54",
  sidewalk: "#c9c4ba",
  path: "#bfb6a6",
  park: "#6f9a5b",
} as const;

function metresWidth(m: number | ExpressionSpecification): unknown {
  // Exponential base 2 in zoom = constant ground width.
  const at = (z: number) => (typeof m === "number" ? (m * 2 ** z) / M_PER_PX_Z0 : ["*", m, 2 ** z / M_PER_PX_Z0]);
  return ["interpolate", ["exponential", 2], ["zoom"], 15, at(15), 24, at(24)];
}

const saved = new WeakMap<MapLibreMap, Map<string, unknown>>();

function setPaint(map: MapLibreMap, layer: string, prop: string, value: unknown, on: boolean): void {
  if (!map.getLayer(layer)) return;
  let store = saved.get(map);
  if (!store) saved.set(map, (store = new Map<string, unknown>()));
  const key = `${layer}|${prop}`;
  if (on) {
    if (!store.has(key)) store.set(key, map.getPaintProperty(layer, prop as never) ?? null);
    map.setPaintProperty(layer, prop as never, value as never);
  } else if (store.has(key)) {
    map.setPaintProperty(layer, prop as never, (store.get(key) ?? undefined) as never);
    store.delete(key);
  }
}

/** Like setPaint, for a layout property; the style's own value comes back when `on` is false. */
function setLayout(map: MapLibreMap, layer: string, prop: string, value: unknown, on: boolean): void {
  if (!map.getLayer(layer)) return;
  let store = saved.get(map);
  if (!store) saved.set(map, (store = new Map<string, unknown>()));
  const key = `${layer}|layout|${prop}`;
  if (on) {
    if (!store.has(key)) store.set(key, map.getLayoutProperty(layer, prop as never) ?? null);
    map.setLayoutProperty(layer, prop as never, value as never);
  } else if (store.has(key)) {
    map.setLayoutProperty(layer, prop as never, (store.get(key) ?? undefined) as never);
    store.delete(key);
  }
}

/** Sidewalk texture (generated in-repo by scripts/make-facade-textures.py, CC0). */
export const CONCRETE = "street-concrete";
/** Lawn texture for parks at street level (ambientCG Grass001, CC0); a flat green reads as paint. */
const GRASS = "street-grass";

/** Loads the sidewalk texture once per style; call before applyStreetPalette. */
export async function loadStreetTextures(map: MapLibreMap): Promise<void> {
  await Promise.all(
    [[CONCRETE, "/textures/concrete.png"], [GRASS, "/textures/grass.png"]].map(async ([id, url]) => {
      if (map.hasImage(id)) return;
      const { data } = await map.loadImage(url);
      if (!map.hasImage(id)) map.addImage(id, data);
    }),
  );
}

/** Street-level ground, roads and sidewalks; `street = false` restores the style. */
export function applyStreetPalette(map: MapLibreMap, street: boolean): void {
  for (const layer of map.getStyle().layers ?? []) {
    const id = layer.id;
    if (layer.type === "background") setPaint(map, id, "background-color", STREET_COLORS.ground, street);
    if (layer.type === "fill" && /^landuse_residential$/.test(id)) setPaint(map, id, "fill-color", STREET_COLORS.ground, street);
    if (layer.type === "fill" && /^park$|landcover_grass/.test(id)) {
      setPaint(map, id, "fill-color", STREET_COLORS.park, street);
      setPaint(map, id, "fill-pattern", map.hasImage(GRASS) ? GRASS : undefined, street);
      setPaint(map, id, "fill-opacity", 1, street);
    }
    // Plazas use the style's tiny hatch pattern, which shimmers white over the lawns at eye level.
    if (layer.type === "fill" && id === "road_area_pattern") setPaint(map, id, "fill-pattern", map.hasImage(CONCRETE) ? CONCRETE : undefined, street);
    // The 0.5 m choropleth slabs span whole grid squares, streets included:
    // at eye level they read as knee-high white walls across the road.
    if (id === "block-extrusion" || id === "block-selection-rim") setPaint(map, id, "fill-extrusion-opacity", 0, street);
    // Tunnels run under the street; drawn on the ground they are a pale stripe.
    if (layer.type === "line" && /^tunnel_/.test(id)) setPaint(map, id, "line-opacity", 0, street);
    if (layer.type !== "line" || !/^(road|bridge)_/.test(id) || /rail/.test(id)) continue;
    if (!STREET_LAYER.test(id)) continue;
    const casing = id.endsWith("_casing");
    const pedestrian = /path_pedestrian/.test(id);
    // At street level the ground is drawn as flat polygons instead (streetGround.ts): a line many metres
    // wide is placed metres off at eye level, and moved as you walked (owner, Knickerbocker Av, 2026-11-30).
    setLayout(map, id, "visibility", "none", street);
    if (casing) setPaint(map, id, "line-pattern", map.hasImage(CONCRETE) ? CONCRETE : undefined, street);
    setPaint(map, id, "line-color", casing ? STREET_COLORS.sidewalk : pedestrian ? STREET_COLORS.path : STREET_COLORS.asphalt, street);
    setPaint(map, id, "line-width", metresWidth(streetWidthExpression(casing)), street);
    setPaint(map, id, "line-dasharray", undefined, street);
    if (/^bridge_/.test(id)) setPaint(map, id, "line-opacity", ["case", RAISED_BRIDGE, 0, 1], street);
  }
}
