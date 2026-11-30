import { describe, expect, it } from "vitest";
import polygonClipping from "polygon-clipping";
import joju from "./__fixtures__/cel-buildings-joju.json";
import knickerbocker from "./__fixtures__/cel-buildings-knickerbocker.json";
import midtown from "./__fixtures__/cel-buildings-midtown.json";
import { onTileBorder, planBase, resolveOverlaps, type CelBuildingIn, type Pt } from "./celCityPlan";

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
  const walls = base.buildings.flatMap((b) => b.walls.map(([a, c, from, top]) => ({ a, c, from, h: top ?? b.h })));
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
  for (const [name, f] of [["Joju", joju], ["Knickerbocker Avenue", knickerbocker], ["West 44th Street", midtown]] as Array<[string, Fixture]>) {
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

  for (const [name, f] of [["Joju", joju], ["Knickerbocker Avenue", knickerbocker], ["West 44th Street", midtown]] as Array<[string, Fixture]>) {
    it(`${name}: every wall faces out, and no outside wall is missing where nothing stands against it`, () => {
      const base = planBase({ buildings: f.buildings, roads: [], trees: [] }, f.at);
      const kx = 111_320 * Math.cos((f.at.lat * Math.PI) / 180);
      const ll = (p: Pt): Pt => [f.at.lng + p[0] / kx, f.at.lat + p[1] / 111_320];
      const bs = base.buildings;
      const inside = (q: Pt, r: Pt[]) => {
        let c = false;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > q[1] !== r[j][1] > q[1] && q[0] < ((r[j][0] - r[i][0]) * (q[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
        return c;
      };
      const inBuilding = (q: Pt, k: number) => inside(q, bs[k].rings[0]) && !bs[k].rings.slice(1).some((h) => inside(q, h));
      let backwards = 0, holes = 0;
      bs.forEach((b, i) => {
        // Walls face out: just in front of each one is outside its own building.
        for (const [a, c] of b.walls) {
          const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
          if (L < 0.5) continue;
          const out: Pt = [(a[0] + c[0]) / 2 + ((c[1] - a[1]) / L) * 0.3, (a[1] + c[1]) / 2 - ((c[0] - a[0]) / L) * 0.3];
          if (inBuilding(out, i)) backwards++;
        }
        // No holes: at the foot, middle and top of each outside edge, either this building has a wall there
        // or another building stands right outside it at that height.
        for (const r of b.rings) {
          for (let k = 0; k < r.length; k++) {
            const a = r[k], c = r[(k + 1) % r.length];
            const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
            if (L < 1 || onTileBorder(ll(a), ll(c))) continue;
            const out: Pt = [(a[0] + c[0]) / 2 + ((c[1] - a[1]) / L) * 0.7, (a[1] + c[1]) / 2 - ((c[0] - a[0]) / L) * 0.7];
            if (inBuilding(out, i)) continue; // a ring edge facing into its own courtyard side
            for (const z of [b.base + 0.5, (b.base + b.h) / 2, b.h - 0.5]) {
              if (z <= b.base || z >= b.h) continue;
              // A wall may be cut into pieces along its length (where another stands in its plane): any piece over the middle.
              const onEdge = (p: Pt) => Math.abs((p[0] - a[0]) * (c[1] - a[1]) - (p[1] - a[1]) * (c[0] - a[0])) / L < 0.05;
              const spans = (wa: Pt, wc: Pt) => { const t0 = ((wa[0] - a[0]) * (c[0] - a[0]) + (wa[1] - a[1]) * (c[1] - a[1])) / (L * L), t1 = ((wc[0] - a[0]) * (c[0] - a[0]) + (wc[1] - a[1]) * (c[1] - a[1])) / (L * L); return Math.min(t0, t1) <= 0.5 && Math.max(t0, t1) >= 0.5; };
              const walled = b.walls.some(([wa, wc, from, top = b.h]) => from <= z && top >= z && onEdge(wa) && onEdge(wc) && spans(wa, wc))
                || bs.some((o, j) => j !== i && o.walls.some(([wa, wc, from, top = o.h]) => from <= z && top >= z && onEdge(wa) && onEdge(wc) && spans(wa, wc)));
              const covered = bs.some((o, j) => j !== i && o.base <= z && o.h >= z && inBuilding(out, j));
              if (!walled && !covered) holes++;
            }
          }
        }
      });
      expect(backwards).toBe(0);
      expect(holes).toBe(0);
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
