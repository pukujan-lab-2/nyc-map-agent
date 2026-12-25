import { pointAt } from "../lineSteps";
import type { StaticSystem } from "../model";

const stopIds = ["R25", "R24", "R23", "R22", "R21", "R20"];
export const last = stopIds.length - 1;

export function broadwayTrip(system: StaticSystem) {
  // Both trains share the Broadway local tracks here. The bundled R
  // composite doubles back onto the bridge branch at Canal St. The uptown W
  // shape visits all six R platforms in order without that diversion.
  const shape = system.shapes.W;
  const stops = stopIds.map(id => {
    const m = system.stopM.W[id];
    const name = system.stations.features.find(f => f.properties.id === id)?.properties.name ?? id;
    return { id, name, m, at: pointAt(shape, m) };
  });
  const coordinates = shape.c.filter((_, i) => shape.m[i] >= stops[0].m && shape.m[i] <= stops[last].m);
  const path = { type: "LineString" as const, coordinates };
  function position(progress: number) {
    const i = Math.min(last - 1, Math.floor(progress));
    const t = Math.min(1, (progress - i) / 0.86);
    return pointAt(shape, stops[i].m + (stops[i + 1].m - stops[i].m) * t * t * (3 - 2 * t));
  }
  return { path, stops, position };
}
