import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { slimOutages } from "./outages";
import { findCorner } from "../agent/corner";
import { placeOf, setCornerFinder, stationNear } from "./outagePlaces";

setCornerFinder(findCorner);

// Every elevator and escalator out on 2026-11-29, and the MTA's equipment list that day.
const live = JSON.parse(readFileSync(new URL("../../../src/features/transit/outageWalk.live.fixtures.json", import.meta.url), "utf8")) as { current: Array<Record<string, string>>; equipment: Array<Record<string, string>> };
const near = (a: [number, number] | undefined, b: [number, number]) => Boolean(a) && Math.abs(a![0] - b[0]) < 0.0006 && Math.abs(a![1] - b[1]) < 0.0006;

describe("where an elevator outage's street places are (42 St-Port Authority, 2026-11-29)", () => {
  const pa = slimOutages(live.current, live.equipment, [], stationNear).find((o) => o.id === "EL290X")!;

  it("ties the broken inside elevator to the street elevator above it by the level they share", () => {
    expect(pa.above?.map((a) => [a.id, a.via])).toEqual([["EL291X", "intermediate landing"]]);
    expect(pa.above?.[0].serving).toMatch(/^8th Ave & 44 St entrance \(SW corner\)/);
    // A plain "mezzanine" is the whole complex's: Times Sq's street elevators are not above this one.
    expect(pa.above!.map((a) => a.id)).not.toContain("EL280X");
  });

  it("places that street elevator at the southwest corner of 8 Av and 44 St", () => {
    expect(near(pa.aboveAt?.EL291X, [-73.989, 40.7585])).toBe(true);
  });

  it("names and places the station's other street elevators, the Port Authority's among them", () => {
    const terminal = pa.ways?.find((w) => w.place === "Port Authority Bus Terminal");
    expect(terminal).toBeTruthy();
    // Mid-block on 8 Av between 41 St and 42 St.
    expect(near(terminal!.at, [-73.99004, 40.75691])).toBe(true);
    // Never the broken one, nor the one above it.
    expect(pa.ways!.map((w) => w.id)).not.toContain("EL290X");
    expect(pa.ways!.map((w) => w.id)).not.toContain("EL291X");
  });

  it("names the other street elevators even without the station's position", () => {
    const bare = slimOutages(live.current, live.equipment).find((o) => o.id === "EL290X")!;
    expect(bare.ways?.some((w) => w.place === "Port Authority Bus Terminal" && !w.at)).toBe(true);
  });
});

describe("placing the MTA's street words", () => {
  const herald = stationNear(["D17"])!;
  it("reads a corner written either way, and 6 Av by its other name", () => {
    expect(placeOf("6th Ave & 32 St (SW corner)", herald)).toBeTruthy();
    expect(placeOf("Street (SE corner of 6th Ave and 32 St)", herald)).toBeTruthy();
  });
  it("finds nothing far from the station rather than a street of the same name elsewhere", () => {
    // 8 Av and 44 St is in Manhattan and in Brooklyn: near Herald Sq only the Manhattan one is 1 km off, too far.
    expect(placeOf("8th Ave & 44 St (SW corner)", herald)).toBeNull();
  });
});
