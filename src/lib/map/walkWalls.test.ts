import { describe, expect, it } from "vitest";
import { blockedAt, stepPast, WALL_MARGIN_M } from "./walkWalls";

/** A building 10 m square whose west wall stands at x = 5 (local metres). */
const building: Array<[number, number]> = [[5, -5], [15, -5], [15, 5], [5, 5], [5, -5]];

describe("walls stop the walker (owner, Knickerbocker Av at Starr St, 2026-11-30)", () => {
  it("knows inside a building, too close to a wall, and clear of it", () => {
    expect(blockedAt([10, 0], [building])).toBe(true);
    expect(blockedAt([5 - WALL_MARGIN_M / 2, 0], [building])).toBe(true);
    expect(blockedAt([3, 0], [building])).toBe(false);
  });

  it("stops a step straight into a wall", () => {
    expect(stepPast([4, 0], [6, 0], [building])).toEqual([4, 0]);
  });

  it("slides along a wall when walking at it at an angle", () => {
    expect(stepPast([4, 0], [6, 1], [building])).toEqual([4, 1]);
  });

  it("lets a walker who is already inside a footprint walk out", () => {
    expect(stepPast([10, 0], [11, 0], [building])).toEqual([11, 0]);
  });
});
