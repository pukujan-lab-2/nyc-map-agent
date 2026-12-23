import { afterEach, describe, expect, it } from "vitest";
import { CEL_KERB_H, KERB_SETBACK_M, OPEN_GAP_M, ROOM_AHEAD_M, WALL_GAP_M, backOff, clearStep, roomAhead, setPropPosts, onCelRoad, outOfWalls, setCelGround, toKerb, toSidewalk } from "./celWalls";

const at = { lng: -73.9, lat: 40.7 };
const kx = 111_320 * Math.cos((40.7 * Math.PI) / 180);
const ll = (x: number, y: number) => ({ lon: at.lng + x / kx, lat: at.lat + y / 111_320 });
const xy = (p: { lon: number; lat: number }) => [(p.lon - at.lng) * kx, (p.lat - at.lat) * 111_320];

describe("cel walls", () => {
  afterEach(() => {
    setPropPosts("test", []);
    setCelGround(null);
  });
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

  it("measures the room ahead to the first wall or post, and backs a camera off one at arm's length", () => {
    // The building's south wall is at y = 10; a 0.4 m post stands at (30, 7).
    setCelGround({ at, rings: [[[0, 10], [10, 10], [10, 20], [0, 20]], [[29.8, 6.8], [30.2, 6.8], [30.2, 7.2], [29.8, 7.2]]], segs: [{ a: [-100, 0], b: [100, 0], hw: 6, sw: 4 }] });
    expect(roomAhead(ll(5, 8), 0)).toBeCloseTo(2, 3); // facing north, the wall 2 m off
    expect(roomAhead(ll(5, 8), 180)).toBe(12); // facing south, the open street
    // Facing the wall from 1 m: backed off south until 3 m are clear.
    const p = xy(backOff(ll(5, 9), 0));
    expect(p[0]).toBeCloseTo(5, 3);
    expect(10 - p[1]).toBeGreaterThanOrEqual(ROOM_AHEAD_M - 0.01);
    // Facing the post from 1 m (looking east along the sidewalk): moved until it has the room, not left behind it.
    const qp = backOff(ll(28.8, 7), 90);
    expect(roomAhead(qp, 90)).toBeGreaterThanOrEqual(ROOM_AHEAD_M - 0.01);
    // With room already (the wall 8 m ahead), it stays.
    expect(xy(backOff(ll(5, 2), 0))[1]).toBeCloseTo(2, 3);
  });

  it("keeps clear of a sign pole a prop layer registers, and of a trunk at the edge of the view", () => {
    ground();
    // A corner sign pole 2 m straight ahead (east) along the sidewalk.
    const pole = ll(22, 7);
    setPropPosts("test", [[pole.lon, pole.lat]]);
    expect(roomAhead(ll(20, 7), 90)).toBeCloseTo(1.8, 1);
    expect(roomAhead(backOff(ll(20, 7), 90), 90)).toBeGreaterThanOrEqual(ROOM_AHEAD_M - 0.01);
    // A trunk 1.5 m ahead and 0.7 m to the left: outside 10° of the view, inside 20°.
    setPropPosts("test", []);
    const trunk = ll(41.5, 7.7);
    setPropPosts("test", [[trunk.lon, trunk.lat]]);
    const q = xy(backOff(ll(40, 7), 90));
    expect(q[0]).toBeLessThan(40);
  });

  it("steps aside from a trunk dead ahead, even one past the 6 m of room", () => {
    ground();
    // Looking east along the sidewalk (y = 8) with a trunk 7 m ahead on the line of view.
    const t = ll(27, 8);
    setPropPosts("test", [[t.lon, t.lat]]);
    const q = xy(backOff(ll(20, 8), 90));
    // Either beside it or far enough back that it is small in the picture.
    const ahead = 27 - q[0], off = Math.abs(q[1] - 8);
    expect(ahead > 10 || (Math.atan2(off, ahead) * 180) / Math.PI > 12).toBe(true);
  });

  it("steps out of a row of street trees instead of giving up (Knickerbocker & Willoughby, 307)", () => {
    ground();
    // Trees every 7 m along y = 7.5, the eye 0.5 m beside the row, looking down it: every spot within
    // a few metres has some trunk ahead, so the rule must weigh how near and how central each one is.
    setPropPosts("test", [26, 33, 40, 47, 54].map((x) => { const t = ll(x, 7.5); return [t.lon, t.lat] as [number, number]; }));
    const q = xy(backOff(ll(20, 8), 90));
    expect(Math.hypot(q[0] - 20, q[1] - 8)).toBeGreaterThan(0.9);
    expect(Math.hypot(q[0] - 20, q[1] - 8)).toBeLessThan(6);
    // Every trunk in front is now either off to the side or far down the row.
    for (const x of [26, 33, 40]) {
      const ahead = x - q[0], off = Math.abs(q[1] - 7.5);
      expect(ahead < 0 || ahead > 8 || (Math.atan2(off, ahead) * 180) / Math.PI > 12).toBe(true);
    }
  });

  it("steps away from a post 2 m out and 26 degrees off centre (Times Square, 200)", () => {
    ground();
    const t = ll(21.8, 8.9);
    setPropPosts("test", [[t.lon, t.lat]]);
    const q = xy(backOff(ll(20, 8), 90));
    const ahead = 21.8 - q[0], off = Math.abs(q[1] - 8.9);
    expect(ahead < 0 || ahead > 4 || (Math.atan2(off, ahead) * 180) / Math.PI > 30).toBe(true);
  });

  it("does not open right behind a bench (Whitney Av, 135)", () => {
    ground();
    // A bench 1.9 m long across the view, 0.7 m ahead and starting 0.6 m to the left: every room-ahead
    // ray passes beside it.
    setCelGround({ at, rings: [[[20.7, 10.5], [21.3, 10.5], [21.3, 8.6], [20.7, 8.6]]], segs: [{ a: [-100, 0], b: [100, 0], hw: 6, sw: 4 }] });
    expect(roomAhead(ll(20, 8), 90)).toBe(12);
    const q = xy(backOff(ll(20, 8), 90));
    expect(Math.hypot(q[0] - 20, q[1] - 8)).toBeGreaterThan(0.9);
  });

  it("steps aside from a trunk 4 m out and 15 degrees off centre, which the room-ahead rays miss", () => {
    ground();
    // Knickerbocker & Willoughby facing 307: a 0.5 m trunk 4.2 m ahead and 1.1 m to the left.
    const t = ll(24.2, 9.1);
    setPropPosts("test", [[t.lon, t.lat]]);
    expect(roomAhead(ll(20, 8), 90)).toBe(12);
    const q = xy(backOff(ll(20, 8), 90));
    const ahead = 24.2 - q[0], off = Math.abs(q[1] - 9.1);
    expect((Math.atan2(off, ahead) * 180) / Math.PI).toBeGreaterThan(18);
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

  it("keeps a pole planted when re-snapped after registering its own post box", () => {
    ground();
    const raw = ll(30, 4);
    const [lng, lat] = toKerb(raw.lon, raw.lat);
    setPropPosts("furniture", [[lng, lat]]);
    const [lng2, lat2] = toKerb(raw.lon, raw.lat);
    expect(lng2).toBeCloseTo(lng, 6);
    expect(lat2).toBeCloseTo(lat, 6);
    // Walkers still step clear of the registered post.
    const moved = xy(outOfWalls({ lon: lng, lat }));
    expect(Math.hypot(moved[0] - xy({ lon: lng, lat })[0], moved[1] - xy({ lon: lng, lat })[1])).toBeGreaterThan(0.5);
  });
});
