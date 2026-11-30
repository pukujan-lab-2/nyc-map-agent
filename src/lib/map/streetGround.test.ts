import { describe, expect, it } from "vitest";
import { GroundPlan, groundForTile, type GroundFeature, type GroundPiece } from "./streetGround";

/**
 * Street-level ground (owner, Knickerbocker Av, 2026-11-30): the sidewalk came and went under the
 * asphalt as tiles loaded and the camera moved. The ground is now made per tile, once, and kept.
 */
const LAT = 40.7035, LNG = -73.9267, KX = 111_320 * Math.cos((LAT * Math.PI) / 180);
/** A street `len` metres long, east from (east, north) metres off the origin. */
const street = (cls: string, east = 0, north = 0, len = 100, extra: Partial<GroundFeature> = {}): GroundFeature => ({
  cls, lines: [[[LNG + east / KX, LAT + north / 111_320], [LNG + (east + len) / KX, LAT + north / 111_320]]], ...extra,
});
/** How wide a piece is across an east-west street, in metres. */
const across = (p: GroundPiece) => (Math.max(...p.ring.map(([, y]) => y)) - Math.min(...p.ring.map(([, y]) => y))) * 111_320;
const widths = (pieces: GroundPiece[]) => Object.fromEntries(pieces.map((p) => [p.kind, Math.round(across(p) * 10) / 10]));

describe("street-level ground", () => {
  it("lays a side street out as sidewalk, curb and road, each at its real width", () => {
    expect(widths(groundForTile([street("minor")]))).toEqual({ sidewalk: 17, curb: 11.6, road: 11 });
    expect(widths(groundForTile([street("minor", 0, 0, 100, { oneway: 1 })]))).toEqual({ sidewalk: 15, curb: 9.6, road: 9 });
    expect(widths(groundForTile([street("path")]))).toEqual({ path: 0.8 });
  });

  it("leaves out tunnels, decks lifted off the street, and anything that is not a road or path", () => {
    expect(groundForTile([street("minor", 0, 0, 100, { brunnel: "tunnel" })])).toEqual([]);
    expect(groundForTile([street("motorway", 0, 0, 100, { brunnel: "bridge" })])).toEqual([]);
    expect(groundForTile([street("minor", 0, 0, 100, { brunnel: "bridge", layer: 2 })])).toEqual([]);
    expect(groundForTile([street("rail"), street("ferry")])).toEqual([]);
    expect(groundForTile([street("minor", 0, 0, 100, { brunnel: "bridge", layer: 1 })])).toHaveLength(3);
  });

  it("closes the corner where a street bends", () => {
    const bend: GroundFeature = { cls: "minor", lines: [[[LNG, LAT], [LNG + 50 / KX, LAT], [LNG + 50 / KX, LAT + 50 / 111_320]]] };
    const roads = groundForTile([bend]).filter((p) => p.kind === "road");
    // Each strip runs on half its width past the bend, so the outer corner is covered.
    const east = Math.max(...roads[0].ring.map(([x]) => x));
    expect((east - LNG) * KX).toBeCloseTo(50 + 5.5, 1);
  });

  it("never changes a block's ground when a neighbouring tile loads", () => {
    const plan = new GroundPlan();
    plan.add("16/19311/24643", [street("minor"), street("secondary", 0, 60)]);
    const before = JSON.stringify(plan.forTile("16/19311/24643"));
    // The neighbour carries the same street on across the tile edge, and a crossing street.
    expect(plan.add("16/19312/24643", [street("minor", 90), street("tertiary", 120, -40, 200)])).toBe(true);
    // A second copy of a tile that is already made (a slice, or a reload) changes nothing either.
    expect(plan.add("16/19311/24643", [street("motorway")])).toBe(false);
    expect(JSON.stringify(plan.forTile("16/19311/24643"))).toBe(before);
    expect(plan.geojson().features).toHaveLength(6 + 6);
  });

  it("lets go only of tiles far from the walker", () => {
    const plan = new GroundPlan();
    plan.add("near", [street("minor")], [LNG, LAT]);
    plan.add("far", [street("minor")], [LNG + 0.1, LAT]);
    expect(plan.prune(LNG, LAT, 3)).toBe(1);
    expect(plan.has("near")).toBe(true);
    expect(plan.has("far")).toBe(false);
  });
});
