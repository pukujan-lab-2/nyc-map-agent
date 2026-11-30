import { describe, expect, it } from "vitest";
import { applyStreetPalette, M_PER_PX_Z0, streetWidth } from "./basemap";

/**
 * Street-level road widths (owner, 2026-11-29: "the streets are still super
 * small and the sidewalks way too big"). Reference streets are the city's own
 * numbers: kerb-to-kerb roadway from the street centreline (CSCL) and the
 * mapped right-of-way, building line to building line (Digital City Map).
 */
const FT = 0.3048;
const REAL = {
  broadwayElmhurst: { cls: "secondary", oneway: 0, road: 50 * FT, row: 80 * FT },
  east60thStreet: { cls: "secondary", oneway: 1, road: 35 * FT, row: 60 * FT },
  eighthAvenue: { cls: "secondary", oneway: 1, road: 68 * FT, row: 100 * FT },
  east57thStreet: { cls: "primary", oneway: 0, road: 60 * FT, row: 100 * FT },
  donganAvenue: { cls: "minor", oneway: 1, road: 30 * FT, row: 60 * FT },
  queensSideStreet: { cls: "minor", oneway: 1, road: 30 * FT, row: 50 * FT },
  whitneyAvenue: { cls: "minor", oneway: 0, road: 36 * FT, row: 60 * FT },
};
/** One tile class, very different streets: their width has to land between them. */
const MIXED = new Set(["east60thStreet", "eighthAvenue"]);

type Expr = unknown;
/** Just enough of MapLibre's expression language to read back the widths applyStreetPalette sets. */
function evaluate(e: Expr, props: Record<string, unknown>, zoom: number): unknown {
  if (!Array.isArray(e)) return e;
  const [op, ...a] = e as [string, ...Expr[]];
  const ev = (x: Expr) => evaluate(x, props, zoom);
  switch (op) {
    case "zoom": return zoom;
    case "get": return props[a[0] as string];
    case "to-number": { const v = ev(a[0]); return v == null ? ev(a[1]) : Number(v); }
    case "abs": return Math.abs(ev(a[0]) as number);
    case "==": return ev(a[0]) === ev(a[1]);
    case "*": return (ev(a[0]) as number) * (ev(a[1]) as number);
    case "case": { for (let i = 0; i + 1 < a.length; i += 2) if (ev(a[i])) return ev(a[i + 1]); return ev(a[a.length - 1]); }
    case "match": {
      const v = ev(a[0]);
      for (let i = 1; i + 1 < a.length; i += 2) if (a[i] === v) return ev(a[i + 1]);
      return ev(a[a.length - 1]);
    }
    case "interpolate": {
      const base = (a[0] as [string, number])[1];
      const [z0, v0, z1, v1] = [a[2], ev(a[3]), a[4], ev(a[5])] as number[];
      const t = (base ** (zoom - z0) - 1) / (base ** (z1 - z0) - 1);
      return v0 + (v1 - v0) * t;
    }
    default: throw new Error(`unhandled expression ${op}`);
  }
}

/** A stand-in map with the Liberty road layers, recording the paint applyStreetPalette sets. */
function paintedWidths(): (layer: string, props: Record<string, unknown>, zoom?: number) => number {
  const ids = ["road_minor", "road_minor_casing", "road_secondary_tertiary", "road_secondary_tertiary_casing", "road_trunk_primary", "road_motorway", "road_link", "road_path_pedestrian"];
  const paint = new Map<string, unknown>();
  const map = {
    getStyle: () => ({ layers: ids.map((id) => ({ id, type: "line" })) }),
    getLayer: (id: string) => ids.includes(id),
    getPaintProperty: () => null,
    setPaintProperty: (id: string, prop: string, value: unknown) => paint.set(`${id}|${prop}`, value),
    getLayoutProperty: () => undefined,
    setLayoutProperty: () => {},
    hasImage: () => false,
  };
  applyStreetPalette(map as never, true);
  return (layer, props, zoom = 22.5) => {
    const px = evaluate(paint.get(`${layer}|line-width`), props, zoom) as number;
    return (px * M_PER_PX_Z0) / 2 ** zoom;
  };
}

