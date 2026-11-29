import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blendCam, EYE_BLEND_S, eyeRig, hybridView, LOOK_AHEAD_M, RIDE_PITCH, RIDE_WINDOW_M, RIDE_WINDOW_STOPS, rideFrame, rideHeading, rideWindowAt, rideWindows, type Cam } from "./tripCamera";
import { along, buildTimeline, depthAt, moveAt, waitAt, wallSeconds, type Segment } from "./flythrough";
import { withStairs, type StationInside } from "./stationStairs";
import type { LngLatTuple, Trip } from "./schema";

const O: LngLatTuple = [-74.0, 40.71];
const kx = 111_320 * Math.cos((O[1] * Math.PI) / 180);
const P = (x: number, y: number): LngLatTuple => [O[0] + x / kx, O[1] + y / 111_320];
const metresEast = (p: LngLatTuple) => (p[0] - O[0]) * kx;
const metresNorth = (p: LngLatTuple) => (p[1] - O[1]) * 111_320;

const seg = (over: Partial<Segment>): Segment => ({ kind: "walk", label: "", coords: [P(0, 0), P(10, 0)], realS: 60, underground: false, callouts: [], ...over });

describe("hybridView", () => {
  it("is Street on the street and through a station we have the inside of, 3D everywhere else", () => {
    expect(hybridView(seg({}))).toBe("street");
    expect(hybridView(seg({ underground: true }))).toBe("3d"); // a transfer inside the station
    expect(hybridView(seg({ kind: "ride" }))).toBe("3d");
    expect(hybridView(seg({ kind: "ride", mode: "bus" }))).toBe("3d");
    expect(hybridView(seg({ kind: "drive" }))).toBe("3d");
    expect(hybridView(seg({ kind: "descend", depths: [0, -5] }))).toBe("3d"); // stairs, but no inside: 3D
    expect(hybridView(seg({ kind: "ascend", inside: {} as Segment["inside"] }))).toBe("street"); // Fulton St's walk
  });

  // The hybrid walk prototype (owner, 2026-11-28): uptown 4 to Bedford Park Blvd, the Bx95 to Woodlawn, then the 4 again.
  it("plays train, walk, bus, walk, train as 3D, Street, 3D, Street, 3D", () => {
    const st = { id: "405", name: "Bedford Park Blvd", lon: -73.8901, lat: 40.8734 };
    const wl = { id: "401", name: "Woodlawn", lon: -73.8783, lat: 40.8862 };
    const portal = (lon: number, lat: number) => ({ lon, lat, label: "SW exit", type: "Stair", elevatorOnly: false, outage: null, note: null });
    const trip = {
      legs: [
        { kind: "ride", route: "4", label: "4 train", coords: [[-73.9076, 40.8534], [st.lon, st.lat]], durationS: 600, stops: [], underground: false, geometrySource: "gtfs-shape", mode: "subway" },
        { kind: "exit", station: st, portal: portal(-73.8903, 40.8735), label: "Use the SW exit at Bedford Park Blvd" },
        { kind: "walk", label: "Walk to the Bx95 stop. Cross Jerome Av", coords: [[-73.8903, 40.8735], [-73.89, 40.8737]], durationS: 120, distanceM: 40, turns: [] },
        { kind: "ride", route: "Bx95", label: "Bx95 bus", coords: [[-73.89, 40.8737], [-73.8785, 40.8866]], durationS: 900, stops: [], underground: false, geometrySource: "gtfs-shape", mode: "bus" },
        { kind: "walk", label: "Walk to Woodlawn", coords: [[-73.8785, 40.8866], [-73.8786, 40.8859]], durationS: 60, distanceM: 70, turns: [] },
        { kind: "enter", station: wl, portal: portal(-73.8786, 40.8859), label: "Enter Woodlawn" },
        { kind: "ride", route: "4", label: "4 train", coords: [[wl.lon, wl.lat], [-73.8977, 40.8677]], durationS: 300, stops: [], underground: false, geometrySource: "gtfs-shape", mode: "subway" },
      ],
    } as unknown as Trip;
    expect(buildTimeline(trip).map((x) => `${x.kind}:${hybridView(x)}`)).toEqual([
      "ride:3d", "ascend:3d", "walk:street", "ride:3d", "walk:street", "descend:3d", "ride:3d",
    ]);
  });
});

