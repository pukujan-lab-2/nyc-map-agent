import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { trip as tripSchema } from "./schema";
import { selectAlternative } from "./TripSummary";
import { routeOptions, tripSteps } from "./tripOptions";

// Elmhurst Hospital to Luna Park as the live planner gave it on 2026-11-29: the F all the way, or the R then the Q.
const elmhurst = tripSchema.parse(JSON.parse(readFileSync(new URL("../../../e2e/fixtures/agent-trip-elmhurst-coney.json", import.meta.url), "utf8")));

describe("route options, as Google Maps' transit directions list them (owner, 2026-11-29)", () => {
  it("lists the trip and its alternatives, fastest first, with lines, times, walking and where you change", () => {
    const [f, rq] = routeOptions(elmhurst);
    expect(f.rides.map((r) => r.route)).toEqual(["F"]);
    expect(f.fastest).toBe(true);
    expect([f.departs, f.arrives, f.minutes]).toEqual(["09:12", "10:47", 95]);
    expect(f.walkMinutes).toBe(18);
    expect(f.transfers).toEqual([]);
    expect(rq.rides.map((r) => r.route)).toEqual(["R", "Q"]);
    expect(rq.transfers).toEqual(["57 St-7 Av"]);
    expect(rq.fastest).toBe(false);
    // The F has fewer changes, so the R and Q is not marked for it.
    expect(rq.fewerTransfers).toBe(false);
  });

  it("keeps the rows in the same order whichever one is picked", () => {
    const picked = selectAlternative(elmhurst, elmhurst.alternatives[0]);
    expect(picked.legs.filter((l) => l.kind === "ride").map((l) => l.kind === "ride" && l.route)).toEqual(["R", "Q"]);
    expect(routeOptions(picked).map((o) => o.trip.id)).toEqual(routeOptions(elmhurst).map((o) => o.trip.id));
  });

  it("marks fewer transfers and step-free when they apply", () => {
    const portal = { lon: -73.98, lat: 40.58, label: "Elevator", type: "Elevator", elevatorOnly: true, outage: null, note: null, stepFree: true };
    const exit = { kind: "exit" as const, station: { id: "D42", name: "W 8 St-NY Aquarium", lon: -73.976, lat: 40.576 }, portal, label: "Take the elevator" };
    // The fastest changes once; a slower one goes straight there by elevators.
    const rq = elmhurst.alternatives[0];
    const fast = { ...rq, id: "fast", arriveIso: "2026-11-29T10:40" };
    const slow = { ...elmhurst, id: "slow", alternatives: [], legs: elmhurst.legs.map((l) => (l.kind === "exit" ? exit : l)) };
    const options = routeOptions({ ...slow, alternatives: [fast] });
    expect(options.map((o) => o.trip.id)).toEqual(["fast", "slow"]);
    expect(options[1].fewerTransfers).toBe(true);
    expect(options[1].stepFree).toBe(true);
    expect(options[0].stepFree).toBe(false);
  });
});

describe("the picked route's steps", () => {
  it("says where to board, toward where, how many stops, where to change and where to get off", () => {
    const steps = tripSteps(elmhurst.alternatives[0]);
    expect(steps.map((s) => s.text)).toEqual([
      "Walk to Elmhurst Av",
      "Board the R at Elmhurst Av",
      "Change to the Q at 57 St-7 Av",
      "Use the W exit on M Berger Place at W 8 St-NY Aquarium",
      "Walk from W 8 St-NY Aquarium to LUNA PARK HOUSES, Brooklyn, NY",
    ]);
    expect(steps[1].detail).toBe("Toward Bay Ridge-95 St · 10 stops · 21 min · get off at 57 St-7 Av");
    expect(steps[2].detail).toBe("Toward Coney Island-Stillwell Av · 23 stops · 54 min · get off at W 8 St-NY Aquarium");
    expect(steps[0].detail).toBe("8 min");
    // Each step carries the leg the map shows when it is tapped.
    expect(steps.every((s) => s.leg)).toBe(true);
    expect(steps[1].ride?.route).toBe("R");
  });
});
