import { describe, expect, it } from "vitest";
import { initialOff, initialSteady, metresApart, nearestOnRoute, offRouteStep, snapToRoute, steadyFix, type Pos, type SteadyState } from "./walkFix";

// Roosevelt Av at 90 St, Elmhurst, where the owner walked to a restroom on 2026-11-29.
const HERE: Pos = [-73.8767, 40.7484];
const east = (p: Pos, m: number): Pos => [p[0] + m / (111_320 * Math.cos((p[1] * Math.PI) / 180)), p[1]];
const north = (p: Pos, m: number): Pos => [p[0], p[1] + m / 111_320];
const read = (p: Pos, accuracy: number, at: number) => ({ lon: p[0], lat: p[1], accuracy, at });
const run = (rs: Array<ReturnType<typeof read>>) => rs.reduce<SteadyState>((s, r) => steadyFix(s, r), initialSteady);

describe("which GPS readings a walk believes", () => {
  it("follows a walker reading by reading", () => {
    const s = run([read(HERE, 8, 0), read(east(HERE, 1.4), 8, 1000), read(east(HERE, 2.8), 9, 2000)]);
    expect(metresApart([s.good!.lon, s.good!.lat], east(HERE, 2.8))).toBeLessThan(0.5);
  });

  it("keeps the last good spot when the app comes back with a coarse reading 200 m off", () => {
    // Away 40 s in another app; iPhone's first reading back is a Wi-Fi guess.
    const s = run([read(HERE, 8, 0), read(north(HERE, 200), 150, 40_000)]);
    expect(s.good!.accuracy).toBe(8);
    expect(s.heldSince).toBe(40_000);
  });

  it("takes the first sure reading after coming back, wherever it is", () => {
    const s = run([read(HERE, 8, 0), read(north(HERE, 200), 150, 40_000), read(north(HERE, 60), 10, 43_000)]);
    expect(metresApart([s.good!.lon, s.good!.lat], north(HERE, 60))).toBeLessThan(0.5);
  });

  it("ignores a jump no walker could make in a second", () => {
    const s = run([read(HERE, 12, 0), read(east(HERE, 90), 35, 1000)]);
    expect(s.good!.accuracy).toBe(12);
  });

  it("does not hold a spot forever when GPS stays vague", () => {
    const s = run([read(HERE, 8, 0), read(north(HERE, 80), 120, 1000), read(north(HERE, 80), 120, 14_000)]);
    expect(s.good!.accuracy).toBe(120);
  });

  it("rejects a single 200 m 15 m-accuracy multipath bounce, but accepts two consecutive agreeing fixes", () => {
    const s1 = run([read(HERE, 8, 0), read(north(HERE, 200), 15, 1000)]);
    expect(metresApart([s1.good!.lon, s1.good!.lat], HERE)).toBeLessThan(1);
    const s2 = steadyFix(s1, read(north(HERE, 205), 15, 2000));
    expect(metresApart([s2.good!.lon, s2.good!.lat], north(HERE, 205))).toBeLessThan(1);
  });

  it("smoothly blends moderate 60 m urban-canyon fixes instead of freezing for 12 s", () => {
    const s = run([read(HERE, 10, 0), read(east(HERE, 20), 60, 5_000)]);
    const moved = metresApart([s.good!.lon, s.good!.lat], HERE);
    expect(moved).toBeGreaterThan(1);
    expect(moved).toBeLessThan(15);
  });
});

describe("drawing the rider on the route", () => {
  const route: Pos[] = [HERE, east(HERE, 200)];
  it("puts a spot 6 m off the street on it", () => {
    const p = north(east(HERE, 50), 6);
    expect(metresApart(snapToRoute(route, p, 10), east(HERE, 50))).toBeLessThan(0.5);
  });
  it("leaves a spot 40 m away where it is", () => {
    const p = north(east(HERE, 50), 40);
    expect(snapToRoute(route, p, 10)).toEqual(p);
  });
  it("measures how far off the route a spot is", () => {
    expect(nearestOnRoute(route, north(east(HERE, 50), 30)).metres).toBeCloseTo(30, 0);
  });
});

describe("when to fetch a new route from where the rider is", () => {
  it("waits until they have been well off the route for a few seconds", () => {
    let s = initialOff;
    let r = offRouteStep(s, { offBy: 60, away: false, accuracy: 10, at: 0 });
    expect(r.reroute).toBe(false);
    s = r.state;
    r = offRouteStep(s, { offBy: 70, away: false, accuracy: 10, at: 5_000 });
    expect(r.reroute).toBe(true);
  });

  it("reroutes when they keep walking away from the next turn, even along the route's street", () => {
    const a = offRouteStep(initialOff, { offBy: 5, away: true, accuracy: 10, at: 0 });
    expect(offRouteStep(a.state, { offBy: 5, away: true, accuracy: 10, at: 6_000 }).reroute).toBe(true);
  });

  it("never reroutes on a vague reading, or while back on the route", () => {
    expect(offRouteStep(initialOff, { offBy: 300, away: false, accuracy: 150, at: 0 }).state).toEqual(initialOff);
    const a = offRouteStep(initialOff, { offBy: 60, away: false, accuracy: 10, at: 0 });
    const back = offRouteStep(a.state, { offBy: 5, away: false, accuracy: 10, at: 3_000 });
    expect(offRouteStep(back.state, { offBy: 60, away: false, accuracy: 10, at: 6_000 }).reroute).toBe(false);
  });

  it("asks for at most one new route every 15 seconds", () => {
    let s = initialOff;
    const asked: number[] = [];
    for (let t = 0; t <= 30_000; t += 1_000) {
      const r = offRouteStep(s, { offBy: 80, away: false, accuracy: 10, at: t });
      s = r.state;
      if (r.reroute) asked.push(t);
    }
    expect(asked).toEqual([5_000, 20_000]);
  });
});