describe("eyeRig", () => {
  it("stands 1.7 m up on the street and looks down the street ahead", () => {
    const r = eyeRig(O, 90);
    expect(r.eyeAlt).toBeCloseTo(1.7);
    expect(r.lookAlt).toBe(0);
    expect(metresEast(r.look)).toBeCloseTo(LOOK_AHEAD_M, 1);
    expect(metresNorth(r.look)).toBeCloseTo(0, 3);
    // 85° tilt at most, the map's ceiling outside street view.
    expect(90 - (Math.atan(r.eyeAlt / LOOK_AHEAD_M) * 180) / Math.PI).toBeLessThanOrEqual(85);
  });

  it("sinks at the top of the stairs, then rises behind the rider and looks down at them", () => {
    const top = eyeRig(O, 0, -0.5);
    expect(top.eyeAlt).toBeLessThan(1.7);
    expect(top.eyeAlt).toBeGreaterThan(0);
    const deep = eyeRig(O, 0, -10);
    expect(deep.eyeAlt).toBeGreaterThan(5);
    expect(metresNorth(deep.eye)).toBeLessThan(-10); // behind a rider facing north
    // The aim is on the ground, on the line from the eye to the rider below.
    expect(deep.lookAlt).toBe(0);
    const t = deep.eyeAlt / (deep.eyeAlt + 10);
    expect(metresNorth(deep.look)).toBeCloseTo(metresNorth(deep.eye) * (1 - t), 1);
  });

  it("never puts the eye below the street", () => {
    for (const z of [0, -0.5, -1, -1.5, -2, -3, -5, -10, -20]) expect(eyeRig(O, 45, z).eyeAlt).toBeGreaterThan(0);
  });

  it("stays with the rider in a station walked at eye level: no chase from above, and up onto an elevated platform", () => {
    const deep = eyeRig(O, 0, -10, false);
    expect(deep.eyeAlt).toBeLessThan(1.7);
    expect(metresNorth(deep.eye)).toBeCloseTo(0, 3);
    const up = eyeRig(O, 90, 10, false);
    expect(up.eyeAlt).toBeCloseTo(11.7);
    expect(up.lookAlt).toBe(10);
    expect(metresEast(up.look)).toBeCloseTo(LOOK_AHEAD_M, 1);
  });
});

describe("a station leg's wait on the platform", () => {
  const down = seg({ kind: "descend", depths: [0, -10], realS: 100, waitS: 25 });
  const up = seg({ kind: "ascend", depths: [-10, 0], realS: 100, waitS: 25 });

  it("walks down first, then stands on the platform for the train", () => {
    // A quarter of the time is less than the least wait on the way down, so it gets 30%.
    expect(moveAt(down, 0.35)).toBeCloseTo(0.5);
    expect(moveAt(down, 0.7)).toBe(1);
    expect(moveAt(down, 0.9)).toBe(1);
    expect(waitAt(down, 0.5)).toBeNull();
    expect(waitAt(down, 0.85)).toBeCloseTo(0.5);
  });

  it("gives a short wait enough of the leg to see the train come in", () => {
    const quick = seg({ kind: "descend", depths: [0, -10], realS: 200, waitS: 10 });
    expect(waitAt(quick, 0.69)).toBeNull();
    expect(waitAt(quick, 0.85)).toBeCloseTo(0.5);
  });

  it("watches the train pull out first, then walks up", () => {
    expect(moveAt(up, 0.1)).toBe(0);
    expect(moveAt(up, 0.625)).toBeCloseTo(0.5);
    expect(waitAt(up, 0.125)).toBeCloseTo(0.5);
    expect(waitAt(up, 0.5)).toBeNull();
  });

  it("walks the whole leg when there is no wait", () => {
    const plain = seg({ kind: "descend", depths: [0, -10] });
    expect(moveAt(plain, 0.4)).toBe(0.4);
    expect(waitAt(plain, 0.9)).toBeNull();
  });
});

describe("blendCam", () => {
  const a: Cam = { center: [0, 0], zoom: 15, pitch: 0, bearing: 350, elevation: 0 };
  const b: Cam = { center: [1, 1], zoom: 21, pitch: 85, bearing: 10, elevation: 0 };
  it("starts at one pose and ends at the other", () => {
    expect(blendCam(a, b, 0)).toEqual(a);
    expect(blendCam(a, b, 1).zoom).toBe(21);
    expect(blendCam(a, b, 1).bearing).toBeCloseTo(10);
  });
  it("turns the short way round", () => {
    expect(blendCam(a, b, 0.5).bearing).toBeCloseTo(0);
  });
});

