import { describe, expect, it } from "vitest";
import { Box3, Vector3 } from "three";
import {
  buildSchematicScene,
  computeTrailArrows,
  sampleRouteAt,
  splitTrailPoints,
  streetApproachEndIndex,
  type NormalizedRoute,
  type StationSchematic,
} from "./schematicStation";

function multiTurnRoute(): NormalizedRoute {
  return {
    id: "walk-multi",
    label: "Board uptown Q train",
    points: [
      { x: -40, y: -30, z: 0, level: "S0", label: "Walk from your location to entrance" },
      { x: -20, y: -30, z: 0, level: "S0", label: "Walk from your location to entrance" },
      { x: -20, y: -10, z: 0, level: "S0", label: "Walk from your location to entrance" },
      { x: -20, y: 0, z: 0, level: "S0", label: "Walk from your location to entrance" },
      { x: 0, y: 0, z: 0, level: "S0", label: "Take elevator EL301 down to mezzanine" },
      { x: 0, y: 0, z: -8, level: "B1", label: "Walk to wide gate" },
      { x: 18, y: 0, z: -8, level: "B1", label: "Board Q train" },
    ],
    steps: [
      { start: 0, end: 4, progress: 0 },
      { start: 4, end: 5, progress: 0.5 },
      { start: 5, end: 6, progress: 1 },
    ],
  };
}

describe("schematic trail helpers", () => {
  it("finds the full multi-turn sidewalk entrance index and ignores indoor routes", () => {
    const route = multiTurnRoute();
    expect(streetApproachEndIndex(route)).toBe(4);
    expect(
      streetApproachEndIndex({
        ...route,
        points: route.points.slice(4),
        steps: [{ start: 0, end: 1, progress: 0 }, { start: 1, end: 2, progress: 1 }],
      }),
    ).toBe(0);
  });

  it("splits trails cleanly between walked and ahead runs", () => {
    const pts = [new Vector3(0, 0, 0), new Vector3(10, 0, 0), new Vector3(10, 0, -10)];
    expect(splitTrailPoints(pts, 0, pts[0], 0)).toEqual({ walked: [], ahead: pts });
    expect(splitTrailPoints(pts, 1, pts[2], 1)).toEqual({ walked: pts, ahead: [] });

    const mid = splitTrailPoints(pts, 0, new Vector3(4, 0, 0), 0.25);
    expect(mid.walked).toEqual([new Vector3(0, 0, 0), new Vector3(4, 0, 0)]);
    expect(mid.ahead).toEqual([new Vector3(4, 0, 0), new Vector3(10, 0, 0), new Vector3(10, 0, -10)]);
  });

  it("places forward chevrons along straight segments and left/right turn arrows at corners", () => {
    // Heading North (-Z) then turning West (-X) = left turn
    const leftPts = [new Vector3(0, 0, 20), new Vector3(0, 0, 0), new Vector3(-20, 0, 0)];
    const leftArrows = computeTrailArrows(leftPts);
    const leftTurn = leftArrows.find((a) => a.kind === "turn");
    expect(leftTurn?.turnDir).toBe("left");
    expect(leftArrows.some((a) => a.kind === "forward")).toBe(true);

    // Heading North (-Z) then turning East (+X) = right turn
    const rightPts = [new Vector3(0, 0, 20), new Vector3(0, 0, 0), new Vector3(20, 0, 0)];
    const rightTurn = computeTrailArrows(rightPts).find((a) => a.kind === "turn");
    expect(rightTurn?.turnDir).toBe("right");

    // Vertical elevator shaft should not receive flat chevrons or turn badges
    const shaftPts = [new Vector3(0, 0, 0), new Vector3(0, -8, 0), new Vector3(0, -16, 0)];
    expect(computeTrailArrows(shaftPts)).toEqual([]);
  });

  it("draws the outdoor street trail all the way to the entrance and updates progress safely", () => {
    const schematic: StationSchematic = {
      schema: "nyc-station-schematic.v2",
      station: "Trail Test",
      levels: [
        { id: "S0", name: "Street", depth_m: 0 },
        { id: "B1", name: "Mezzanine", depth_m: -8, floors: [{ id: "m", kind: "concourse", points: [[0, -4], [22, -4], [22, 4], [0, 4]] }] },
      ],
    };
    const route = multiTurnRoute();
    const scene = buildSchematicScene(schematic);
    try {
      scene.setRoute(route, 1);
      const streetGroup = scene.root.getObjectByName("street-path")!;
      const box = new Box3().setFromObject(streetGroup);
      // Must reach all the way to the entrance at x=0, y=0 (Three.js z=0), NOT stop at first corner x=-20
      expect(box.min.x).toBeLessThanOrEqual(-39);
      expect(box.max.x).toBeGreaterThanOrEqual(-0.5);
      expect(box.max.y).toBeGreaterThanOrEqual(0.1);

      for (const p of [0, 0.25, 0.65, 1]) {
        const rider = sampleRouteAt(route, p, 1);
        scene.updateRider(rider, p, 1, false, rider.stepLabel.startsWith("Walk from "));
        const after = new Box3().setFromObject(scene.root);
        expect(Number.isFinite(after.min.x)).toBe(true);
        expect(Number.isFinite(after.max.z)).toBe(true);
      }
    } finally {
      scene.dispose();
    }
  });
});
