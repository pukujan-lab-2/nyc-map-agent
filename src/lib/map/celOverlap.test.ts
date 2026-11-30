import { describe, expect, it } from "vitest";
import polygonClipping from "polygon-clipping";
import joju from "./__fixtures__/cel-buildings-joju.json";
import knickerbocker from "./__fixtures__/cel-buildings-knickerbocker.json";
import { planBase, resolveOverlaps, type CelBuildingIn, type Pt } from "./celCityPlan";

type Fixture = { at: { lng: number; lat: number }; buildings: CelBuildingIn[] };
const close = (r: Pt[]): Array<[number, number]> => [...r.map((p) => [p[0], p[1]] as [number, number]), [r[0][0], r[0][1]]];
const area = (mp: Array<Array<Array<[number, number]>>>) =>
  mp.reduce((s, poly) => s + poly.reduce((t, r, k) => {
    let a = 0;
    for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
    return t + (k ? -Math.abs(a / 2) : Math.abs(a / 2));
  }, 0), 0);

/** Walls facing the same way in the same plane, overlapping along it and in height: what flickers. */
function coplanarOverlaps(base: ReturnType<typeof planBase>) {
  const walls = base.buildings.flatMap((b) => b.walls.map(([a, c, from]) => ({ a, c, from, h: b.h })));
  let n = 0;
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    const dx = w.c[0] - w.a[0], dy = w.c[1] - w.a[1], L = Math.hypot(dx, dy);
    if (L < 0.2) continue;
    const ux = dx / L, uy = dy / L;
    for (let j = i + 1; j < walls.length; j++) {
      const o = walls[j];
      const ox = o.c[0] - o.a[0], oy = o.c[1] - o.a[1], M = Math.hypot(ox, oy);
      if (M < 0.2 || (ox * ux + oy * uy) / M < 0.999) continue; // not facing the same way
      const off = Math.abs((o.a[0] - w.a[0]) * -uy + (o.a[1] - w.a[1]) * ux);
      if (off > 0.05) continue; // not in the same plane
      const s0 = (o.a[0] - w.a[0]) * ux + (o.a[1] - w.a[1]) * uy, s1 = (o.c[0] - w.a[0]) * ux + (o.c[1] - w.a[1]) * uy;
      const along = Math.min(L, Math.max(s0, s1)) - Math.max(0, Math.min(s0, s1));
      const up = Math.min(w.h, o.h) - Math.max(w.from, o.from);
      if (along > 0.2 && up > 0.2) n++;
    }
  }
  return n;
}

describe("cel city overlaps (real footprints round Joju and Knickerbocker Avenue)", () => {
  for (const [name, f] of [["Joju", joju], ["Knickerbocker Avenue", knickerbocker]] as Array<[string, Fixture]>) {
    it(`${name}: no footprints left overlapping, and no two walls in one place`, () => {
      const base = planBase({ buildings: f.buildings, roads: [], trees: [] }, f.at);
      expect(base.buildings.length).toBeGreaterThan(50);
      // Pairs that share height must not share ground.
      const bs = base.buildings;
      let overlaps = 0;
      for (let i = 0; i < bs.length; i++) {
        for (let j = i + 1; j < bs.length; j++) {
          const a = bs[i], b = bs[j];
          if (a.base >= b.h - 0.5 || b.base >= a.h - 0.5) continue;
          const [ax, ay] = a.rings[0][0], [bx, by] = b.rings[0][0];
          if (Math.abs(ax - bx) > 120 || Math.abs(ay - by) > 120) continue;
          const shared = area(polygonClipping.intersection(a.rings.map(close), b.rings.map(close)));
          if (shared > 0.5) overlaps++;
        }
      }
      expect(overlaps).toBe(0);
      expect(coplanarOverlaps(base)).toBe(0);
    });
  }

  it("cuts the shorter of two overlapping buildings and leaves stacked parts alone", () => {
    const sq = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const out = resolveOverlaps([
      { b: { ring: [], h: 20 }, ring: sq(0, 0, 10, 10) },
      { b: { ring: [], h: 10 }, ring: sq(5, 0, 15, 10) },
      { b: { ring: [], h: 40, base: 20 }, ring: sq(0, 0, 8, 8) },
    ]);
    const short = out.find((o) => o.b.h === 10)!;
    expect(Math.min(...short.rings[0].map((p) => p[0]))).toBeCloseTo(10);
    expect(out.find((o) => o.b.h === 20)!.rings[0]).toHaveLength(4);
    expect(out.find((o) => o.b.h === 40)!.rings[0]).toHaveLength(4);
  });
});
