import { afterEach, describe, expect, it } from "vitest";
import { CEL_KERB_H } from "./celWalls";
import { buildWalkRibbonGeometry, getWalkRibbon, onWalkRibbon, setWalkRibbon } from "./walkRibbon";

describe("walkRibbon", () => {
  afterEach(() => {
    setWalkRibbon("trip", null);
    setWalkRibbon("nav", null);
  });

  it("prefers active navigation coordinates over preview trip coordinates and notifies subscribers", () => {
    let calls = 0;
    const stop = onWalkRibbon(() => { calls++; });
    setWalkRibbon("trip", [[-73.99, 40.75], [-73.989, 40.75]]);
    expect(getWalkRibbon()).toEqual([[-73.99, 40.75], [-73.989, 40.75]]);
    setWalkRibbon("nav", [[-73.98, 40.76], [-73.979, 40.76]]);
    expect(getWalkRibbon()).toEqual([[-73.98, 40.76], [-73.979, 40.76]]);
    setWalkRibbon("nav", null);
    expect(getWalkRibbon()).toEqual([[-73.99, 40.75], [-73.989, 40.75]]);
    expect(calls).toBe(3);
    stop();
  });

  it("builds elevated 3D ribbon and forward chevrons above the cartoon sidewalk plate", () => {
    const z = CEL_KERB_H + 0.08;
    const g = buildWalkRibbonGeometry([[-73.99, 40.75], [-73.9898, 40.7501]], { lng: -73.99, lat: 40.75 }, z);
    expect(g.ribbonPositions.length).toBeGreaterThanOrEqual(18);
    expect(g.chevronPositions.length).toBeGreaterThanOrEqual(18);
    // Every vertex Z sits above CEL_KERB_H so the ribbon never clips beneath the sidewalk plate.
    for (let i = 2; i < g.ribbonPositions.length; i += 3) expect(g.ribbonPositions[i]).toBeCloseTo(z, 5);
    for (let i = 2; i < g.chevronPositions.length; i += 3) expect(g.chevronPositions[i]).toBeGreaterThan(CEL_KERB_H);
  });

  it("returns empty buffers for degenerate or single-point input", () => {
    const g = buildWalkRibbonGeometry([[-73.99, 40.75], [-73.99, 40.75]], { lng: -73.99, lat: 40.75 }, 0.23);
    expect(g.ribbonPositions.length).toBe(0);
    expect(g.chevronPositions.length).toBe(0);
  });
});
