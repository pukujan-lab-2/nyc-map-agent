import { describe, expect, it } from "vitest";
import { crossingAt, crossingLine, stopStreets } from "./crossing";
import { realStop } from "./busStops";

// Jerome Av at Bedford Park Blvd, the hybrid walk prototype's case: the Bx95 shuttle runs north up Jerome Av.
// 0.0001° of longitude is about 8.4 m here.
const STOP: [number, number] = [-73.89, 40.8737];
const NORTH: [number, number][] = [STOP, [-73.8901, 40.888]];
const SOUTH: [number, number][] = [STOP, [-73.8899, 40.86]];
const WEST_STAIR: [number, number] = [-73.8903, 40.8735];
const EAST_STAIR: [number, number] = [-73.8898, 40.8731];
const NAME = "Jerome Av/Bedford Park Blvd";

describe("crossing for the bus", () => {
  it("crosses Jerome Av from the west stair to a northbound stop, which is on the east side", () => {
    const c = crossingAt(WEST_STAIR, STOP, NORTH, NAME);
    expect(c).toEqual({ cross: true, side: "east", street: "Jerome Av", at: "Bedford Park Blvd" });
    expect(crossingLine(c!, "Bx95")).toBe("Cross Jerome Av at Bedford Park Blvd. The Bx95 stop is on the east side.");
  });

  it("stays on this side from the east stair", () => {
    const c = crossingAt(EAST_STAIR, STOP, NORTH, NAME);
    expect(c?.cross).toBe(false);
    expect(crossingLine(c!, "Bx95")).toBe("The Bx95 stop is on this side of Jerome Av, the east side.");
  });

  it("puts a southbound stop on the west side, so the west stair does not cross", () => {
    const c = crossingAt(WEST_STAIR, STOP, SOUTH, NAME);
    expect(c).toMatchObject({ cross: false, side: "west" });
  });

  it("goes by where the stop stands when it is off the route line", () => {
    // Drawn 10 m west of a northbound line: that is its side, whatever the kerb rule says.
    const west: [number, number] = [-73.89012, 40.8737];
    expect(crossingAt(WEST_STAIR, west, [[-73.89, 40.8737], [-73.89, 40.888]], NAME)).toMatchObject({ cross: false, side: "west" });
  });

  it("says only the side when the exit is on the street's line or nowhere near it", () => {
    expect(crossingAt([-73.89, 40.8733], STOP, NORTH, NAME)?.cross).toBeNull();
    const far = crossingAt([-73.88, 40.8737], STOP, NORTH, NAME);
    expect(far?.cross).toBeNull();
    expect(crossingLine(far!, "Bx95")).toBe("The Bx95 stop is on the east side of Jerome Av.");
  });

  it("names the street and the corner from the stop's name", () => {
    expect(stopStreets("Jerome Av/Bedford Park Blvd")).toEqual({ on: "Jerome Av", at: "Bedford Park Blvd" });
    expect(stopStreets("Woodlawn")).toEqual({ on: "Woodlawn", at: null });
  });
});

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