describe("withStairs", () => {
  const station: StationInside = {
    ways: [
      { k: "steps", c: [P(2, 0), P(20, 0)], from: 0, to: -1 },
      { k: "steps", c: [P(20, 0), P(36, 0)], from: -1, to: -2 },
      { k: "platform", c: [P(40, -60), P(40, 60), P(44, 60), P(44, -60), P(40, -60)], from: -2, to: -2 },
    ],
  };
  const portal = (lon: number, lat: number) => ({ lon, lat, label: "SE entrance", type: "Stair", elevatorOnly: false, outage: null });
  const trip = {
    legs: [
      { kind: "walk", label: "Walk", coords: [P(-100, 0), P(0, 0)], durationS: 80, turns: [] },
      { kind: "enter", label: "Enter", station: { id: "A", name: "Fulton", lon: P(42, 0)[0], lat: P(42, 0)[1] }, portal: portal(...P(0, 0)) },
      { kind: "ride", route: "A", label: "Ride", coords: [P(46, 0), P(46, 2000)], durationS: 300, stops: [], underground: true, geometrySource: "gtfs-shape" },
      { kind: "exit", label: "Exit", station: { id: "B", name: "Far", lon: P(46, 2000)[0], lat: P(46, 2000)[1] }, portal: portal(...P(60, 2000)) },
      { kind: "walk", label: "Walk", coords: [P(60, 2000), P(60, 2100)], durationS: 80, turns: [] },
    ],
  } as unknown as Trip;

  it("sends the walk in down the station's steps to the platform, and leaves stations without data alone", () => {
    const segs = withStairs(buildTimeline(trip), { A: station });
    const down = segs[1];
    expect(down.kind).toBe("descend");
    expect(down.depths).toBeDefined();
    expect(down.coords).toHaveLength(down.depths!.length);
    expect(down.depths![0]).toBe(0);
    expect(down.depths!.at(-1)).toBe(-10);
    expect(down.coords.at(-1)).toEqual(P(46, 0)); // boards where the train stops
    expect(depthAt(down, 0)).toBe(0);
    expect(depthAt(down, 1)).toBe(-10);
    expect(depthAt(down, 0.3)).toBeLessThan(0);
    // Real stairs get time on screen at 10x.
    expect(wallSeconds(down, 10)).toBe(6);
    const up = segs[3];
    expect(up.kind).toBe("ascend");
    expect(up.depths).toBeUndefined();
    expect(hybridView(up)).toBe("3d");
  });

  it("climbs from the platform to the exit when the station has data", () => {
    const out = { ways: station.ways.map((w) => ({ ...w, c: w.c.map(([x, y]) => [x, y + 2000 / 111_320] as LngLatTuple) })) };
    const exitAt = P(0, 2000);
    const t = { ...trip, legs: trip.legs.map((l) => (l.kind === "exit" ? { ...l, portal: portal(...exitAt) } : l)) } as Trip;
    const up = withStairs(buildTimeline(t), { B: out })[3];
    expect(up.depths![0]).toBe(-10);
    expect(up.depths!.at(-1)).toBe(0);
    expect(up.coords.at(-1)).toEqual(exitAt);
  });
});

