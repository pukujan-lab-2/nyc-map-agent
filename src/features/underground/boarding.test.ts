import { expect, it } from "vitest";
import { departure, type Departure } from "./boarding";
import type { Pos } from "@/lib/geo/walkFix";

const track: Pos[] = [[0, 0], [0, .01]];
const fix = (m: number, s: number, speed: number | null = 10, east = 0) => ({
  status: "on" as const, coords: { lon: east / 111320, lat: m / 111320 }, speed, accuracy: 8, fixAt: s*1000,
});
function replay(...samples: ReturnType<typeof fix>[]) {
  return samples.reduce<Departure | null>((p, f) => departure(p, track, f, f.fixAt), null);
}
const platform = fix(0, 1, 0);
it("starts after walking, waiting and sustained acceleration along the route", () => {
  expect(replay(fix(-10, 0, 1), platform, fix(25,5,6), fix(65,9), fix(120,13))?.boarded).toBe(true);
});
it("can use distances when the browser omits speed", () => {
  expect(replay(platform, ...[1,2,3].map(i => fix(i*40, 1+i*5, null)))?.boarded).toBe(true);
});
it("rejects a jump, repeated timestamps, a walk, reverse travel and a parallel street", () => {
  for (const path of [
    [fix(250,2),fix(300,7),fix(350,12)],
    [fix(40,5),fix(80,5),fix(130,5)],
    [fix(10,6,2),fix(20,11,2),fix(30,16,2)],
    [fix(-40,6),fix(-80,11),fix(-120,16)],
    [fix(40,6,8,90),fix(80,11,8,90),fix(120,16,8,90)],
    [fix(40,6),fix(80,11),fix(120,50)],
    [fix(40,6),fix(80,11),{ ...fix(120,16), accuracy: 200 }],
  ]) expect(replay(platform,...path)?.boarded).not.toBe(true);
});
it("does not start from a moving vehicle or stale fix", () => {
  expect(replay(fix(5,1),fix(45,5),fix(85,9),fix(125,13))).toBeNull();
  expect(departure(null,track,platform,30000)).toBeNull();
});

it("detects the planned M toward Jackson Heights and rejects movement toward Grand Av", () => {
  // Synthetic fixes between the station positions in the subway catalog.
  const elmhurst: Pos = [-73.88202, 40.74245];
  const jackson: Pos = [-73.89134, 40.74664];
  const grand: Pos = [-73.87722, 40.73702];
  const run = (to: Pos) => [0, .04, .1, .17].reduce<Departure | null>((state, f, i) => {
    const sample = fix(0, 1 + 4*i, i ? 11 : 0);
    sample.coords = { lon: elmhurst[0] + f*(to[0]-elmhurst[0]), lat: elmhurst[1] + f*(to[1]-elmhurst[1]) };
    return departure(state, [elmhurst, jackson], sample, sample.fixAt);
  }, null);
  expect(run(jackson)?.boarded).toBe(true);
  expect(run(grand)?.boarded).not.toBe(true);
});
