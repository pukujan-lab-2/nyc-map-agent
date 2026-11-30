import { describe, expect, it } from "vitest";
import { nyLocal, pickerStart, replanOf, whenLabel, whenOfTrip } from "./tripWhen";
import { selectAlternative } from "./TripSummary";
import tripJson from "../../../e2e/fixtures/agent-trip.json";
import { trip as tripSchema } from "./schema";

// 5:07 PM in New York on Sunday 29 November 2026 (EST, UTC-5).
const now = new Date("2026-11-29T22:07:00Z");

describe("the trip sheet's time control", () => {
  it("reads New York time whatever the browser's zone", () => {
    expect(nyLocal(now)).toBe("2026-11-29T17:07");
  });

  it("says Leave now, Depart or Arrive by, with the day when it is not today", () => {
    expect(whenLabel(undefined, now)).toBe("Leave now");
    expect(whenLabel({ kind: "now" }, now)).toBe("Leave now");
    expect(whenLabel({ kind: "depart", at: "2026-11-29T18:15" }, now)).toBe("Depart 6:15 PM");
    expect(whenLabel({ kind: "arrive", at: "2026-11-30T09:00" }, now)).toBe("Arrive by 9:00 AM tomorrow");
    expect(whenLabel({ kind: "depart", at: "2026-12-03T00:05" }, now)).toBe("Depart 12:05 AM Thu, Dec 3");
  });

  it("opens the picker on the trip's time, else the next quarter hour", () => {
    expect(pickerStart({ kind: "arrive", at: "2026-11-30T09:00" }, now)).toBe("2026-11-30T09:00");
    expect(pickerStart({ kind: "now" }, now)).toBe("2026-11-29T17:15");
  });

  it("plans the same two places again, and keeps the time when another route is picked", () => {
    const t = { ...tripSchema.parse(tripJson), when: { kind: "arrive" as const, at: "2026-11-30T09:00" } };
    expect(replanOf(t, { kind: "now" })).toEqual({ from: { label: t.origin.label, at: t.origin.at }, to: { label: t.destination.label, at: t.destination.at }, when: { kind: "now" } });
    expect(whenOfTrip({})).toEqual({ kind: "now" });
    const alt = t.alternatives[0];
    if (alt) expect(selectAlternative(t, alt).when).toEqual(t.when);
  });
});
