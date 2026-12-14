import { describe, expect, it } from "vitest";
import { summarizeBusBunching, summarizeTerminalHolds, type LiveBusPos } from "./liveTelemetry";
import type { TransitTrip } from "./routes";

const NOW = 1_797_000_000;

describe("liveTelemetry", () => {
  it("flags only genuine overdue origin holds (180..3600s) and ignores scheduled layovers or stale ghosts", () => {
    const trips: TransitTrip[] = [
      // Scheduled layover 60s in the future -> quiet
      { id: "sched", route: "F", dir: 0, origin: true, stops: [["F01N", NOW + 60], ["F02N", NOW + 240]] },
      // Overdue origin by 240s -> counted
      { id: "held", route: "A", dir: 1, origin: true, stops: [["A02S", NOW - 240], ["A03S", NOW + 60]] },
      // Non-origin mid-line train -> ignored by terminal hold counter
      { id: "mid", route: "C", dir: 0, origin: false, stops: [["A32N", NOW - 300], ["A31N", NOW - 120]] },
      // Stale ghost (> 3600s overdue) -> ignored
      { id: "ghost", route: "G", dir: 0, origin: true, stops: [["G22N", NOW - 5000], ["G24N", NOW + 120]] },
    ];

    const res = summarizeTerminalHolds(trips, NOW);
    expect(res.count).toBe(1);
    expect(res.routes).toEqual(["A"]);
    expect(res.maxOverdueSec).toBe(240);
    expect(res.top).toEqual([{ route: "A", stopId: "A02S", overdueSec: 240 }]);
  });

  it("detects nose-to-tail bus bunching (8..220m) in same route/dir while filtering parked duplicates and opposite dirs", () => {
    const baseLat = 40.7282;
    const baseLon = -73.7949;
    // +0.00054 deg lat ~ 60m north
    const buses: LiveBusPos[] = [
      { id: "b1", route: "Q58", dir: 0, lat: baseLat, lon: baseLon, next: "MTA_501", t: NOW - 20 },
      { id: "b2", route: "Q58", dir: 0, lat: baseLat + 0.00054, lon: baseLon, next: "MTA_502", t: NOW - 15 },
      // Parked pair 2m apart on another route -> ignored (< 8m)
      { id: "p1", route: "B62", dir: 0, lat: baseLat, lon: baseLon, next: "MTA_401", t: NOW - 10 },
      { id: "p2", route: "B62", dir: 0, lat: baseLat + 0.000018, lon: baseLon, next: "MTA_401", t: NOW - 10 },
      // Opposite direction 40m away on Q58 -> ignored (dir = 1)
      { id: "b4", route: "Q58", dir: 1, lat: baseLat + 0.00036, lon: baseLon, next: "MTA_599", t: NOW - 10 },
      // Stale bus > 180s old -> ignored
      { id: "b5", route: "B44", dir: 0, lat: baseLat, lon: baseLon, next: "MTA_301", t: NOW - 300 },
      { id: "b6", route: "B44", dir: 0, lat: baseLat + 0.00054, lon: baseLon, next: "MTA_302", t: NOW - 250 },
    ];

    const res = summarizeBusBunching(buses, NOW);
    expect(res.activeBuses).toBe(5);
    expect(res.bunchedPairs).toBe(1);
    expect(res.bunchedRoutes).toEqual(["Q58"]);
    expect(res.top).toEqual([{ route: "Q58", dir: 0, bunchedPairs: 1 }]);
  });
});
