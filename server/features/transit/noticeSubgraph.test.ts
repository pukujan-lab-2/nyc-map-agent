import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { StaticSystem } from "../../../src/features/transit/model";
import { buildAlertSubgraph, buildOutageSubgraph } from "./noticeSubgraph";

const sys = JSON.parse(readFileSync("public/transit/subway.json", "utf8")) as StaticSystem;

describe("noticeSubgraph", () => {
  it("surfaces shared lines (such as the 4 train at Bowling Green) for a 5 train suspension", () => {
    const g = buildAlertSubgraph({
      id: "lmm:planned_work:35982",
      kind: "planned",
      type: "Suspended",
      reroute: false,
      text: "No [5] trains between E 180 St and Bowling Green",
      description: "[5] trains run between Eastchester-Dyre Av and E 180 St.",
      agency: "MTASBWY",
      routes: ["5"],
      stops: ["420", "419", "418"],
      start: 0,
      end: 0,
      period: "Weekends",
      direction: "",
      directionIds: [],
      via: [],
      skipNames: [],
      changes: [],
      replacement: [],
      alternatives: [],
    }, "5", sys);

    const bowling = g.affected.find((s) => s.id === "420");
    expect(bowling).toBeDefined();
    expect(bowling!.otherLines).toContain("4");
    expect(g.validStationIds.has("420")).toBe(true);
    expect(g.validLines.has("4")).toBe(true);
  });

  it("includes nearby elevator-equipped stations for an outage group", () => {
    const g = buildOutageSubgraph([{
      id: "EL786",
      station: "Grand St",
      routes: ["L"],
      stops: ["L12"],
      equipment: "Elevator",
      serving: "Street to mezzanine",
      reason: "Repair",
      since: "",
      back: "",
      ada: "yes",
      alternative: "Use Bedford Av or Lorimer St.",
      from: 0,
      to: 0,
      upcoming: false,
    }], sys);

    expect(g.affected.map((s) => s.id)).toContain("L12");
    expect(g.nearbyAccessible.length).toBeGreaterThan(0);
    expect(g.nearbyAccessible.some((s) => s.hasElevator)).toBe(true);
  });
});
