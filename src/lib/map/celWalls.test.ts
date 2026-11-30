import { afterEach, describe, expect, it } from "vitest";
import { CEL_KERB_H, KERB_SETBACK_M, OPEN_GAP_M, WALL_GAP_M, clearStep, onCelRoad, outOfWalls, setCelGround, toKerb, toSidewalk } from "./celWalls";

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

  it("opens Street view clear of a bench, with more room than a walking step needs", () => {
    // A bench, 1.9 m by 0.6 m, on the sidewalk at y = 8, and a camera opening on top of it.
    setCelGround({ at, rings: [[[19, 7.7], [21, 7.7], [21, 8.3], [19, 8.3]]], segs: [{ a: [-100, 0], b: [100, 0], hw: 6, sw: 4 }] });
    const p = xy(outOfWalls(ll(20, 8.1), OPEN_GAP_M));
    expect(Math.abs(p[1] - 8)).toBeGreaterThanOrEqual(0.3 + OPEN_GAP_M - 0.01);
  });

  it("gets out of a building whose nearest wall backs onto a neighbour, through another wall", () => {
    // Two buildings side by side; the camera stands in the left one, nearest the wall they share.
    setCelGround({ at, rings: [[[0, 10], [10, 10], [10, 30], [0, 30]], [[10, 10], [20, 10], [20, 30], [10, 30]]], segs: [] });
    const p = xy(outOfWalls(ll(9, 20)));
    const inside = (q: number[], x0: number, x1: number) => q[0] > x0 && q[0] < x1 && q[1] > 10 && q[1] < 30;
    expect(inside(p, 0, 10) || inside(p, 10, 20)).toBe(false);
  });

  it("steps out onto the street rather than into a gap between buildings", () => {
    // A building north of the street, with a 3 m gap behind it and another building past that. The camera
    // stands nearer the back wall, but the way out is the front, onto the sidewalk.
    setCelGround({ at, rings: [[[0, 10], [20, 10], [20, 22], [0, 22]], [[0, 25], [20, 25], [20, 40], [0, 40]]], segs: [{ a: [-100, 0], b: [100, 0], hw: 6, sw: 4 }] });
    const p = xy(outOfWalls(ll(10, 20.5)));
    expect(p[1]).toBeLessThan(10);
  });

  it("opens Street view on the sidewalk, not in the road", () => {
    ground();
    const p = xy(toSidewalk(ll(20, 2)));
    expect(p[1]).toBeCloseTo(8, 1); // 6 m half road + half the 4 m sidewalk
    // Already on the sidewalk: stays.
    expect(xy(toSidewalk(ll(20, 7)))[1]).toBeCloseTo(7, 3);
  });

  it("stands a subway stairway wholly on the sidewalk", () => {
    ground();
    // An entrance point 4 m off the centreline, in the cartoon roadway: it moves 1.6 m behind the kerb.
    const [lng, lat] = toKerb(ll(20, 4).lon, ll(20, 4).lat, 1.6);
    expect(xy({ lon: lng, lat })[1]).toBeCloseTo(6 + 1.6, 1);
    expect(CEL_KERB_H).toBeCloseTo(0.15);
  });

  it("never leaves a pole, sign, bus stop or hydrant standing on the road", () => {
    ground();
    // Today's layers placed these against the old, narrower road lines: some land in the cartoon roadway.
    const props = [ll(30, 0.5), ll(31, -2), ll(32, 5.9), ll(-40, -5.5), ll(12, 3), ll(50, 7.5)];
    for (const p of props) {
      const [lng, lat] = toKerb(p.lon, p.lat);
      expect(onCelRoad(lng, lat)).toBe(false);
      const y = xy({ lon: lng, lat })[1];
      expect(Math.abs(y)).toBeGreaterThanOrEqual(6 + KERB_SETBACK_M - 0.01);
    }
    // One already on the sidewalk stays where it is.
    expect(xy({ lon: toKerb(ll(50, 7.5).lon, ll(50, 7.5).lat)[0], lat: toKerb(ll(50, 7.5).lon, ll(50, 7.5).lat)[1] })[1]).toBeCloseTo(7.5, 3);
  });
});
