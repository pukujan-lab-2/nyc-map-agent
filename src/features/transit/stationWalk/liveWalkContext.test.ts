import { describe, expect, it } from "vitest";
import type { TransitAlert } from "../hooks";
import type { StaticSystem } from "../model";
import { computePlatformWait, resolveWalkNotices } from "./liveWalkContext";

const mockStat: StaticSystem = {
  system: "subway",
  routes: { R: { name: "R", short: "R", color: "#fccc0a", text: "#000" } },
  lines: { type: "FeatureCollection", features: [] },
  stations: {
    type: "FeatureCollection",
    features: [
      { type: "Feature", geometry: { type: "Point", coordinates: [-73.882, 40.7424] }, properties: { id: "G13", name: "Elmhurst Av", routes: "R" } },
      { type: "Feature", geometry: { type: "Point", coordinates: [-73.844, 40.721] }, properties: { id: "G08", name: "Forest Hills-71 Av", routes: "R" } },
      { type: "Feature", geometry: { type: "Point", coordinates: [-74.031, 40.623] }, properties: { id: "R45", name: "Bay Ridge-95 St", routes: "R" } },
    ],
  },
  shapes: {},
  stopM: { R: { G08: 0, G13: 3000, R45: 25000 } },
};

describe("computePlatformWait", () => {
  it("reports walk time and wait time when the next train is catchable", () => {
    const res = computePlatformWait({
      route: "R",
      streetDistM: 125, // 100 s
      indoorDistM: 58, // ~50 s
      elevatorsCount: 0,
      stairsCount: 2, // 20 s -> ~170 s walk (~3 min)
      arrivalTimesSec: [1000 + 360], // 6 min from now
      nowSec: 1000,
    });
    expect(res).not.toBeNull();
    expect(res!.walkMin).toBe(3);
    expect(res!.waitMin).toBe(3);
    expect(res!.missedMin).toBeNull();
    expect(res!.summary).toBe("~3 min walk · ~3 min wait on platform");
    expect(res!.compactSummary).toBe("~3m walk · ~3m wait");
  });

  it("warns when an earlier train will be missed and computes wait for the next one", () => {
    const res = computePlatformWait({
      route: "R",
      streetDistM: 125,
      indoorDistM: 58,
      elevatorsCount: 0,
      stairsCount: 2, // ~170 s walk + 15 s buffer = 185 s needed
      arrivalTimesSec: [1000 + 120, 1000 + 540], // misses 2 min train, catches 9 min train
      nowSec: 1000,
    });
    expect(res).not.toBeNull();
    expect(res!.missedMin).toBe(2);
    expect(res!.waitMin).toBe(6);
    expect(res!.summary).toContain("Misses 2 min R");
    expect(res!.summary).toContain("~6 min wait for next");
    expect(res!.compactSummary).toBe("Misses 2m R · ~6m wait");
  });

  it("returns null when no live arrivals are available", () => {
    expect(
      computePlatformWait({
        route: "R",
        streetDistM: 50,
        indoorDistM: 40,
        elevatorsCount: 0,
        stairsCount: 1,
        arrivalTimesSec: [],
        nowSec: 1000,
      }),
    ).toBeNull();
  });
});

describe("resolveWalkNotices", () => {
  it("switches effectiveDirection when a platform-change alert moves trains to the opposite platform", () => {
    const alerts: TransitAlert[] = [
      {
        id: "plat-1",
        kind: "planned",
        routes: ["R"],
        stops: ["G13", "G13S"],
        text: "All downtown [R] trains at Elmhurst Av board from the uptown platform.",
        changes: [
          {
            alertId: "plat-1",
            route: "R",
            kind: "platform",
            names: ["Elmhurst Av"],
            toward: "Downtown",
            platform: "Uptown",
            notice: "Downtown trains board from the Uptown-bound platform",
          },
        ],
      } as unknown as TransitAlert,
    ];
    const res = resolveWalkNotices({
      alerts,
      stat: mockStat,
      stopIds: ["G13"],
      route: "R",
      direction: "S",
    });
    expect(res.effectiveDirection).toBe("N");
    expect(res.platformNotice).toContain("Platform change:");
    expect(res.skipNotice).toBeNull();
  });

  it("surfaces a warning when a line skips the station in the requested direction", () => {
    const alerts: TransitAlert[] = [
      {
        id: "skip-1",
        kind: "planned",
        routes: ["R"],
        stops: ["G13"],
        text: "Downtown [R] skips Elmhurst Av.",
        changes: [
          {
            alertId: "skip-1",
            route: "R",
            kind: "skip",
            names: ["Elmhurst Av"],
            toward: "Downtown",
            notice: "Skipped Downtown-bound",
          },
        ],
      } as unknown as TransitAlert,
    ];
    const res = resolveWalkNotices({
      alerts,
      stat: mockStat,
      stopIds: ["G13"],
      route: "R",
      direction: "S",
    });
    expect(res.skipNotice).toContain("MTA notice:");
  });
});
