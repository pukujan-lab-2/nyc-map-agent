import { describe, expect, it } from "vitest";
import { clipLine, clipRing, tileBounds } from "./celTiles";
import { tilesAround } from "./celTileIds";
import { onTileBorder } from "./celCityPlan";

const t = { z: 16, x: 19318, y: 24636 };
const b = tileBounds(t);
const mid = (a: number, c: number) => (a + c) / 2;

describe("cel tiles", () => {
  it("covers a circle with the tiles around it, closest tile first", () => {
    const lng = -73.879222, lat = 40.7407803;
    const tiles = tilesAround(lng, lat, 650, 16);
    expect(tiles.length).toBeGreaterThanOrEqual(9);
    expect(tiles.every((x) => x.z === 16)).toBe(true);
    const n = 2 ** 16;
    const cx = ((lng + 180) / 360) * n;
    const cy = ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * n;
    const d2 = (p: { x: number; y: number }) => (p.x + 0.5 - cx) ** 2 + (p.y + 0.5 - cy) ** 2;
    expect(d2(tiles[0])).toBeLessThanOrEqual(d2(tiles[tiles.length - 1]));
    for (let i = 1; i < tiles.length; i++) expect(d2(tiles[i])).toBeGreaterThanOrEqual(d2(tiles[i - 1]) - 1e-9);
    expect(tilesAround(lng, lat, 1, 16)).toHaveLength(1);
  });

  it("cuts a building on the tile's edge to the tile's own square, so neighbours meet without overlap", () => {
    const x = b.e, y = mid(b.s, b.n), d = 0.0001;
    const ring: Array<[number, number]> = [[x - d, y - d], [x + d, y - d], [x + d, y + d], [x - d, y + d], [x - d, y - d]];
    const cut = clipRing(ring, b);
    expect(Math.max(...cut.map((p) => p[0]))).toBe(b.e);
    // The cut edge lies on the tile border, so it is never drawn as a wall with windows.
    const onEdge = cut.filter((p) => p[0] === b.e);
    expect(onEdge).toHaveLength(2);
    expect(onTileBorder(onEdge[0], onEdge[1])).toBe(true);
    // A building wholly outside is dropped.
    expect(clipRing(ring.map(([px, py]) => [px + 1, py] as [number, number]), b)).toHaveLength(0);
  });

  it("cuts a street at the tile's edge", () => {
    const y = mid(b.s, b.n);
    const parts = clipLine([[b.w - 0.001, y], [mid(b.w, b.e), y], [b.e + 0.001, y]], b);
    expect(parts).toHaveLength(1);
    expect(parts[0][0][0]).toBe(b.w);
    expect(parts[0][parts[0].length - 1][0]).toBe(b.e);
    expect(clipLine([[b.w - 0.01, y], [b.w - 0.005, y]], b)).toHaveLength(0);
  });
});
