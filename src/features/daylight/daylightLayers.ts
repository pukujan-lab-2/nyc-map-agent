import type { Map as MapLibreMap } from "maplibre-gl";
import { getAmbient, subscribeAmbient } from "@/lib/ambient";
import { SOURCE_IDS } from "@/lib/map/style";
import { getThemeChoice, subscribeTheme } from "@/lib/theme";
import { categoryOf, css, effectiveLighting, mix, NIGHT, parseColor, shade, skyColors, sunFor, type Rgba, type Sun } from "./palette";

/**
 * Time-of-day lighting: recolours the basemap (fill, line, extrusion, labels),
 * sets MapLibre 5 light + sky/fog, and adds a warm streetlight wash on roads at
 * night. Eco mode skips the glow.
 */
const COLOR_PROPS: Record<string, string[]> = {
  background: ["background-color"],
  fill: ["fill-color"],
  line: ["line-color"],
  "fill-extrusion": ["fill-extrusion-color"],
  symbol: ["text-color", "text-halo-color"],
};
const GLOW_LAYER = "daylight-streetlights";

type Saved = { base: unknown; written: string | null };

export function mount(map: MapLibreMap): () => void {
  const own = new Set<string>(Object.values(SOURCE_IDS));
  const saved = new Map<string, Saved>();
  let lastKey = "";

  const recolor = (sun: Sun) => {
    const { weather } = getAmbient();
    for (const layer of map.getStyle().layers ?? []) {
      const source = (layer as { source?: string }).source;
      // Our data layers, other features' overlays and the glow keep their own colours.
      if (layer.id === GLOW_LAYER || (source && own.has(source)) || /^(hazards|restrooms|weather|traffic|parking|transit)/.test(layer.id)) continue;
      // Colour props are read from a table, so their names are plain strings to the setter types.
      for (const prop of COLOR_PROPS[layer.type] ?? []) {
        const key = `${layer.id}|${prop}`;
        const current = map.getPaintProperty(layer.id, prop as never);
        let entry = saved.get(key);
        // Someone else (the street palette) changed it since we wrote: new base.
        if (!entry || (typeof current === "string" ? current : JSON.stringify(current)) !== entry.written) {
          entry = { base: current, written: null };
          saved.set(key, entry);
        }
        const cat = categoryOf(layer.id, layer.type, prop);
        let next: string | null = null;
        if (typeof entry.base === "string") {
          const day = parseColor(entry.base);
          if (day) next = css(shade(day, cat, sun, weather));
        } else if ((cat === "text" || cat === "halo") && sun.night > 0.5) {
          next = css(NIGHT[cat]);
        }
        const value = next ?? entry.base;
        if (value === undefined) continue;
        // Colour props come from a table, so their names are plain strings to the typed setter.
        map.setPaintProperty(layer.id, prop as never, value as never);
        entry.written = typeof value === "string" ? value : JSON.stringify(value);
      }
    }
  };

  // Raster fallback basemap: no colours to recolour, so dim it instead.
  const raster = (sun: Sun) => {
    const { weather } = getAmbient();
    const grey = weather === "clear" ? 0 : 0.25;
    for (const layer of map.getStyle().layers ?? []) {
      if (layer.type !== "raster") continue;
      map.setPaintProperty(layer.id, "raster-brightness-max", 1 - 0.72 * sun.night);
      map.setPaintProperty(layer.id, "raster-saturation", -Math.min(1, 0.4 * sun.night + grey));
      map.setPaintProperty(layer.id, "raster-contrast", -0.1 * sun.night);
    }
  };

  const atmosphere = (sun: Sun) => {
    const { weather, walking } = getAmbient();
    const { sky, horizon } = skyColors(sun, weather);
    const fog = weather === "fog";
    map.setSky({
      "sky-color": css(sky),
      "horizon-color": css(horizon),
      "fog-color": css(horizon),
      "fog-ground-blend": fog ? (walking ? 0.25 : 0.1) : walking ? 0.9 : 0.5,
      "horizon-fog-blend": fog ? 0.95 : walking ? 0.2 : 0.5,
      "sky-horizon-blend": fog ? 0.95 : 0.6,
      "atmosphere-blend": 0,
    });
    const soft = weather === "clear" ? 1 : weather === "fog" ? 0.45 : 0.6;
    const dusk = 1 - Math.abs(2 * sun.night - 1);
    const warm = parseColor("#ffb27a")!;
    const moon = parseColor("#8fa6ff")!;
    const white: Rgba = [255, 255, 255, 1];
    const color = sun.night < 0.5 ? mix(white, warm, dusk) : mix(warm, moon, sun.night * 2 - 1);
    map.setLight({
      anchor: "map",
      color: css(color),
      intensity: (0.5 - 0.3 * sun.night) * soft,
      position: [1.5, sun.azimuthDeg, Math.min(80, Math.max(10, 90 - sun.altitudeDeg))],
    });
  };

  const streetlights = (sun: Sun) => {
    const { eco } = getAmbient();
    const on = sun.night > 0.3 && !eco;
    if (!map.getLayer(GLOW_LAYER)) {
      const roads = (map.getStyle().layers ?? []).find(
        (l) => (l as { "source-layer"?: string })["source-layer"] === "transportation",
      ) as { source?: string } | undefined;
      if (!roads?.source) return;
      const firstSymbol = (map.getStyle().layers ?? []).find((l) => l.type === "symbol")?.id;
      map.addLayer(
        {
          id: GLOW_LAYER,
          type: "line",
          source: roads.source,
          "source-layer": "transportation",
          minzoom: 13,
          filter: ["in", ["get", "class"], ["literal", ["primary", "secondary", "tertiary", "minor", "trunk"]]],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": "#ffc46b",
            "line-width": ["interpolate", ["exponential", 2], ["zoom"], 13, 3, 18, 60, 22, 400],
            "line-blur": ["interpolate", ["exponential", 2], ["zoom"], 13, 3, 18, 50, 22, 330],
            "line-opacity": 0,
          },
        },
        firstSymbol,
      );
    }
    map.setPaintProperty(GLOW_LAYER, "line-opacity", on ? 0.28 * Math.min(1, (sun.night - 0.3) / 0.5) : 0);
    map.setLayoutProperty(GLOW_LAYER, "visibility", on ? "visible" : "none");
  };

  const apply = (force = false) => {
    const a = getAmbient();
    const lighting = effectiveLighting(a.lighting, getThemeChoice());
    const sun = sunFor(new Date(), lighting);
    const key = `${sun.night.toFixed(2)}|${a.weather}|${a.walking}|${a.eco}|${lighting}`;
    if (!force && key === lastKey) return;
    lastKey = key;
    recolor(sun);
    raster(sun);
    atmosphere(sun);
    streetlights(sun);
  };

  apply(true);
  const unsub = subscribeAmbient(() => apply(true));
  const unsubTheme = subscribeTheme(() => apply(true));
  const timer = window.setInterval(() => apply(), 5_000);
  const onStyle = () => apply(true);
  map.on("style.load", onStyle);
  return () => {
    unsub();
    unsubTheme();
    window.clearInterval(timer);
    map.off("style.load", onStyle);
    if (map.getLayer(GLOW_LAYER)) map.removeLayer(GLOW_LAYER);
  };
}
