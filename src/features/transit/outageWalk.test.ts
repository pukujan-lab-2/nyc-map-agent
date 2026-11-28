import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { slimOutages } from "../../../server/features/transit/outages";
import { lineNotices } from "./lineNotices";
import { outageGroups, outageWalk } from "./outageWalk";
import type { StaticSystem } from "./model";

const sys = JSON.parse(readFileSync("public/transit/subway.json", "utf8")) as StaticSystem;
// The MTA's elevator feeds as they stood on 2026-11-27 (elevatorWalk.fixtures.json), read at noon that day.
const saved = JSON.parse(readFileSync(new URL("./elevatorWalk.fixtures.json", import.meta.url), "utf8")) as { current: Array<Record<string, string>>; equipment: Array<Record<string, string>> };
const today = slimOutages(saved.current, saved.equipment);
const NOON = Date.UTC(2026, 10, 27, 17) / 1000;
const at = (station: string) => today.filter((o) => o.station === station);
const yankee = at("161 St-Yankee Stadium");
const walk = (pick: string | null, list = yankee) => outageWalk(list, sys, pick, NOON)!;
const key = (label: string, list = yankee) => walk(null, list).journeys.find((j) => j.label === label)!.key;
const texts = (label: string, list = yankee) => walk(key(label, list), list).steps.map((s) => s.text);

// The prototype's walk (docs/design/notice-walks-preview.html, both elevators out), with our data's corners.
describe("161 St-Yankee Stadium, as the prototype tells it", () => {
  it("says what is broken and where, then the stairs, then the step-free way", () => {
    expect(walk(null).steps.slice(0, 3).map((s) => s.text)).toEqual([
      "Two elevators are out at 161 St-Yankee Stadium. The street elevator, at the northeast corner of 161 St and River Av, should be back about 2 PM. The one between the B and D level and the 4 platforms should be back Monday about 3 AM.",
      "If you can use the stairs, nothing changes for you.",
      "If you need an elevator, here is the MTA's step-free way around it.",
    ]);
  });

  it("offers one journey per place to go, the street first and Manhattan last", () => {
    expect(walk(null).journeys.map((j) => j.label)).toEqual(["To the street", "To the B or D", "To the 4", "To Manhattan"]);
  });

  it("goes to the street on the 4 to 170 St, leaving by its elevator, then the Bx1 or Bx2 back", () => {
    expect(texts("To the street").slice(3)).toEqual([
      "Step-free from the 4 platform to the street: ride a Woodlawn-bound 4 to 170 St and leave the station by the elevator at the southeast corner of Jerome Av and East 170 St.",
      "Walk east to Grand Concourse and take a Mott Haven-bound Bx1 or Bx2 to Grand Concourse and E 161 St.",
    ]);
  });

  it("goes to the B or D from the street, naming the elevator at Tremont Av", () => {
    expect(texts("To the B or D").slice(3)).toEqual([
      "Step-free from the street to the B or D: the street elevator is out, so you can't get down to the trains here. Walk east along 161 St to Grand Concourse.",
      "Take a Riverdale-bound Bx1 or a Kingsbridge Heights-bound Bx2 to Tremont Av, where the B and D stop. There, use the elevator at East Tremont Av and Grand Concourse.",
    ]);
  });

  it("says where our data has no elevator entrance (Mosholu Pkwy)", () => {
    expect(texts("To the 4").at(-1)).toContain("Our data has no elevator entrance at Mosholu Pkwy.");
  });

  it("heads to Manhattan by Metro-North with a Reduced-Fare card", () => {
    expect(texts("To Manhattan").slice(3)).toEqual([
      "Heading to Manhattan from the street: the street elevator is out, so you can't get down to the trains here. With a Reduced-Fare card, Metro-North is a step-free way instead. Walk south on River Av to 157 St, then west to the Yankees-E 153 St station.",
      "Show your Reduced-Fare card to the conductor and ride a Grand Central-bound train at no extra cost.",
      "Change at 125 St or Grand Central-42 St for the subway. Our data has more than one 125 St, so the map can't show which.",
    ]);
  });

  it("speaks the full forms", () => {
    expect(walk(key("To the B or D")).steps[3].say).toBe("Step-free from the street to the B or D: the street elevator is out, so you can't get down to the trains here. Walk east along 161st Street to Grand Concourse.");
  });

  it("points each step at its entrance: the broken one first, then the one to use", () => {
    const w = walk(key("To the street"));
    expect(w.steps[0].entrance).toMatchObject({ at: [-73.92564, 40.828], state: "closed" });
    expect(w.steps[1].map.entrances?.some((e) => e.state === "use")).toBe(true); // the stairs, as usual
    expect(w.steps[3].entrance).toMatchObject({ at: [-73.91765, 40.84008], state: "use" });
    expect(sys.entrances!.features[Number(w.steps[3].entrance!.id)].geometry.coordinates).toEqual([-73.91765, 40.84008]);
    expect(w.steps[3].map.ride).toEqual({ line: "4", from: "D11", to: "412", toward: "Woodlawn-bound" });
    expect(w.steps[4].map.bus?.map((b) => b.route)).toEqual(["Bx1", "Bx2"]);
    // After the last step the map frames the whole walk.
    expect(w.overview.stations).toEqual(expect.arrayContaining(["D11", "412"]));
  });
});

describe("other live outages", () => {
  it("tells one inside elevator by its levels", () => {
    expect(walk(null, at("34 St-Penn Station")).steps[0].text).toBe("The elevator between the uptown C and E platform and the lower mezzanine at 34 St-Penn Station is out. It should be back Tuesday about 5 PM.");
  });

  it("finds the street elevator's own entrance where the station has two (57 St-7 Av)", () => {
    expect(walk(null, at("57 St-7 Av")).steps[0].entrance).toMatchObject({ at: [-73.98075, 40.76418], state: "closed" });
  });

  it("says when the elevator's entrance is not in our data (49 St)", () => {
    expect(walk(null, at("49 St")).steps[0].text).toContain("Its entrance is not in our data.");
  });

  it("says so when the MTA gives no detour (61 St-Woodside)", () => {
    const w = walk(null, at("61 St-Woodside"));
    expect(w.journeys).toEqual([]);
    expect(w.steps.at(-1)!.text).toBe("The MTA gives no step-free way around it.");
  });

  it("opens a walk for every elevator outage out that day", () => {
    for (const list of outageGroups(today.filter((o) => o.equipment === "Elevator"))) {
      const w = outageWalk(list, sys, null, NOON)!;
      expect(w.steps.length).toBeGreaterThanOrEqual(3);
      for (const s of w.steps) expect(s.text).toMatch(/^[A-Z0-9].*[.!?]$/);
    }
  });

  it("groups outages as the line panel does, so the server makes the same walks", () => {
    const panel = ["4", "B", "D", "7", "R", "A", "1"].flatMap((r) => lineNotices(r, [], today, sys).flatMap((n) => (n.outages ? [n.outages.map((o) => o.id).join(",")] : [])));
    const groups = new Set(outageGroups(today).map((l) => l.map((o) => o.id).join(",")));
    for (const g of panel) expect(groups.has(g)).toBe(true);
  });
});
