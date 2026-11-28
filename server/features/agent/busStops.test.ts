import { describe, expect, it } from "vitest";
import { realStop } from "./busStops";

const STOP: [number, number] = [-73.89, 40.8737];

describe("the stop where Bus Time puts it", () => {
  const stops = { stops: [
    { name: "JEROME AV/BEDFORD PK BLVD", lat: 40.87372, lon: -73.88992, routes: ["BX95"] },
    { name: "JEROME AV/BEDFORD PK BLVD", lat: 40.8738, lon: -73.8903, routes: ["BX1"] },
  ] };
  it("takes Bus Time's stop for the same route near the planner's", async () => {
    expect(await realStop(STOP, "Bx95", () => Promise.resolve(stops))).toEqual([-73.88992, 40.87372]);
  });
  it("keeps the planner's stop when Bus Time has none for that route, or is down", async () => {
    expect(await realStop(STOP, "Bx12+", () => Promise.resolve(stops))).toEqual(STOP);
    expect(await realStop(STOP, "Bx95", () => Promise.reject(new Error("down")))).toEqual(STOP);
    expect(await realStop(STOP, "Bx95", null)).toEqual(STOP);
  });
});
