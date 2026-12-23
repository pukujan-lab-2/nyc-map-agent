import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { angleDiff, buildSchematicScene, extractRoutes, sampleRouteAt, type StationSchematic } from "./schematicStation";

const load = (name: string): StationSchematic =>
  JSON.parse(fs.readFileSync(`public/transit/schematics/${name}.json`, "utf8")) as StationSchematic;

describe("schematicStation (Chungmuro-style 3D builder)", () => {
  for (const name of ["union-sq", "67-av"]) {
    it(`builds ${name} cleanly with routes, floor spread, and rider pose`, () => {
      const schematic = load(name);
      const routes = extractRoutes(schematic);
      expect(routes.length).toBeGreaterThan(0);

      const built = buildSchematicScene(schematic);
      expect(built.root.children.length).toBeGreaterThan(0);
      expect(built.bounds.radius).toBeGreaterThan(10);

      built.setRoute(routes[0], 1);
      built.setSpread(2.6);

      const start = sampleRouteAt(routes[0], 0, 1);
      const mid = sampleRouteAt(routes[0], 0.5, 1);
      const end = sampleRouteAt(routes[0], 1, 1);
      expect(start.totalM).toBeGreaterThan(5);
      expect(end.remainingM).toBeCloseTo(0, 3);
      expect(Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z)).toBeGreaterThan(2);

      built.updateRider(mid, 0.5, 2.6);
      built.dispose();
    });
  }

  it("wraps compass heading differences across -PI/PI cleanly", () => {
    expect(angleDiff(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2, 5);
    expect(angleDiff(-Math.PI + 0.1, Math.PI - 0.1)).toBeCloseTo(-0.2, 5);
  });
});

describe("guided station preview", () => {
  const station = load("union-sq");
  const [walk, stairs] = extractRoutes(station);

  it("keeps the approach heading in both elevators and reaches the landing before changing floors", () => {
    for (const index of [1, 3]) {
      const start = walk.steps[index].progress;
      const end = walk.steps[index + 1].progress;
      const heading = sampleRouteAt(walk, start - 0.001).heading;
      const ride = sampleRouteAt(walk, end - 0.001);
      expect(ride.heading).toBeCloseTo(heading);
      expect(ride.level).toEqual(sampleRouteAt(walk, start).level);
      expect(ride.level).not.toEqual(sampleRouteAt(walk, end).level);
    }
  });

  it("eases away from each landing and restores the floor blend after a backward seek", () => {
    const scene = buildSchematicScene(station);
    scene.setRoute(walk, 1);
    for (const i of [1, 3]) {
      const at = (phase: number) => {
        const t = (i + phase) / (walk.steps.length - 1);
        const rider = sampleRouteAt(walk, t);
        scene.updateRider(rider, t, 1);
        return rider;
      };
      const start = at(0), end = at(1);
      const visible = (level: string) => scene.root.getObjectByName(level)!.visible;
      expect(Math.abs(at(0.1).z - start.z)).toBeLessThan(Math.abs(end.z - start.z) * 0.05);
      for (const phase of [0.1, 0.5, 0.95, 1, 0.5, 0]) {
        at(phase);
        expect(visible(start.level)).toBe(phase < 1);
        expect(visible(end.level)).toBe(phase > 0.42);
      }
    }
    scene.dispose();
  });

  it("isolates the rider's floor, relevant connector and path, then restores the same view after exploring", () => {
    const scene = buildSchematicScene(station);
    scene.setRoute(walk, 1);
    const floors = () => station.levels.filter((l) => scene.root.getObjectByName(l.id)?.visible).map((l) => l.id);
    const connectors = () => [...new Set(scene.root.getObjectByName("connections")!.children.filter((m) => m.visible).map((m) => m.name))];
    for (const [i, level] of ["B2", "B2", "B1", "B1", "S0"].entries()) {
      const t = walk.steps[i].progress;
      const rider = sampleRouteAt(walk, t);
      scene.updateRider(rider, t, 1);
      expect(floors()).toEqual([level]);
      expect(connectors()).toEqual(i === 4 ? [] : [i < 2 ? "elev-el219" : "elev-el217"]);
      expect(scene.root.getObjectByName("train")?.visible).toBe(level === "B2");
      expect(scene.root.getObjectByName("path")!.children.length).toBe(i === 0 || i === 2 ? 2 : 0);
      scene.setSpread(2.5);
      const overview = sampleRouteAt(walk, t, 2.5);
      expect(overview.remainingM).toBeCloseTo(rider.remainingM);
      scene.updateRider(overview, t, 2.5, true);
      expect(floors()).toHaveLength(station.levels.length);
      scene.setSpread(1);
      scene.updateRider(rider, t, 1);
      expect(floors()).toEqual([level]);
    }
    scene.dispose();
  });

  it("matches stairs in either direction and never reads floor codes aloud", () => {
    const [down] = extractRoutes(load("67-av"));
    expect(down.steps[1].connector?.id).toBe("stair-b1-b2");
    expect(stairs.steps[1].connector?.kind).toBe("stairs");
    expect(sampleRouteAt(stairs, 1).stepLabel).toContain("Broadway");
    expect(sampleRouteAt(walk, 1).stepLabel).toContain("4 Av");
    for (const route of [walk, stairs, down]) {
      for (const p of route.points) expect(p.label).not.toMatch(/\b(B\d|S0)\b/);
    }
  });
});