describe("street-level road widths", () => {
  it("converts metres with MapLibre's 512 px world, so streets are not drawn at half width", () => {
    const equator = 40_075_016.686 / 512;
    expect(M_PER_PX_Z0).toBeCloseTo(equator * Math.cos((40.7 * Math.PI) / 180), 0);
    expect(M_PER_PX_Z0).toBeGreaterThan(59_000);
    expect(M_PER_PX_Z0).toBeLessThan(59_700);
  });

  it("gives each reference street its real roadway within 10%", () => {
    for (const [name, s] of Object.entries(REAL)) {
      if (MIXED.has(name)) continue;
      const road = streetWidth(s.cls, s.oneway).road;
      expect(Math.abs(road - s.road) / s.road, `${name}: ${road} m drawn, ${s.road.toFixed(1)} m real`).toBeLessThan(0.1);
    }
  });

  it("puts a class that mixes crosstown streets and avenues between them", () => {
    const road = streetWidth("secondary", 1).road;
    expect(road).toBeGreaterThan(REAL.east60thStreet.road);
    expect(road).toBeLessThan(REAL.eighthAvenue.road);
  });

  it("never paves past the building line: roadway plus both sidewalks fits the right-of-way", () => {
    for (const [name, s] of Object.entries(REAL)) {
      const w = streetWidth(s.cls, s.oneway);
      expect(w.road + 2 * w.sidewalk, name).toBeLessThanOrEqual(s.row + 0.01);
    }
  });

  it("keeps the asphalt wider than both sidewalks together on every street with a sidewalk", () => {
    for (const cls of ["trunk", "primary", "secondary", "tertiary", "minor"]) {
      for (const oneway of [0, 1]) {
        const w = streetWidth(cls, oneway);
        expect(w.road, `${cls} oneway=${oneway}`).toBeGreaterThan(2 * w.sidewalk);
      }
    }
  });

  it("halves a one-way motorway (one carriageway of a divided highway) and gives ramps one lane", () => {
    expect(streetWidth("motorway", 1).road).toBe(streetWidth("motorway", 0).road / 2);
    expect(streetWidth("motorway", -1).road).toBe(streetWidth("motorway", 1).road);
    expect(streetWidth("primary", 1, 1).road).toBe(6);
    expect(streetWidth("unknown-class").road).toBe(streetWidth("minor").road);
  });

  it("paints the map with the same widths, in ground metres at any zoom", () => {
    const metres = paintedWidths();
    for (const zoom of [17, 20, 22.76]) {
      expect(metres("road_minor", { class: "minor", oneway: 1 }, zoom)).toBeCloseTo(9, 5);
    }
    expect(metres("road_secondary_tertiary", { class: "secondary", oneway: 0 })).toBeCloseTo(15, 5);
    expect(metres("road_secondary_tertiary_casing", { class: "secondary", oneway: 0 })).toBeCloseTo(24, 5);
    expect(metres("road_secondary_tertiary", { class: "secondary", oneway: 1 })).toBeCloseTo(14, 5);
    expect(metres("road_secondary_tertiary", { class: "tertiary", oneway: 0 })).toBeCloseTo(12, 5);
    expect(metres("road_trunk_primary", { class: "primary", oneway: 1 })).toBeCloseTo(15, 5);
    expect(metres("road_minor_casing", { class: "minor", oneway: 0 })).toBeCloseTo(17, 5);
    expect(metres("road_motorway", { class: "motorway", oneway: 1 })).toBeCloseTo(12, 5);
    expect(metres("road_link", { class: "motorway", ramp: 1, oneway: 1 })).toBeCloseTo(6, 5);
    expect(metres("road_path_pedestrian", { class: "path" })).toBeCloseTo(0.8, 5); // a slim footway line, not a band
  });

  it("hides the road lines at street level, where the ground is drawn as polygons, and gives them back on leaving", () => {
    // Owner, Knickerbocker Av, 2026-11-30: metres-wide lines landed metres off at eye level (streetGround.ts).
    const visibility = new Map<string, unknown>([["road_minor_casing", "none"], ["road_minor", "visible"], ["road_path_pedestrian", "visible"]]);
    const map = {
      getStyle: () => ({ layers: [...visibility.keys()].map((id) => ({ id, type: "line" })) }),
      getLayer: (id: string) => visibility.has(id),
      getPaintProperty: () => null,
      setPaintProperty: () => {},
      getLayoutProperty: (id: string) => visibility.get(id),
      setLayoutProperty: (id: string, _prop: string, value: unknown) => visibility.set(id, value),
      hasImage: () => false,
    };
    applyStreetPalette(map as never, true);
    expect([...visibility.values()]).toEqual(["none", "none", "none"]);
    applyStreetPalette(map as never, true); // the theme effect re-applies it mid-walk
    applyStreetPalette(map as never, false);
    expect(visibility.get("road_minor_casing")).toBe("none");
    expect(visibility.get("road_minor")).toBe("visible");
    expect(visibility.get("road_path_pedestrian")).toBe("visible");
  });
});
