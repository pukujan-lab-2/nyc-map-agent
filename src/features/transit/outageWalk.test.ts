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
const walk = (list = yankee) => outageWalk(list, sys, NOON)!;
/** "I need step-free", then "Where are you going, step-free?": the way with this label. */
const choice = (label: string, list = yankee) => walk(list).ask!.choices[0].ask!.choices.find((c) => c.label === label)!;
const stairsStep = (list = yankee) => walk(list).ask!.choices[1].steps![0];
/** What is said, in order, for one way: what is out, the stairs line, then the way ("If you need an elevator…" first). */
const texts = (label: string, list = yankee) => [...walk(list).overview, stairsStep(list), ...choice(label, list).steps!].map((s) => s.text);

// The prototype's walk (docs/design/notice-walks-preview.html, both elevators out), with our data's corners.
describe("161 St-Yankee Stadium, as the prototype tells it", () => {
  it("says what is broken and where, then asks whether the rider needs an elevator", () => {
    const w = walk();
    expect(w.overview.map((s) => s.text)).toEqual([
      "Two elevators are out at 161 St-Yankee Stadium. The street elevator, at the northeast corner of 161 St and River Av, should be back about 2 PM. The one between the B and D level and the 4 platforms should be back Monday about 3 AM.",
    ]);
    expect(w.ask!.say.text).toBe("Do you need an elevator?");
    expect(w.ask!.choices.map((c) => c.label)).toEqual(["I need step-free", "Stairs are fine"]);
    expect(w.again.text).toBe("Anywhere else?");
  });

  it("stairs riders hear that nothing changes, and see the stair entrances", () => {
    const s = stairsStep();
    expect(s.text).toBe("If you can use the stairs, nothing changes for you.");
    expect(s.map.entrances?.filter((e) => e.state === "use").length).toBeGreaterThan(0);
  });

  it("step-free riders pick where they are going, the street first and Manhattan last", () => {
    const sf = walk().ask!.choices[0].ask!;
    expect(sf.say.text).toBe("Where are you going, step-free?");
    expect(sf.choices.map((c) => c.label)).toEqual(["To the street", "To the B or D", "To the 4", "To Manhattan", "Stairs are fine"]);
    // Each way starts as the prototype does.
    for (const c of sf.choices.slice(0, 4)) expect(c.steps![0].text).toBe("If you need an elevator, here is the MTA's step-free way around it.");
  });

  it("gives each detour its trip as legs, for the 3D and Street trip player", () => {
    expect(choice("To the B or D").trip).toEqual([
      { kind: "walk", from: { name: "the northeast corner of 161 St and River Av", station: "D11", entrance: { id: "883", at: [-73.92564, 40.828] } }, to: { name: "Grand Concourse" } },
      { kind: "bus", routes: [{ route: "Bx1", toward: "Riverdale-bound" }, { route: "Bx2", toward: "Kingsbridge Heights-bound" }], board: { name: "Grand Concourse" }, alight: [{ name: "Tremont Av", station: "D07", entrance: { id: "864", at: [-73.90547, 40.84974] } }] },
      { kind: "elevator", station: "D07", entrance: { id: "864", at: [-73.90547, 40.84974] }, way: "in" },
    ]);
    expect(choice("To the street").trip!.map((l) => l.kind)).toEqual(["ride", "elevator", "walk", "bus"]);
    expect(choice("To the street").trip![1]).toMatchObject({ kind: "elevator", station: "412", way: "out" });
    expect(choice("To Manhattan").trip!.map((l) => (l.kind === "walk" ? `walk to ${l.to.name}` : l.kind))).toEqual(["walk to 157 St", "walk to Yankees-E 153 St", "rail"]);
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
    expect(choice("To the B or D").steps![1].say).toBe("Step-free from the street to the B or D: the street elevator is out, so you can't get down to the trains here. Walk east along 161st Street to Grand Concourse.");
  });

  it("points each step at its entrance: the broken one first, then the one to use", () => {
    const w = walk();
    const steps = [...w.overview, stairsStep(), ...choice("To the street").steps!];
    expect(steps[0].entrance).toMatchObject({ at: [-73.92564, 40.828], state: "closed" });
    expect(steps[1].map.entrances?.some((e) => e.state === "use")).toBe(true); // the stairs, as usual
    expect(steps[3].entrance).toMatchObject({ at: [-73.91765, 40.84008], state: "use" });
    expect(sys.entrances!.features[Number(steps[3].entrance!.id)].geometry.coordinates).toEqual([-73.91765, 40.84008]);
    expect(steps[3].map.ride).toEqual({ line: "4", from: "D11", to: "412", toward: "Woodlawn-bound" });
    expect(steps[4].map.bus?.map((b) => b.route)).toEqual(["Bx1", "Bx2"]);
    // Between parts the map frames the whole walk.
    expect(w.whole.stations).toEqual(expect.arrayContaining(["D11", "412"]));
  });
});

