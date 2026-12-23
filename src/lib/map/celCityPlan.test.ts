import { describe, expect, it } from "vitest";
import { CEL_PILOT, celBudgetFor, celLocal, celStyle, straighten, clipToCircle, fillet, splitAtCrossings, frontKind, anchorNear, inCelCoverage, onTileBorder, planBase, planDetail, planStreets, splitFronts, type Pt } from "./celCityPlan";
import { startTierFor } from "./three/celCity";

const M = 111_320, KX = M * Math.cos((CEL_PILOT.lat * Math.PI) / 180);
/** A lng/lat point `x` m east and `y` m north of the pilot block. */
const sub2 = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const ll = (x: number, y: number): Pt => [CEL_PILOT.lng + x / KX, CEL_PILOT.lat + y / M];
const box = (x0: number, y0: number, x1: number, y1: number): Pt[] => [ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1), ll(x0, y0)];

describe("cel city plan", () => {
  it("draws anywhere in a box round the five boroughs", () => {
    expect(inCelCoverage(CEL_PILOT.lng, CEL_PILOT.lat)).toBe(true);
    expect(inCelCoverage(-73.92539, 40.70281)).toBe(true); // Knickerbocker Av at Starr St
    expect(inCelCoverage(-73.9855, 40.758)).toBe(true); // Times Square
    expect(inCelCoverage(-73.634, 40.726)).toBe(false); // Garden City, Long Island
  });

  it("plans round a grid point that moves in steps as the walker does", () => {
    const a = anchorNear(...ll(0, 0)), b = anchorNear(...ll(30, 20));
    expect(a).toEqual(b);
    const far = anchorNear(...ll(250, 0));
    expect(Math.round(celLocal(far.lng, far.lat, a)[0])).toBe(200);
  });

  it("picks a style from the tiles' facade class and height", () => {
    expect(celStyle("brownstone", 12)).toBe("brownstone");
    expect(celStyle("rowhouse", 9)).toBe("rowhouse");
    expect(celStyle("walkup", 18)).toBe("walkup");
    expect(celStyle("walkup", 40)).toBe("tower");
    expect(celStyle("glass", 20)).toBe("tower");
    expect(celStyle("modern", 15)).toBe("modern");
  });

  it("knows a tile's cut edge from a wall", () => {
    // x = 19319 at z16 is a tile border; a wall a few metres off it is not.
    const border = (19319 / 2 ** 16) * 360 - 180;
    expect(onTileBorder([border, 40.74], [border, 40.741])).toBe(true);
    expect(onTileBorder([border + 0.00005, 40.74], [border + 0.00005, 40.741])).toBe(false);
    expect(onTileBorder([-73.88, 40.74], [-73.879, 40.741])).toBe(false);
  });

  it("clips a street to the zone's circle", () => {
    const parts = clipToCircle([[-500, 0], [500, 0]], 100);
    expect(parts).toHaveLength(1);
    expect(parts[0][0][0]).toBeCloseTo(-100, 5);
    expect(parts[0][1][0]).toBeCloseTo(100, 5);
    expect(clipToCircle([[-500, 200], [500, 200]], 100)).toHaveLength(0);
  });

  it("rounds a right-angle corner with an arc tangent to both kerbs", () => {
    const f = fillet([0, 0], { dir: [1, 0], hw: 5, cls: "minor", room: 50 }, { dir: [0, 1], hw: 5, cls: "minor", room: 50 }, 4)!;
    // The kerbs meet at (5, 5); the arc's ends sit 4 m along each, and its centre 4 m from both.
    expect(f.patch[0][0]).toBeCloseTo(5);
    expect(f.patch[0][1]).toBeCloseTo(5);
    expect(f.arc[0]).toEqual([expect.closeTo(9), expect.closeTo(5)]);
    expect(f.arc[f.arc.length - 1]).toEqual([expect.closeTo(5), expect.closeTo(9)]);
    expect(f.centre).toEqual([expect.closeTo(9), expect.closeTo(9)]);
  });

  it("draws a crossroads as one surface with crosswalks on every leg and kerbs that stop at the corners", () => {
    const st = planStreets([
      { line: [], local: [[-80, 0], [0, 0], [80, 0]], cls: "secondary" },
      { line: [], local: [[0, -80], [0, 0], [0, 80]], cls: "minor" },
    ], 300);
    // Four rounded corners.
    expect(st.roads.length).toBeGreaterThan(8);
    // Zebra bars on all four legs; a double yellow line only on the two-way secondary.
    const bars = st.markings.filter((m) => !m.yellow);
    const legs = new Set(bars.map((m) => `${Math.sign(Math.round(m.pts[0][0]))},${Math.sign(Math.round(m.pts[0][1]))}`));
    expect(bars.length).toBeGreaterThan(20);
    expect(legs.size).toBeGreaterThanOrEqual(4);
    expect(st.markings.some((m) => m.yellow)).toBe(true);
    // No kerb stone lies across the middle of the junction.
    for (const [a, b] of st.kerbs) for (const p of [a, b]) expect(Math.hypot(p[0], p[1])).toBeGreaterThan(5);
    expect(st.paved([0, 0])).toBe(true);
    expect(st.paved([20, 20])).toBe(false);
    // Street lights stand on the sidewalks, facing the road.
    expect(st.lamps.length).toBeGreaterThan(0);
    for (const l of st.lamps) expect(st.paved(l.p)).toBe(false);
  });

  it("finds a crossing the tiles left without a shared vertex, and a side street that stops short", () => {
    const seg = (a: Pt, b: Pt, road: number) => ({ a, b, hw: 5, sw: 3, cls: "minor", road, two: true });
    const out = splitAtCrossings([seg([-50, 0], [50, 0], 0), seg([0, -50], [0, 50], 1), seg([20, 50], [20, 1.2], 2)]);
    const hasPoint = (x: number, y: number) => out.some((s) => [s.a, s.b].some((p) => Math.abs(p[0] - x) < 1e-6 && Math.abs(p[1] - y) < 1e-6));
    expect(hasPoint(0, 0)).toBe(true);
    // The side street ending 1.2 m short is stretched onto the avenue, which is cut there.
    expect(hasPoint(20, 0)).toBe(true);
    const st = planStreets([
      { line: [], local: [[-80, 0], [80, 0]], cls: "secondary" },
      { line: [], local: [[0, -80], [0, 80]], cls: "minor" },
    ], 300);
    expect(st.markings.filter((m) => !m.yellow).length).toBeGreaterThan(20);
  });

  it("puts traffic lights on the corners of an avenue crossing, on the sidewalk, facing it", () => {
    const st = planStreets([
      { line: [], local: [[-80, 0], [80, 0]], cls: "secondary" },
      { line: [], local: [[0, -80], [0, 80]], cls: "minor" },
    ], 300);
    expect(st.lights.length).toBe(2);
    for (const l of st.lights) {
      expect(st.paved(l.p)).toBe(false);
      expect(l.n[0] * -l.p[0] + l.n[1] * -l.p[1]).toBeGreaterThan(0); // facing the crossing
    }
    // Two side streets: no lights.
    expect(planStreets([
      { line: [], local: [[-80, 0], [80, 0]], cls: "minor" },
      { line: [], local: [[0, -80], [0, 80]], cls: "minor" },
    ], 300).lights).toHaveLength(0);
  });

  it("fills a park with paths, a fence, trees and benches, and a playground with play equipment", () => {
    const sq = (x0: number, y0: number, x1: number, y1: number) => [ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1)];
    const base = planBase({
      buildings: [], trees: [],
      roads: [{ line: [ll(-40, 40), ll(40, 40)], cls: "path" }],
      green: [{ kind: "park", rings: [sq(-50, 10, 50, 80)] }, { kind: "playground", rings: [sq(10, 50, 40, 75)] }],
      benches: [ll(-20, 42), ll(-20.6, 42.2)], // one bench the city's data draws as two shapes
    });
    const count = (piece: string) => base.pieces.filter((p) => p.piece === piece).length;
    expect(count("fence")).toBeGreaterThan(50);
    expect(count("tree")).toBeGreaterThan(5);
    expect(count("bench")).toBeGreaterThan(1);
    expect(base.pieces.filter((p) => p.piece === "bench" && Math.hypot(p.p[0] + 20, p.p[1] - 42) < 2.5)).toHaveLength(1);
    expect(count("climber") + count("slide") + count("swing")).toBeGreaterThanOrEqual(2);
    expect(base.markings.filter((m) => m.color !== undefined).length).toBeGreaterThan(0); // the path
    // No tree on the path or in the playground.
    for (const t of base.pieces.filter((p) => p.piece === "tree")) {
      expect(Math.abs(t.p[1] - 40)).toBeGreaterThan(2.5);
      expect(t.p[0] > 10 && t.p[0] < 40 && t.p[1] > 50 && t.p[1] < 75).toBe(false);
    }
  });

  it("aligns sidewalk benches parallel to angled streets and facing the street on both sides", () => {
    const base = planBase({
      buildings: [], trees: [],
      roads: [{ line: [ll(-60, 60), ll(60, -60)], cls: "secondary" }],
      benches: [ll(8, 8), ll(-8, -8)],
    });
    const bs = base.pieces.filter((p) => p.piece === "bench");
    expect(bs).toHaveLength(2);
    const streetDir: [number, number] = [Math.SQRT1_2, -Math.SQRT1_2];
    for (const b of bs) {
      expect(Math.abs(b.t[0] * streetDir[0] + b.t[1] * streetDir[1])).toBeGreaterThan(0.99);
      const toStreet = [-b.p[0], -b.p[1]];
      const d = Math.hypot(toStreet[0], toStreet[1]);
      expect((b.n[0] * toStreet[0] + b.n[1] * toStreet[1]) / d).toBeGreaterThan(0.9);
    }
  });

  it("puts a corner name sign at a crossing, its pole behind the cartoon kerb, with both names on blades", () => {
    const base = planBase({
      buildings: [], trees: [],
      roads: [{ line: [ll(-80, 0), ll(80, 0)], cls: "secondary" }, { line: [ll(0, -80), ll(0, 80)], cls: "minor" }],
      names: [{ name: "Grand Avenue", coords: [ll(-80, 0), ll(80, 0)] }, { name: "Simonson Street", coords: [ll(0, -80), ll(0, 80)] }],
    });
    expect(base.corners).toHaveLength(1);
    const pole = base.corners[0].p;
    // Off every cartoon road: clear of each street's half width.
    for (const sg of base.segs) {
      const d = sub2(sg.b, sg.a), l2 = d[0] * d[0] + d[1] * d[1];
      const t = Math.max(0, Math.min(1, ((pole[0] - sg.a[0]) * d[0] + (pole[1] - sg.a[1]) * d[1]) / l2));
      expect(Math.hypot(pole[0] - sg.a[0] - t * d[0], pole[1] - sg.a[1] - t * d[1])).toBeGreaterThanOrEqual(sg.hw);
    }
    expect(base.pieces.filter((p) => p.piece === "sign_pole")).toHaveLength(1);
    const blades = planDetail(base, [], [10, 10]).signs.filter((s) => s.cat === "street");
    expect(blades.map((b) => b.name).sort()).toEqual(["Grand Av", "Grand Av", "Simonson St", "Simonson St"]);
  });

  it("puts shop fronts along both street walls of a corner shop, not only its main front", () => {
    const box = (x0: number, y0: number, x1: number, y1: number) => [ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1)];
    // A one-storey corner shop north-east of a crossing: its south wall on one street, its west wall on the other.
    const base = planBase({
      buildings: [{ ring: box(10, 10, 40, 30), h: 5.7, facade: "modern", store: 1 }],
      roads: [{ line: [ll(-60, 0), ll(80, 0)], cls: "secondary" }, { line: [ll(0, -60), ll(0, 80)], cls: "minor" }],
      trees: [],
    });
    const fronts = planDetail(base, [], [5, 5]).pieces.filter((p) => p.piece === "shop_frame");
    expect(fronts.some((f) => Math.abs(f.p[1] - 10) < 0.5)).toBe(true); // south wall
    expect(fronts.some((f) => Math.abs(f.p[0] - 10) < 0.5)).toBe(true); // west wall
  });

  it("puts windows on a long building's wall by the walker even when its middle is far away", () => {
    // 420 m long, its middle about 190 m off, its south wall 10 m from the walker at the origin.
    const box = (x0: number, y0: number, x1: number, y1: number) => [ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1)];
    const base = planBase({ buildings: [{ ring: box(-20, 10, 400, 30), h: 9, facade: "modern" }], roads: [{ line: [ll(-60, 0), ll(420, 0)], cls: "secondary" }], trees: [] });
    const wins = planDetail(base, [], [0, 0]).pieces.filter((p) => p.piece === "window" || p.piece === "window_wide");
    expect(wins.some((w) => Math.abs(w.p[1] - 10) < 0.3 && w.p[0] > -20 && w.p[0] < 40)).toBe(true);
  });

  it("paves the sidewalk: joints across it every 1.5 m, a pit round each street tree, none in buildings", () => {
    const sq = (x0: number, y0: number, x1: number, y1: number) => [ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1)];
    const base = planBase({
      buildings: [{ ring: sq(-20, 12, 20, 30), h: 10 }],
      roads: [{ line: [ll(-60, 0), ll(60, 0)], cls: "secondary" }],
      trees: [{ lng: ll(30, 9)[0], lat: ll(30, 9)[1], top: 8 }],
    });
    const joints = base.walkMarks.filter((m) => m.pts.length === 4 && Math.hypot(m.pts[1][0] - m.pts[0][0], m.pts[1][1] - m.pts[0][1]) < 0.1);
    expect(joints.length).toBeGreaterThan(40);
    // Every joint lies across the sidewalk, off the road, and none inside the building north of it.
    for (const j of joints) {
      const mid = [(j.pts[0][0] + j.pts[2][0]) / 2, (j.pts[0][1] + j.pts[2][1]) / 2];
      expect(Math.abs(mid[1])).toBeGreaterThan(4);
      expect(mid[0] > -20 && mid[0] < 20 && mid[1] > 12).toBe(false);
    }
    // One pit, 1.3 m square, round the tree.
    const pits = base.walkMarks.filter((m) => Math.hypot(m.pts[1][0] - m.pts[0][0], m.pts[1][1] - m.pts[0][1]) > 1.2);
    expect(pits).toHaveLength(1);
    const c = pits[0].pts.reduce((a, q) => [a[0] + q[0] / 4, a[1] + q[1] / 4], [0, 0]);
    expect(Math.hypot(c[0] - 30, c[1] - 9)).toBeLessThan(0.1);
  });

  it("puts play equipment on a NYC Parks playground the basemap shows only as a lawn and a court", () => {
    const sq = (x0: number, y0: number, x1: number, y1: number) => [ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1)];
    // Moore Homestead's shape: the city's playground outline holds a court and a lawn; a building backs onto its east side.
    const base = planBase({
      buildings: [{ ring: sq(40, 10, 60, 50), h: 10 }], trees: [], roads: [],
      green: [{ kind: "pitch", rings: [sq(2, 12, 18, 30)] }, { kind: "grass", rings: [sq(2, 35, 18, 48)] }],
      parks: [{ kind: "playground", rings: [sq(0, 10, 40, 50)] }],
    });
    const play = base.pieces.filter((p) => ["climber", "slide", "swing"].includes(p.piece));
    expect(play.length).toBeGreaterThanOrEqual(1);
    for (const q of play) {
      expect(q.p[0] > 3 && q.p[0] < 37 && q.p[1] > 13 && q.p[1] < 47).toBe(true); // inside, 3 m from the edge
      expect(q.p[0] > 2 && q.p[0] < 18 && q.p[1] > 12 && q.p[1] < 30).toBe(false); // not on the court
      expect(q.p[0] > 2 && q.p[0] < 18 && q.p[1] > 35 && q.p[1] < 48).toBe(false); // not on the lawn
    }
    const fences = base.pieces.filter((p) => p.piece === "fence");
    expect(fences.length).toBeGreaterThan(20);
    // None along the building's wall at x = 40.
    expect(fences.some((f) => Math.abs(f.p[0] - 40) < 0.5)).toBe(false);
  });

  it("treats a park mapped only as lawns as a park: trees and an outer fence, none between its lawns", () => {
    const sq = (x0: number, y0: number, x1: number, y1: number) => [ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1)];
    // Two lawns either side of a path, the way Maria Hernandez Park is mapped, and a small verge.
    const base = planBase({
      buildings: [], trees: [],
      roads: [{ line: [ll(0, 10), ll(0, 80)], cls: "path" }],
      green: [{ kind: "grass", rings: [sq(-50, 10, -1.5, 80)] }, { kind: "grass", rings: [sq(1.5, 10, 50, 80)] }, { kind: "grass", rings: [sq(-60, -20, -30, -17)] }],
    });
    const trees = base.pieces.filter((p) => p.piece === "tree");
    const fences = base.pieces.filter((p) => p.piece === "fence");
    expect(trees.length).toBeGreaterThan(5);
    expect(fences.length).toBeGreaterThan(50);
    // Nothing on the verge, and no fence along the path between the lawns.
    expect([...trees, ...fences].some((p) => p.p[1] < 0)).toBe(false);
    expect(fences.some((p) => Math.abs(p.p[0]) < 3 && p.p[1] > 15 && p.p[1] < 75)).toBe(false);
  });

  it("assembles a walk-up with windows, a door, a fire escape and a cornice, and leaves party walls blank", () => {
    const base = planBase({
      buildings: [
        { ring: box(-10, 15, 0, 35), h: 18, facade: "walkup" },
        { ring: box(0, 15, 10, 35), h: 18, facade: "walkup" },
      ],
      roads: [{ line: [ll(-100, 0), ll(100, 0)], cls: "secondary" }],
      trees: [{ lng: ll(5, 9)[0], lat: ll(5, 9)[1], top: 8 }],
    });
    expect(base.buildings).toHaveLength(2);
    const d = planDetail(base, [], [0, 0]);
    const count = (piece: string) => d.pieces.filter((p) => p.piece === piece).length;
    expect(count("window")).toBeGreaterThan(10);
    expect(count("door")).toBe(2);
    expect(count("fire_escape")).toBeGreaterThan(0);
    expect(count("cornice")).toBe(2);
    // No window sits on the shared wall at x = 0.
    expect(d.pieces.filter((p) => p.piece === "window" && Math.abs(p.p[0]) < 0.01 && p.p[1] > 16)).toHaveLength(0);
    // The shared wall faces east from the west house and west from the east one: no window on it.
    for (const w of d.pieces.filter((p) => p.piece === "window")) expect(Math.abs(w.p[0]) > 0.01 || Math.abs(w.n[0]) < 0.01).toBe(true);
    expect(base.pieces.some((p) => p.piece === "tree")).toBe(true);
  });

  it("puts windows on a tower's walls above its podium, not on a wall a neighbour as tall hides", () => {
    const base = planBase({
      buildings: [
        { ring: box(-20, 15, 20, 45), h: 15, facade: "modern" },
        { ring: box(-8, 22, 8, 38), h: 120, facade: "glass" },
      ],
      roads: [{ line: [ll(-100, 0), ll(100, 0)], cls: "secondary" }],
      trees: [],
    });
    const d = planDetail(base, [], [0, 0]);
    const towerWindows = d.pieces.filter((p) => p.piece === "window_wide" && p.p[2] > 15);
    expect(towerWindows.length).toBeGreaterThan(50);
    expect(towerWindows.every((p) => p.p[2] >= 15)).toBe(true);
  });

  it("gives a named shop its own front and sign, and generic fronts the rest of a shop building", () => {
    const base = planBase({ buildings: [{ ring: box(-12, 15, 12, 30), h: 7, facade: "walkup", store: 1 }], roads: [{ line: [ll(-100, 0), ll(100, 0)], cls: "secondary" }], trees: [] });
    const [lng, lat] = ll(-6, 15);
    const d = planDetail(base, [{ name: "Joju", lng, lat, brg: 180, sw: 3, w: 24, cat: "food", kind: "restaurant", fl: 0 }], [0, 0]);
    expect(d.signs.map((s) => s.name)).toEqual(["Joju"]);
    expect(d.pieces.filter((p) => p.piece === "awning")).toHaveLength(1);
    expect(d.pieces.filter((p) => p.piece === "shop_frame").length).toBeGreaterThan(1);
    // The ground floor facing the street is all shop; the back keeps its windows.
    expect(d.pieces.filter((p) => p.piece === "window" && p.p[2] < 3 && p.n[1] < -0.9)).toHaveLength(0);
  });

  it("dresses a front by the shop's own kind only", () => {
    expect(frontKind("pharmacy")).toBe("pharmacy");
    expect(frontKind("optician")).toBe("plain");
    expect(frontKind("cafe")).toBe("cafe");
    expect(frontKind(undefined)).toBe("plain");
  });

  it("never lets two shop fronts on one wall overlap", () => {
    const t: Pt = [1, 0], n: Pt = [0, -1];
    const out = splitFronts([{ c: [0, 0], t, n, fw: 7 }, { c: [3, 0], t, n, fw: 7 }]);
    const [a, b] = out;
    expect(a.c[0] + a.fw / 2).toBeLessThanOrEqual(b.c[0] - b.fw / 2 + 1e-9);
    // The outer ends stay where they were.
    expect(a.c[0] - a.fw / 2).toBeCloseTo(-3.5);
    expect(b.c[0] + b.fw / 2).toBeCloseTo(6.5);
    // Shops on the far side of the street are left alone.
    expect(splitFronts([{ c: [0, 0], t, n, fw: 7 }, { c: [2, 20], t: [-1, 0] as Pt, n: [0, 1] as Pt, fw: 7 }])[0].fw).toBe(7);
  });

  it("merges a front the tiles broke into in-line pieces, so it is long enough for windows", () => {
    const ring: Pt[] = [[0, 0], [2.1, 0], [4.2, 0.05], [4.2, 10], [0, 10], [0, 9.9]];
    const [r, raw] = straighten(ring, ring.map(([x, y]) => [x + 100, y] as Pt));
    expect(r).toEqual([[0, 0], [4.2, 0.05], [4.2, 10], [0, 10]]);
    expect(raw).toHaveLength(4);
    expect(raw[0]).toEqual([100, 0]);
    // A real corner stays.
    expect(straighten([[0, 0], [5, 0], [5, 5], [0, 5]], [[0, 0], [5, 0], [5, 5], [0, 5]])[0]).toHaveLength(4);
  });

  it("puts the plan in metres around the pilot block", () => {
    const [x, y] = celLocal(...ll(30, -40));
    expect(x).toBeCloseTo(30, 6);
    expect(y).toBeCloseTo(-40, 6);
  });

  it("uses a lighter reach and skips citywide parks on compact devices", () => {
    const desktop = celBudgetFor(false);
    const compact = celBudgetFor(true);
    expect(compact.zoneM).toBeLessThan(desktop.zoneM);
    expect(compact.planReachM).toBeLessThan(desktop.planReachM);
    expect(compact.nearM).toBeLessThan(desktop.nearM);
    expect(compact.quickM).toBeLessThanOrEqual(desktop.quickM);
    expect(desktop.includeCityParks).toBe(true);
    expect(compact.includeCityParks).toBe(false);

    // A building beyond compact reach is left out when compact bounds are passed.
    const farB = { ring: box(380, 0, 395, 20), h: 12, facade: "walkup" };
    const nearB = { ring: box(-10, 15, 10, 35), h: 12, facade: "walkup" };
    const compactBase = planBase({ buildings: [nearB, farB], roads: [], trees: [] }, CEL_PILOT, { zoneM: compact.zoneM, planReachM: compact.planReachM });
    expect(compactBase.buildings).toHaveLength(1);
    const desktopBase = planBase({ buildings: [nearB, farB], roads: [], trees: [] }, CEL_PILOT, { zoneM: desktop.zoneM, planReachM: desktop.planReachM });
    expect(desktopBase.buildings).toHaveLength(2);

    // planDetail respects custom nearM and zoneM.
    const [lng, lat] = ll(120, 0);
    const dShort = planDetail(compactBase, [{ name: "Far", lng, lat, brg: 180, sw: 3, w: 6, cat: "food", kind: "restaurant", fl: 0 }], [0, 0], compact.nearM, compact.zoneM);
    const dLong = planDetail(compactBase, [{ name: "Far", lng, lat, brg: 180, sw: 3, w: 6, cat: "food", kind: "restaurant", fl: 0 }], [0, 0], desktop.nearM, desktop.zoneM);
    expect(dShort.signs).toHaveLength(0);
    expect(dLong.signs).toHaveLength(1);
  });

  it("starts compact phones on lite quality even when hardware looks fast", () => {
    expect(startTierFor({ eco: true, cores: 8, memoryGb: 8, compact: false })).toBe("low");
    expect(startTierFor({ eco: false, cores: 6, memoryGb: undefined, compact: true })).toBe("lite");
    expect(startTierFor({ eco: false, cores: 4, memoryGb: 8, compact: false })).toBe("lite");
    expect(startTierFor({ eco: false, cores: 8, memoryGb: 8, compact: false })).toBe("full");
  });
});
