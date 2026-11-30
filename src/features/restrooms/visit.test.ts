import { describe, expect, it } from "vitest";
import { ASK_AFTER_MS, AWAY_AFTER_MS, FORGET_MS, visitDue, type Visit } from "./visit";

// Jollibee, 1500 Broadway, where the owner arrived at 10:47 PM on 2026-11-29.
const jollibee: Visit = { id: "shared:jollibee|1500 broadway street, times sq", name: "Jollibee", lon: -73.98588, lat: 40.75689, arrivedAt: 1_000_000 };
const at = (min: number) => jollibee.arrivedAt + min * 60_000;
const north = (m: number) => ({ lon: jollibee.lon, lat: jollibee.lat + m / 111_320 });

describe("when the restroom reminder comes", () => {
  it("waits while they are still there, then asks after ten minutes", () => {
    expect(visitDue(jollibee, at(5), north(5))).toBe("wait");
    expect(visitDue(jollibee, jollibee.arrivedAt + ASK_AFTER_MS, north(5))).toBe("ask");
  });
  it("asks sooner once they have walked away", () => {
    expect(visitDue(jollibee, jollibee.arrivedAt + AWAY_AFTER_MS, north(150))).toBe("ask");
  });
  it("does not take GPS wander at the door, or leaving in the first minute, for walking away", () => {
    expect(visitDue(jollibee, at(3), north(40))).toBe("wait");
    expect(visitDue(jollibee, at(1), north(150))).toBe("wait");
    expect(visitDue(jollibee, at(3), null)).toBe("wait");
  });
  it("forgets a visit nobody came back to that day", () => {
    expect(visitDue(jollibee, jollibee.arrivedAt + FORGET_MS + 1, null)).toBe("forget");
  });
});