describe("other live outages", () => {
  it("tells one inside elevator by its levels", () => {
    expect(walk(at("34 St-Penn Station")).overview[0].text).toBe("The elevator between the uptown C and E platform and the lower mezzanine at 34 St-Penn Station is out. It should be back Tuesday about 5 PM.");
  });

  it("finds the street elevator's own entrance where the station has two (57 St-7 Av)", () => {
    expect(walk(at("57 St-7 Av")).overview[0].entrance).toMatchObject({ at: [-73.98075, 40.76418], state: "closed" });
  });

  it("says when the elevator's entrance is not in our data (49 St)", () => {
    expect(walk(at("49 St")).overview[0].text).toContain("Its entrance is not in our data.");
  });

  it("says so when the MTA gives no detour (61 St-Woodside)", () => {
    const w = walk(at("61 St-Woodside"));
    expect(w.ask!.choices[0].steps!.map((s) => s.text)).toEqual(["The MTA gives no step-free way around it."]);
  });

  it("opens a walk for every elevator outage out that day", () => {
    for (const list of outageGroups(today.filter((o) => o.equipment === "Elevator"))) {
      const w = outageWalk(list, sys, NOON)!;
      const all = [...w.overview, ...(w.ask?.choices.flatMap((c) => [...(c.steps ?? []), ...(c.ask?.choices.flatMap((d) => d.steps ?? []) ?? [])]) ?? [])];
      expect(all.length).toBeGreaterThanOrEqual(2);
      for (const s of all) expect(s.text).toMatch(/^[A-Z0-9].*[.!?]$/);
    }
  });

  it("groups outages as the line panel does, so the server makes the same walks", () => {
    const panel = ["4", "B", "D", "7", "R", "A", "1"].flatMap((r) => lineNotices(r, [], today, sys).flatMap((n) => (n.outages ? [n.outages.map((o) => o.id).join(",")] : [])));
    const groups = new Set(outageGroups(today).map((l) => l.map((o) => o.id).join(",")));
    for (const g of panel) expect(groups.has(g)).toBe(true);
  });
});

// The escalators out on 2026-11-28 (escalatorWalk.fixtures.json), read at noon that day.
const esc = JSON.parse(readFileSync(new URL("./escalatorWalk.fixtures.json", import.meta.url), "utf8")) as { current: Array<Record<string, string>>; equipment: Array<Record<string, string>> };
const escalators = slimOutages(esc.current, esc.equipment);
const SAT = Date.UTC(2026, 10, 28, 17) / 1000;
const escWalk = (station: string) => outageWalk(escalators.filter((o) => o.station === station), sys, SAT)!;

describe("escalator outages", () => {
  it("125 St (1): says what is out, then asks into the station or out to the street", () => {
    const w = escWalk("125 St");
    expect(w.overview.map((s) => s.text)).toEqual([
      "The escalator from the southwest corner of 125 St and Broadway to the mezzanine at 125 St is out. It should be back on December 21. Our data can't tell which escalator entrance it is, so only the ways in that are surely working are named.",
    ]);
    expect(w.ask!.say.text).toBe("Where are you going?");
    expect(w.ask!.choices.map((c) => c.label)).toEqual(["Into the station", "Out to the street"]);
  });

  it("names each other way in by corner, and leaves out every escalator that could be the broken one", () => {
    const [into, out] = escWalk("125 St").ask!.choices;
    expect(into.steps!.map((s) => s.text)).toEqual([
      "Use the escalator at the northwest corner of West 125 St and Old Broadway.",
      "Or the stairs at West 125 St and Broadway.",
    ]);
    expect(out.steps!.map((s) => s.text)).toEqual([
      "Leave by the escalator at the northwest corner of West 125 St and Old Broadway.",
      "Or leave by the stairs at West 125 St and Broadway.",
    ]);
    // Each step points the map at its entrance.
    expect(into.steps!.map((s) => s.entrance?.at)).toEqual([[-73.95844, 40.81516], [-73.95837, 40.81526]]);
  });

  it("pins the broken escalator when its corner is clear, and names the elevator only where our data has one", () => {
    const w = escWalk("Sutphin Blvd-Archer Av-JFK Airport");
    expect(w.overview[0].entrance?.state).toBe("closed");
    expect(w.ask!.choices[0].steps![0].text).toBe("Use the elevator at the southwest corner of Archer Av and Sutphin Blvd.");
  });

  it("an escalator inside the station: the stairs instead, and no route is claimed", () => {
    expect(escWalk("5 Av/53 St").overview.map((s) => s.text)).toEqual([
      "The escalator between the downtown platform and the mezzanine at 5 Av/53 St is out. It should be back on December 31.",
      "Use the stairs instead.",
    ]);
    expect(escWalk("5 Av/53 St").ask).toBeNull();
    expect(escWalk("34 St-Herald Sq").overview[1].text).toBe("Use the stairs instead. If you need an elevator, the station's street elevator is at the southwest corner of West 34 St and Broadway.");
  });

  it("never sends anyone into a step-free route our data does not have", () => {
    for (const list of outageGroups(escalators)) {
      const w = outageWalk(list, sys, SAT)!;
      const all = [...w.overview, ...(w.ask?.choices.flatMap((c) => c.steps ?? []) ?? [])];
      for (const s of all) expect(s.text).not.toMatch(/step-free/i);
    }
  });
});