describe("the ride's still camera (owner, 2026-11-29: \"simulation too fast\")", () => {
  // Elmhurst Hospital to Luna Park on the F, as the live planner gave it: a walk, 46 minutes and 34 stops on the train, a walk.
  const elmhurst = JSON.parse(readFileSync(new URL("../../../e2e/fixtures/agent-trip-elmhurst-coney.json", import.meta.url), "utf8")) as Trip;
  const t = buildTimeline(elmhurst);
  const ride = t.find((s) => s.kind === "ride")!;
  const total = (segs: Segment[], speed: number) => segs.reduce((a, s) => a + wallSeconds(s, speed), 0);
  const len = (s: Segment) => {
    let m = 0;
    for (let i = 1; i < s.coords.length; i++) m += Math.hypot((s.coords[i][0] - s.coords[i - 1][0]) * 84_300, (s.coords[i][1] - s.coords[i - 1][1]) * 111_320);
    return m;
  };

  it("keeps each stop's place and name on the ride", () => {
    expect(ride.stops).toHaveLength(34);
    expect(ride.stops![0].name).toBe("21 St-Queensbridge");
    const fs = ride.stops!.map((x) => x.f);
    expect(fs).toEqual([...fs].sort((a, b) => a - b));
  });

  it("plays the whole trip in about 60 to 90 s at the default speed, the ride a second or less a stop", () => {
    expect(wallSeconds(ride, 10)).toBeCloseTo(28);
    // Before (2026-11-29) the ride took 10 s: 3.4 stops a second.
    expect(ride.stops!.length / wallSeconds(ride, 10)).toBeLessThan(1.3);
    // The station's stairs and walk add 6 to 60 s in the app; without them the rest is 56 s.
    expect(total(t, 10)).toBeGreaterThanOrEqual(50);
    expect(total(t, 10)).toBeLessThanOrEqual(90);
    // Walks keep their pace: 12 s each at 10x.
    expect(wallSeconds(t[0], 10)).toBe(12);
    expect(wallSeconds(t.at(-1)!, 10)).toBe(12);
  });

  it("shows a short ride in one still view", () => {
    const short = seg({ kind: "ride", coords: [P(0, 0), P(0, 2500)], stops: [{ f: 0.5, at: P(0, 1250), name: "Mid" }] });
    expect(rideWindows(short)).toEqual([{ f0: 0, f1: 1 }]);
  });

  it("shows a long ride a few stops at a time, end to end, with no gaps", () => {
    const w = rideWindows(ride);
    expect(w.length).toBeGreaterThanOrEqual(4);
    expect(w.length).toBeLessThanOrEqual(8);
    expect(w[0].f0).toBe(0);
    expect(w.at(-1)!.f1).toBe(1);
    for (let i = 1; i < w.length; i++) expect(w[i].f0).toBe(w[i - 1].f1);
    const m = len(ride);
    for (const x of w) {
      const inside = ride.stops!.filter((s) => s.f > x.f0 && s.f <= x.f1).length;
      expect(inside).toBeLessThanOrEqual(RIDE_WINDOW_STOPS + 2);
      expect((x.f1 - x.f0) * m).toBeLessThanOrEqual(RIDE_WINDOW_M * 1.6);
    }
  });

  it("holds the camera still within a stretch, so it moves only a few times in the whole ride", () => {
    const w = rideWindows(ride);
    let moves = 0;
    for (let f = 0, last = rideWindowAt(w, 0); f <= 1; f += 0.001) {
      const now = rideWindowAt(w, f);
      if (now !== last) moves++;
      last = now;
    }
    expect(moves).toBe(w.length - 1);
  });

  it("frames a stretch from above, tilted a little and turned so the train runs up the screen", () => {
    const w = rideWindows(ride);
    const heading = rideHeading(ride);
    // Queens to Coney Island runs south-west.
    expect(heading).toBeGreaterThan(180);
    expect(heading).toBeLessThan(270);
    for (const x of w) {
      const cam = rideFrame(ride, x, heading, 390, 520);
      expect(cam.pitch).toBe(RIDE_PITCH);
      expect(cam.pitch).toBeLessThan(50);
      expect(cam.bearing).toBe(heading);
      // High enough that kilometres of line fit; nothing like the low chase camera's z17.
      expect(cam.zoom).toBeGreaterThanOrEqual(11);
      expect(cam.zoom).toBeLessThanOrEqual(15.5);
      // The stretch's middle is near the view's middle.
      const mid = along(ride.coords, (x.f0 + x.f1) / 2);
      expect(Math.hypot((mid[0] - cam.center[0]) * 84_300, (mid[1] - cam.center[1]) * 111_320)).toBeLessThan(RIDE_WINDOW_M);
    }
    // A bigger clear area fits the same stretch closer in.
    expect(rideFrame(ride, w[0], heading, 900, 700).zoom).toBeGreaterThan(rideFrame(ride, w[0], heading, 320, 300).zoom);
  });

  it("eases between a ride and a walk over 1.5 s, never a cut", () => {
    expect(EYE_BLEND_S).toBe(1.5);
    const a: Cam = { center: P(0, 0), zoom: 22, pitch: 85, bearing: 10, elevation: 0 };
    const b: Cam = { center: P(3000, 3000), zoom: 13, pitch: RIDE_PITCH, bearing: 220, elevation: 0 };
    // Frame to frame at 60 fps the pose moves a little at a time; the bearing turns the short way.
    let prev = blendCam(a, b, 0);
    for (let i = 1; i <= 90; i++) {
      const c = blendCam(a, b, i / 90);
      expect(Math.abs(c.zoom - prev.zoom)).toBeLessThan(0.2);
      expect(Math.abs(((c.bearing - prev.bearing + 540) % 360) - 180)).toBeLessThan(4);
      prev = c;
    }
    expect(prev.bearing).toBeCloseTo(220);
  });
});
