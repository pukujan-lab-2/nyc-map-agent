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

// The prototype's walk (docs/design/notice-walks-preview.html, both elevators out), with our data's corners.
describe("161 St-Yankee Stadium, as the owner approved it (2026-11-29)", () => {
  it("says what is broken and where, then asks whether the rider needs an elevator", () => {
    const w = walk();
    expect(w.overview.map((s) => s.text)).toEqual([
      "Two elevators are out at 161 Street-Yankee Stadium. The street elevator, at the northeast corner of 161 Street and River Avenue, should be back about 2 PM. The one between the B and D level and the 4 platforms should be back Monday about 3 AM.",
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

  it("step-free riders pick a detour by where it starts and where it goes, with no stairs offered again", () => {
    const sf = walk().ask!.choices[0].ask!;
    expect(sf.say.text).toBe("Where are you going, step-free?");
    expect(sf.choices.map((c) => c.label)).toEqual(["From the street to the B or D", "From the 4 to the street", "From the street to the 4", "From the street to Manhattan"]);
  });

  it("plays each detour straight after it is picked, with no lead-in line", () => {
    expect(choice("From the street to the B or D").steps!.map((s) => s.text)).toEqual([
      "Step-free from the street to the B or D: the street elevator is out, so you can't get down to the trains here. Walk east along 161 Street to Grand Concourse.",
      "Take a Riverdale-bound Bx1 or a Kingsbridge Heights-bound Bx2 to Tremont Avenue, where the B and D stop. There, use the elevator at East Tremont Avenue and Grand Concourse.",
    ]);
    expect(choice("From the 4 to the street").steps!.map((s) => s.text)).toEqual([
      "Step-free from the 4 platform to the street: ride a Woodlawn-bound 4 to 170 Street and leave the station by the elevator at the southeast corner of Jerome Avenue and East 170 Street.",
      "Walk east to Grand Concourse and take a Mott Haven-bound Bx1 or Bx2 to Grand Concourse and East 161 Street.",
    ]);
    expect(choice("From the street to the 4").steps!.map((s) => s.text)).toEqual([
      "Step-free from the street to the 4: the street elevator is out, so you can't get down to the trains here. Walk east along 161 Street to Grand Concourse.",
      "Take a Riverdale-bound Bx1 or a Kingsbridge Heights-bound Bx2 to 170 Street. Get off for 170 Street, Fordham Road or Mosholu Parkway, where the 4 stops. At 170 Street, use the elevator at the southeast corner of Jerome Avenue and East 170 Street. At Fordham Road, use the elevator at the southeast corner of Jerome Avenue and East Fordham Road. No elevator entrance is listed at Mosholu Parkway.",
    ]);
    expect(choice("From the street to Manhattan").steps!.map((s) => s.text)).toEqual([
      "Heading to Manhattan from the street: the street elevator is out, so you can't get down to the trains here. With a Reduced-Fare card, Metro-North is a step-free way instead. Walk south on River Avenue to 157 Street, then west to the Yankees-East 153 Street station.",
      "Show your Reduced-Fare card to the conductor and ride a Grand Central-bound train at no extra cost.",
      "Change at 125 Street or Grand Central-42 Street for the subway. There is more than one 125 Street, so the map can't show which.",
    ]);
  });

  it("gives each detour its trip as legs, for the 3D and Street trip player", () => {
    expect(choice("From the street to the B or D").trip).toEqual([
      { kind: "walk", from: { name: "the northeast corner of 161 St and River Av", station: "D11", entrance: { id: "883", at: [-73.92564, 40.828] } }, to: { name: "Grand Concourse" } },
      { kind: "bus", routes: [{ route: "Bx1", toward: "Riverdale-bound" }, { route: "Bx2", toward: "Kingsbridge Heights-bound" }], board: { name: "Grand Concourse" }, alight: [{ name: "Tremont Av", station: "D07", entrance: { id: "864", at: [-73.90547, 40.84974] } }] },
      { kind: "elevator", station: "D07", entrance: { id: "864", at: [-73.90547, 40.84974] }, way: "in" },
    ]);
    expect(choice("From the 4 to the street").trip!.map((l) => l.kind)).toEqual(["ride", "elevator", "walk", "bus"]);
    expect(choice("From the street to Manhattan").trip!.map((l) => (l.kind === "walk" ? `walk to ${l.to.name}` : l.kind))).toEqual(["walk to 157 St", "walk to Yankees-E 153 St", "rail"]);
  });

  it("speaks the full forms", () => {
    expect(choice("From the street to the B or D").steps![0].say).toBe("Step-free from the street to the B or D: the street elevator is out, so you can't get down to the trains here. Walk east along 161st Street to Grand Concourse.");
  });

  it("points each step at its entrance: the broken one first, then the one to use", () => {
    const w = walk();
    const steps = [...w.overview, stairsStep(), ...choice("From the 4 to the street").steps!];
    expect(steps[0].entrance).toMatchObject({ at: [-73.92564, 40.828], state: "closed" });
    expect(steps[2].entrance).toMatchObject({ at: [-73.91765, 40.84008], state: "use" });
    expect(sys.entrances!.features[Number(steps[2].entrance!.id)].geometry.coordinates).toEqual([-73.91765, 40.84008]);
    expect(steps[2].map.ride).toEqual({ line: "4", from: "D11", to: "412", toward: "Woodlawn-bound" });
    expect(steps[3].map.bus?.map((b) => b.route)).toEqual(["Bx1", "Bx2"]);
    // Between parts the map frames the whole walk.
    expect(w.whole.stations).toEqual(expect.arrayContaining(["D11", "412"]));
  });
});

describe("other live outages", () => {
  it("tells one inside elevator by its levels", () => {
    expect(walk(at("34 St-Penn Station")).overview[0].text).toBe("The elevator between the uptown C and E platform and the lower mezzanine at 34 Street-Penn Station is out. It should be back Tuesday about 5 PM.");
  });

  it("finds the street elevator's own entrance where the station has two (57 St-7 Av)", () => {
    expect(walk(at("57 St-7 Av")).overview[0].entrance).toMatchObject({ at: [-73.98075, 40.76418], state: "closed" });
  });

  it("says when the elevator's entrance is not on the map (49 St)", () => {
    expect(walk(at("49 St")).overview[0].text).toContain("Its entrance is not on the map.");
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
  it("125 St (1): says what is out, then asks going in or coming out", () => {
    const w = escWalk("125 St");
    expect(w.overview.map((s) => s.text)).toEqual([
      "The escalator from the southwest corner of 125 Street and Broadway to the mezzanine at 125 Street is out. It should be back on December 21.",
    ]);
    expect(w.ask!.say.text).toBe("Going in or coming out?");
    expect(w.ask!.choices.map((c) => c.label)).toEqual(["Going in", "Coming out"]);
    // After one plays, the other is offered with nothing said: no "Anywhere else?".
    expect(w.ask!.again).toBeNull();
  });

  it("names the working escalator or stairs to use, leaving out every escalator that could be the broken one", () => {
    const [into, out] = escWalk("125 St").ask!.choices;
    expect(into.steps!.map((s) => s.text)).toEqual([
      "Use the escalator at the northwest corner of West 125 Street and Old Broadway.",
      "Or the stairs at West 125 Street and Broadway.",
    ]);
    expect(out.steps!.map((s) => s.text)).toEqual([
      "Leave by the escalator at the northwest corner of West 125 Street and Old Broadway.",
      "Or leave by the stairs at West 125 Street and Broadway.",
    ]);
    // Each step points the map at its entrance.
    expect(into.steps!.map((s) => s.entrance?.at)).toEqual([[-73.95844, 40.81516], [-73.95837, 40.81526]]);
  });

  it("never says why an entrance is left out, and never speaks of ways in while coming out", () => {
    for (const list of outageGroups(escalators)) {
      const w = outageWalk(list, sys, SAT)!;
      for (const s of w.overview) expect(s.text).not.toMatch(/can't tell|ways in/);
      for (const s of w.ask?.choices.find((c) => c.key === "out")?.steps ?? []) expect(s.text).not.toMatch(/\bway in\b|ways in/);
    }
  });

  it("pins the broken escalator when its corner is clear, and names the elevator only where our data has one", () => {
    const w = escWalk("Sutphin Blvd-Archer Av-JFK Airport");
    expect(w.overview[0].entrance?.state).toBe("closed");
    expect(w.ask!.choices[0].steps![0].text).toBe("Use the elevator at the southwest corner of Archer Avenue and Sutphin Boulevard.");
  });

  it("an escalator inside the station: the stairs instead, and no route is claimed", () => {
    expect(escWalk("5 Av/53 St").overview.map((s) => s.text)).toEqual([
      "The escalator between the downtown platform and the mezzanine at 5 Avenue/53 Street is out. It should be back on December 31.",
      "Use the stairs instead.",
    ]);
    expect(escWalk("5 Av/53 St").ask).toBeNull();
    expect(escWalk("34 St-Herald Sq").overview[1].text).toBe("Use the stairs instead. If you need an elevator, the station's street elevator is at the southwest corner of West 34 Street and Broadway.");
  });

  it("never sends anyone into a step-free route our data does not have", () => {
    for (const list of outageGroups(escalators)) {
      const w = outageWalk(list, sys, SAT)!;
      const all = [...w.overview, ...(w.ask?.choices.flatMap((c) => c.steps ?? []) ?? [])];
      for (const s of all) expect(s.text).not.toMatch(/step-free/i);
    }
  });
});

// Every elevator and escalator out on 2026-11-29 (outageWalk.live.fixtures.json, the MTA's live feed that day): the
// rules must hold for all of them, not only for 161 St and 125 St.
const live = JSON.parse(readFileSync(new URL("./outageWalk.live.fixtures.json", import.meta.url), "utf8")) as { current: Array<Record<string, string>>; equipment: Array<Record<string, string>> };
const SUN = Date.UTC(2026, 10, 29, 17) / 1000;
const liveGroups = outageGroups(slimOutages(live.current, live.equipment));
const liveWalk = (station: string) => outageWalk(liveGroups.find((g) => g[0].station === station)!, sys, SUN)!;
const stepFree = (station: string) => liveWalk(station).ask!.choices.find((c) => c.key === "step-free")!;
const allSteps = (w: NonNullable<ReturnType<typeof outageWalk>>) => {
  const out = [...w.overview];
  const visit = (a: NonNullable<typeof w.ask>) => { out.push(a.say); for (const c of a.choices) { out.push(...(c.steps ?? [])); if (c.ask) visit(c.ask); } };
  if (w.ask) visit(w.ask);
  return out;
};

describe("every outage in the live feed of 2026-11-29", () => {
  it("is 35 outages at 28 stations: 18 with an elevator out, 10 with escalators only", () => {
    expect(liveGroups).toHaveLength(28);
    expect(liveGroups.filter((g) => g.some((o) => o.equipment === "Elevator"))).toHaveLength(18);
  });

  it("labels every step-free detour by where it starts and where it goes, unless the MTA names neither", () => {
    const labels = liveGroups.flatMap((g) => outageWalk(g, sys, SUN)!.ask?.choices.find((c) => c.key === "step-free")?.ask?.choices.map((c) => c.label) ?? []);
    expect(labels.length).toBeGreaterThan(30);
    for (const l of labels) expect(l).toMatch(/^From the .+ to .+$|^Another way$/);
    // Only 34 St-Hudson Yards' "Use an adjacent elevator" names neither.
    expect(labels.filter((l) => l === "Another way")).toHaveLength(1);
  });

  it("labels detours with no MTA goal by the elevator's other end", () => {
    expect(stepFree("Gun Hill Rd").ask!.choices.map((c) => c.label)).toEqual(["From the street to the Manhattan-bound platform", "From the platform to the street"]);
    expect(stepFree("Jamaica Center-Parsons/Archer").ask!.choices.map((c) => c.label)).toEqual(["From the street to the trains", "From the mezzanine to the street"]);
    expect(stepFree("42St/Port Authority-Bus Terminal").ask!.choices.map((c) => c.label)).toEqual(["From the landing to the mezzanine", "From the mezzanine to the intermediate landing"]);
  });

  it("keeps one elevator's detours from different places apart (Court Sq)", () => {
    expect(stepFree("Court Sq").ask!.choices.map((c) => c.label)).toEqual(["From the mezzanine to the Flushing-bound 7 platform", "From the platform to the mezzanine", "From the mezzanine to the 7"]);
  });

  it("finds stations the MTA spells another way, and the outage's own station among two of one name", () => {
    const said = liveGroups.flatMap((g) => allSteps(outageWalk(g, sys, SUN)!).map((s) => s.text)).join("\n");
    // "Forest Hills 71 Av", "Eastchester Dyre Av", "Bedford Pk Blvd", and Gun Hill Rd back at the outage.
    expect(said).not.toMatch(/not on the subway map/);
    // The owner's rule (2026-11-29): no sentence to riders speaks of our data.
    expect(said).not.toMatch(/our data/i);
    expect(said).not.toMatch(/more than one Gun Hill/);
    expect(said).not.toMatch(/\ba n\b|42St/);
  });

  it("asks every escalator to or from the street going in or coming out, and says the stairs for one inside", () => {
    const esc = liveGroups.filter((g) => g.every((o) => o.equipment === "Escalator")).map((g) => outageWalk(g, sys, SUN)!);
    expect(esc).toHaveLength(10);
    expect(esc.filter((w) => w.ask?.say.text === "Going in or coming out?")).toHaveLength(7);
    expect(esc.filter((w) => !w.ask).map((w) => w.overview.at(-1)!.text.split(".")[0])).toEqual(["Use the stairs instead", "Use the stairs instead", "Use the stairs instead"]);
    // Grand Central's escalator up to 42 Street names no corner, and is still a way out to the street.
    expect(liveWalk("Grand Central-42 St").overview[0].text).toBe("The escalator from the main mezzanine up to 42 Street (between Park Avenue and Lexington Avenue) at Grand Central-42 Street is out. It should be back Monday about 1:33 AM.");
  });

  it("gives every chip under every question steps to play, so no tap bounces back to the question (231 St)", () => {
    const leaves = (a: NonNullable<ReturnType<typeof outageWalk>>["ask"]): Array<{ label: string; n: number }> =>
      (a?.choices ?? []).flatMap((c) => (c.ask ? leaves(c.ask) : [{ label: c.label, n: c.steps?.length ?? 0 }]));
    const chips = liveGroups.flatMap((g) => leaves(outageWalk(g, sys, SUN)!.ask));
    expect(chips.length).toBeGreaterThan(60);
    expect(chips.filter((c) => c.n === 0)).toEqual([]);
  });

  it("falls back in words where our data or the MTA has nothing", () => {
    expect(stepFree("Hoyt-Schermerhorn").steps!.map((s) => s.text)).toEqual(["The MTA gives no step-free way around it."]);
    expect(liveWalk("Smith-9 Sts").ask!.choices.map((c) => c.steps!.map((s) => s.text))).toEqual([["No other entrance is listed for this station."], ["No other exit is listed for this station."]]);
  });
});
