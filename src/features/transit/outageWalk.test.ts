import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { slimOutages } from "../../../server/features/transit/outages";
import { lineNotices } from "./lineNotices";
import { outageGroups, outageWalk } from "./outageWalk";
import type { StaticSystem } from "./model";

const sys = JSON.parse(readFileSync("public/transit/subway.json", "utf8")) as StaticSystem;
// The MTA's elevator feeds as they stood on 2026-11-27 (elevatorWalk.fixtures.json).
const saved = JSON.parse(readFileSync(new URL("./elevatorWalk.fixtures.json", import.meta.url), "utf8")) as { current: Array<Record<string, string>>; equipment: Array<Record<string, string>> };
const today = slimOutages(saved.current, saved.equipment);
const yankee = today.filter((o) => o.station === "161 St-Yankee Stadium");
const texts = (pick: string | null) => outageWalk(yankee, sys, pick)!.steps.map((s) => s.text);

describe("outageWalk at 161 St-Yankee Stadium", () => {
  it("says what is broken, then that stairs riders are not affected, then the step-free way", () => {
    const w = outageWalk(yankee, sys, null)!;
    expect(w.steps[0].text).toMatch(/^2 elevators are out at 161 Street-Yankee Stadium\. The street elevator at the northeast corner of 161 St and River Ave is out\./);
    expect(w.steps[0].text).toContain("The elevator inside the station, from the B/D mezzanine to the Woodlawn-bound 4 platform");
    expect(w.steps[1].text).toBe("If you can use the stairs, nothing changes for you.");
    expect(w.steps[2].text).toBe("If you need an elevator, here is the MTA's step-free way around it.");
  });

  it("offers each journey the MTA gives, saying where the two ways to the B/D start", () => {
    expect(outageWalk(yankee, sys, null)!.journeys.map((j) => j.label)).toEqual([
      "To Manhattan", "To the B/D, from the street", "To the Woodlawn-bound 4", "To the street", "To the B/D, on the train", "To the 4",
    ]);
  });

  it("plays the picked journey: on the 4 to 170 St, then the Bx1 or Bx2 back to 161 St", () => {
    expect(texts("EL132:0").slice(3)).toEqual([
      "On the train, take a Woodlawn-bound 4 to 170 Street.",
      "Leave the station, then walk east to Grand Concourse.",
      "Take a Mott Haven-bound Bx1 or Bx2 bus to Grand Concourse and E 161 St.",
    ]);
    expect(texts("EL131:2").slice(3)).toEqual([
      "From the street, walk east along 161 St to Grand Concourse.",
      "Take a Riverdale-bound Bx1 or Bx2 bus to 170 St. Get off for 170 Street, Fordham Road or Mosholu Parkway.",
      "Accessible Manhattan-bound 4 service is also available at 170 St and Mosholu Pkwy.",
      "170 Street and Fordham Road have elevators. Mosholu Parkway: no elevator entrance in our data.",
    ]);
    expect(texts("EL132:2").at(-1)).toBe("149 Street-Hostos: no elevator entrance in our data.");
  });

  it("speaks the full forms", () => {
    const w = outageWalk(yankee, sys, "EL131:1")!;
    expect(w.steps[3].say).toBe("From the street, walk east along 161st Street to Grand Concourse.");
    expect(w.steps[4].say).toBe("Take a Riverdale-bound Bx1 or Bx2 bus to Tremont Avenue.");
  });

  it("puts on the map what each step names: the broken elevator, the ride, the bus, the working elevator", () => {
    const w = outageWalk(yankee, sys, "EL132:1")!;
    expect(w.steps[0].map.entrances).toEqual([{ station: "D11", id: null, at: [-73.92564, 40.828], state: "closed" }]);
    expect(w.steps[3].map.ride).toEqual({ line: "4", from: "D11", to: "412", toward: "Woodlawn-bound" });
    expect(w.steps[5].map.bus?.map((b) => b.route)).toEqual(["Bx1", "Bx2"]);
    expect(w.steps[6].map.entrances).toEqual([{ station: "D07", id: null, at: [-73.90547, 40.84974], state: "use" }]);
    // After the last step the map frames the whole detour.
    expect(w.overview.stations).toEqual(expect.arrayContaining(["D11", "412", "D07"]));
  });
});

describe("outageWalk elsewhere", () => {
  it("says so when the MTA gives no detour (61 St-Woodside)", () => {
    const w = outageWalk(today.filter((o) => o.station === "61 St-Woodside"), sys, null)!;
    expect(w.journeys).toEqual([]);
    expect(w.steps.at(-1)!.text).toBe("The MTA gives no step-free way around it.");
  });

  it("says when the elevator's entrance is not in our data (49 St)", () => {
    expect(outageWalk(today.filter((o) => o.station === "49 St"), sys, null)!.steps[0].text).toContain("Its entrance is not in our data.");
  });

  it("numbers journeys that read the same", () => {
    const labels = outageWalk(today.filter((o) => o.station === "49 St"), sys, null)!.journeys.map((j) => j.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("groups outages as the line panel does, so the server makes the same walks", () => {
    const panel = ["4", "B", "D", "7", "R"].flatMap((r) => lineNotices(r, [], today, sys).flatMap((n) => (n.outages ? [n.outages.map((o) => o.id).join(",")] : [])));
    const groups = new Set(outageGroups(today).map((l) => l.map((o) => o.id).join(",")));
    for (const g of panel) expect(groups.has(g)).toBe(true);
  });
});
