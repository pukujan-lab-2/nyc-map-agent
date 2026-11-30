import { afterEach, describe, expect, it } from "vitest";
import { WALL_GAP_M, clearStep, outOfWalls, setCelGround, toSidewalk } from "./celWalls";

const at = { lng: -73.9, lat: 40.7 };
const kx = 111_320 * Math.cos((40.7 * Math.PI) / 180);
const ll = (x: number, y: number) => ({ lon: at.lng + x / kx, lat: at.lat + y / 111_320 });
const xy = (p: { lon: number; lat: number }) => [(p.lon - at.lng) * kx, (p.lat - at.lat) * 111_320];

describe("cel walls", () => {
  afterEach(() => setCelGround(null));
  // A building from x 0..10, y 10..20, north of a street along y = 0 (12 m road, 4 m sidewalks).
  const ground = () =>
    setCelGround({ at, rings: [[[0, 10], [10, 10], [10, 20], [0, 20]]], segs: [{ a: [-100, 0], b: [100, 0], hw: 6, sw: 4 }] });

  it("stops a step into a wall, and slides along it", () => {
    ground();
    // Straight at the wall: stays put.
    const stay = clearStep(ll(5, 9), ll(5, 9.8));
    expect(xy(stay)[1]).toBeCloseTo(9, 3);
    // Diagonally at it: keeps the sideways part.
    const slide = clearStep(ll(5, 9), ll(5.5, 9.8));
    expect(xy(slide)[0]).toBeCloseTo(5.5, 3);
    expect(xy(slide)[1]).toBeCloseTo(9, 3);
    // Clear steps go through untouched.
    expect(xy(clearStep(ll(5, 5), ll(5, 6)))[1]).toBeCloseTo(6, 3);
  });

  it("lets someone who starts inside walk out", () => {
    ground();
    expect(xy(clearStep(ll(5, 15), ll(5, 14)))[1]).toBeCloseTo(14, 3);
  });

  it("moves a camera on a route out of a building, past the wall gap", () => {
    ground();
    const out = xy(outOfWalls(ll(5, 10.5)));
    expect(out[1]).toBeLessThan(10 - WALL_GAP_M);
  });

  it("opens Street view on the sidewalk, not in the road", () => {
    ground();
    const p = xy(toSidewalk(ll(20, 2)));
    expect(p[1]).toBeCloseTo(8, 1); // 6 m half road + half the 4 m sidewalk
    // Already on the sidewalk: stays.
    expect(xy(toSidewalk(ll(20, 7)))[1]).toBeCloseTo(7, 3);
  });
});
