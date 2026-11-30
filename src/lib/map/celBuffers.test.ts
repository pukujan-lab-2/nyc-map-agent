import { describe, expect, it } from "vitest";
import { linear, pieceArrays, wallArrays } from "./celBuffers";
import type { CelBase } from "./celCityPlan";

describe("cel buffers", () => {
  it("turns palette colours linear, as three.js lights them", () => {
    expect(linear(0xffffff)).toEqual([1, 1, 1]);
    expect(linear(0x000000)).toEqual([0, 0, 0]);
    expect(linear(0x808080)[0]).toBeCloseTo(0.2159, 3);
  });

  it("writes one matrix per piece: X along the wall, Y up, Z out of it, at its place", () => {
    const out = pieceArrays([{ piece: "window", p: [1, 2, 3], t: [1, 0], n: [0, -1], s: [2, 1, 1] }]);
    const m = out.window!.matrices;
    expect([...m.slice(0, 3)]).toEqual([2, 0, 0]);
    expect([...m.slice(4, 7)]).toEqual([0, 0, 1]);
    expect([...m.slice(8, 11)]).toEqual([0, -1, 0]);
    expect([...m.slice(12, 15)]).toEqual([1, 2, 3]);
    expect([...out.window!.colors]).toEqual([1, 1, 1]);
  });

  it("gives a box building four walls and a roof facing up", () => {
    const ring = [[0, 0], [10, 0], [10, 10], [0, 10]];
    const walls = ring.map((p, i) => [p, ring[(i + 1) % 4], 0]);
    const base = { buildings: [{ rings: [ring], walls, h: 9, base: 0, wall: 0xff0000, roof: 0x800000, style: "walkup" }] } as unknown as CelBase;
    const w = wallArrays(base);
    // 4 walls x 6 vertices, and 2 roof triangles.
    expect(w.position.length / 3).toBe(24 + 6);
    const roofNormals = w.normal.slice(24 * 3);
    for (let i = 2; i < roofNormals.length; i += 3) expect(roofNormals[i]).toBe(1);
  });
});
