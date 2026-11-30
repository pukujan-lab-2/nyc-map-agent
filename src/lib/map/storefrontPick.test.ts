import { describe, expect, it } from "vitest";
import { BASE_M, FACADE_H, facadeWidth, FRONT_MAX_M, frontages, pickSign, PLATE_H, signWidth, wallFor, type StorefrontSign, type PickRay } from "./storefrontPick";

const LAT = 40.7105, LNG = -74.0092, ky = 111_320, kx = 111_320 * Math.cos((LAT * Math.PI) / 180);
/** A sign `east` metres along a wall 20 m north of the camera, facing south at it. */
const sign = (name: string, east: number, over: Partial<StorefrontSign> = {}): StorefrontSign =>
  ({ name, cat: "food", brg: 180, sw: 6, fl: 0, lng: LNG + east / kx, lat: LAT + 20 / ky, ...over });
/** A ray from eye height (1.7 m) to a point on that wall: `east` metres along it, `z` metres up. */
function rayTo(east: number, z: number, f?: number): PickRay {
  const d = [east, 20, z - 1.7], n = Math.hypot(d[0], d[1], d[2]);
  return { lng: LNG, lat: LAT, alt: 1.7, dir: [d[0] / n, d[1] / n, d[2] / n], f };
}

describe("pickSign", () => {
  const cafe = sign("Gong Cha", 0), upstairs = sign("Shake Shack", 0, { fl: 2 }), next = sign("Chase", 12, { cat: "money" });
  const all = [next, upstairs, cafe];

  it("picks the shop whose sign or window the tap is on", () => {
    expect(pickSign(rayTo(0, 3.2), all)?.name).toBe("Gong Cha"); // the sign plate
    expect(pickSign(rayTo(-2, 1.2), all)?.name).toBe("Gong Cha"); // the shop window
    expect(pickSign(rayTo(12, 3.2), all)?.name).toBe("Chase");
  });

  it("picks the shop upstairs from its own sign, not the one under it", () => {
    expect(pickSign(rayTo(0, 3.2 + 2 * 3.5), all)?.name).toBe("Shake Shack");
    expect(pickSign(rayTo(0, 2), all)?.name).toBe("Gong Cha");
  });

  it("opens nothing on the bare wall between two shops or above them", () => {
    expect(pickSign(rayTo(6, 1.5), all)).toBeNull();
    expect(pickSign(rayTo(0, 5.5), all)).toBeNull();
    expect(pickSign(rayTo(0, 14), all)).toBeNull();
  });

  it("does not pick a sign through the back of its building or through a nearer wall", () => {
    const behind = sign("Around the corner", 0, { brg: 0 }); // faces north, away from the camera
    expect(pickSign(rayTo(0, 3.2), [behind])).toBeNull();
    expect(pickSign(rayTo(0, 3.2), all, 12)).toBeNull(); // a wall 12 m away stands in front
    expect(pickSign(rayTo(0, 3.2), all, 22)?.name).toBe("Gong Cha");
  });

  it("gives a far sign a finger-sized target", () => {
    // 0.5 m above the plate at 80 m is a miss by geometry, and inside 12 px on a phone (f ≈ 1218 px at 812 px tall).
    const far = sign("Far", 0, { lat: LAT + 80 / ky });
    const d = [0, 80, 3.2 + 0.4 + 0.5 - 1.7], n = Math.hypot(d[0], d[1], d[2]);
    const ray: PickRay = { lng: LNG, lat: LAT, alt: 1.7, dir: [d[0] / n, d[1] / n, d[2] / n] };
    expect(pickSign(ray, [far])).toBeNull();
    expect(pickSign({ ...ray, f: 1218 }, [far])?.name).toBe("Far");
  });

  it("opens a mall's directory from its main sign and from the Directory board beside it", () => {
    const mall = sign("10 shops", 0, { cat: "mall", main: 1, sw: 8, dir: "Ann Cleaners|DP" });
    expect(pickSign(rayTo(0, 3.2), [mall])?.name).toBe("10 shops");
    // The board hangs to the wall's own left (east for a south-facing wall is -x along it).
    const board = [rayTo(4.9, 1.6), rayTo(-4.9, 1.6)].map((r) => pickSign(r, [{ ...mall, w: 3 }])?.name ?? null);
    expect(board.filter(Boolean)).toEqual(["10 shops"]);
  });
});

