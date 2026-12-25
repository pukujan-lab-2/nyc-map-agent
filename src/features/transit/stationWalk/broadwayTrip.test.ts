import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { StaticSystem } from "../model";
import { broadwayTrip } from "./broadwayTrip";

const system = JSON.parse(readFileSync("public/transit/subway.json", "utf8")) as StaticSystem;
const trip = broadwayTrip(system);

it("uses the six actual uptown R stops for both the line and moving train", () => {
  expect(trip.stops.map(s => s.id)).toEqual(["R25", "R24", "R23", "R22", "R21", "R20"]);
  trip.stops.forEach(({ id }, i) => {
    const at = system.stations.features.find(f => f.properties.id === id)!.geometry.coordinates;
    expect(trip.position(i)).toEqual(at);
    expect(trip.path.coordinates).toContainEqual(at);
  });
});

it("continues northeast from Canal to Prince without the bridge spur or a reversal", () => {
  const [canal, prince] = trip.stops.slice(2, 4);
  expect(prince.m - canal.m).toBeLessThan(700);
  const points = trip.path.coordinates.filter(([x]) => x >= canal.at[0] && x <= prince.at[0]);
  expect(points.length).toBeGreaterThan(2);
  for (const path of [points, Array.from({ length: 101 }, (_, i) => trip.position(2 + i / 100))]) {
    for (let i = 1; i < path.length; i++) {
      expect(path[i][0]).toBeGreaterThanOrEqual(path[i - 1][0]);
      expect(path[i][1]).toBeGreaterThanOrEqual(path[i - 1][1]);
    }
  }
});