describe("shop fronts on their own wall (owner, Broadway in Elmhurst, 2026-11-29)", () => {
  it("never draws a front wider than its wall, so it cannot hang past the corner", () => {
    expect(facadeWidth({ sw: 1.9, w: 2.3 })).toBe(2.3); // Joju
    expect(facadeWidth({ sw: 1.5, w: 1.9 })).toBe(1.9);
    expect(facadeWidth({ sw: 5, w: 20 })).toBeCloseTo(6.2);
    expect(facadeWidth({ sw: 6, w: 30 })).toBe(7.2);
    expect(facadeWidth({ sw: 7, w: 30 })).toBe(8);
  });

  it("mounts a ground-floor sign across its front, sitting right on top of it", () => {
    const shop = { sw: 1.9, w: 6, fl: 0 };
    expect(signWidth(shop)).toBe(facadeWidth(shop));
    expect(BASE_M - PLATE_H / 2).toBeCloseTo(FACADE_H);
    expect(signWidth({ sw: 3, fl: 2 })).toBe(3); // upstairs: its own plate
    expect(signWidth({ sw: 6, fl: 0, main: 1 })).toBe(6); // a mall's main sign
  });

  // A shop block: a 20 m frontage facing south along y = 0, 12 m deep, with a 1.9 m chamfer
  // cut across its south-east corner, like Eyeglass Factory's building on Broadway.
  const c = 1.9 / Math.SQRT2;
  const block: Array<[number, number]> = [[0, 0], [20 - c, 0], [20, c], [20, 12], [0, 12], [0, 0]];

  it("moves a shop off a corner chamfer onto the frontage beside it, facing the street", () => {
    const at: [number, number] = [20 - c / 2, c / 2]; // on the chamfer
    const wall = wallFor(at, [block], 2.4)!;
    expect(wall.brg).toBeCloseTo(180, 0);
    expect(wall.y).toBeCloseTo(0);
    expect(wall.w).toBeCloseTo(20 - c, 1);
    // The whole 2.4 m front fits on the frontage, short of the chamfer.
    expect(wall.x + 1.2).toBeLessThanOrEqual(20 - c + 1e-6);
  });

  it("faces out of the building whichever way its outline winds", () => {
    const reversed = [...block].reverse();
    expect(wallFor([10, -1], [reversed], 2.4)!.brg).toBeCloseTo(180, 0);
    expect(wallFor([-1, 6], [block], 2.4)!.brg).toBeCloseTo(270, 0);
  });

  it("ignores a tile's clipping edge and keeps the tiles' place when no wall is near", () => {
    const cutWest = (a: [number, number], b: [number, number]) => a[0] === 0 && b[0] === 0;
    expect(wallFor([-1, 6], [block], 2.4, cutWest)!.brg).not.toBeCloseTo(270, 0);
    expect(wallFor([40, 40], [block], 2.4)).toBeNull();
  });

  it("sets every front into its wall as drawn, even when the tiles' point is off it", () => {
    // The tiles put the shop 0.4 m out on the sidewalk, facing south: it goes onto the frontage itself.
    const wall = wallFor([8, -0.4], [block], 3, () => false, 2, 180)!;
    expect(wall.y).toBeCloseTo(0);
    expect(wall.x).toBeCloseTo(8);
    expect(wall.brg).toBeCloseTo(180, 0);
    // Facing south, a west wall 0.5 m away is not its wall.
    expect(wallFor([0.5, 6], [block], 3, () => false, 2, 180)).toBeNull();
    expect(wallFor([8, -3], [block], 3, () => false, 2, 180)).toBeNull(); // too far to be the same wall
  });

  it("gives each shop its own share of the wall as its front (owner, Joju on Broadway, 2026-11-30)", () => {
    // Alone on a 6 m wall: the whole wall.
    expect(frontages([2], 6)).toEqual([{ width: 6, mid: 3 }]);
    // Alone on a long wall: a big shop front, by its own point.
    expect(frontages([5], 20)).toEqual([{ width: FRONT_MAX_M, mid: 5 }]);
    // Three shops in a row share 18 m half way between each other, with a gap between fronts.
    const row = frontages([14, 2, 8], 18);
    expect(row.map((f) => f.width)).toEqual([6.9, 4.9, 5.7]);
    const sorted = [row[1], row[2], row[0]];
    for (let i = 1; i < sorted.length; i++) expect(sorted[i - 1].mid + sorted[i - 1].width / 2).toBeLessThanOrEqual(sorted[i].mid - sorted[i].width / 2 + 1e-9);
    // A wall shorter than the smallest front gets a front its own size, never past its ends.
    expect(frontages([1], 1.9)).toEqual([{ width: 1.9, mid: 0.95 }]);
  });
});
