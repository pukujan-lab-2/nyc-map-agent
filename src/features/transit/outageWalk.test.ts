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
/** "I need step-free" plays every detour in a row (owner, 2026-11-29); one detour is the steps of one part, by how it opens. */
const stepFreeSteps = (list = yankee) => walk(list).ask!.choices.find((c) => c.key === "step-free")!.steps!;
const part = (opens: RegExp, list = yankee) => { const all = stepFreeSteps(list); const first = all.find((x) => opens.test(x.text))!; return all.filter((x) => x.part === first.part); };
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

  it("step-free riders hear one primary detour per goal, each opening with going in, coming out or changing trains", () => {
    const heads = stepFreeSteps().filter((x, k, all) => k === 0 || all[k - 1].part !== x.part).map((x) => x.text.split(":")[0]);
    expect(heads).toEqual(["Going in, for the B or D", "Going in, for the 4", "Coming out", "Changing to the B or D", "Heading to Manhattan"]);
  });

  it("says each detour in rider words, never the station's parts or what our data lacks", () => {
    expect(part(/^Going in, for the B or D:/).map((x) => x.text)).toEqual([
      "Going in, for the B or D: walk east along 161 Street to Grand Concourse.",
      "Take a Riverdale-bound Bx1 or a Kingsbridge Heights-bound Bx2 to Tremont Avenue, where the B and D stop. There, use the elevator at East Tremont Avenue and Grand Concourse.",
    ]);
    expect(part(/^Coming out:/).map((x) => x.text)).toEqual([
      "Coming out: ride a Woodlawn-bound 4 train to 170 Street and leave the station by the elevator at the southeast corner of Jerome Avenue and East 170 Street.",
      "Walk east to Grand Concourse and take a Mott Haven-bound Bx1 or Bx2 to Grand Concourse and East 161 Street.",
    ]);
    expect(part(/^Heading to Manhattan:/).map((x) => x.text)).toEqual([
      "Heading to Manhattan: With a Reduced-Fare card, Metro-North is a step-free way instead. Walk south on River Avenue to 157 Street, then west to the Yankees-East 153 Street station.",
      "Show your Reduced-Fare card to the conductor and ride a Grand Central-bound train at no extra cost.",
      "Change at 125 Street or Grand Central-42 Street for the subway.",
    ]);
    for (const x of stepFreeSteps()) expect(x.text).not.toMatch(/mezzanine|landing|no elevator entrance|not on the (?:subway )?map|more than one|street elevator is out/i);
  });

  it("gives each detour its trip as legs, for the 3D and Street trip player", () => {
    expect(part(/^Going in, for the B or D:/).flatMap((x) => x.legs ?? [])).toEqual([
      { kind: "walk", from: { name: "161 Street-Yankee Stadium", station: "D11", entrance: { id: "", at: [-73.92564, 40.828] } }, to: { name: "Grand Concourse" } },
      { kind: "bus", routes: [{ route: "Bx1", toward: "Riverdale-bound" }, { route: "Bx2", toward: "Kingsbridge Heights-bound" }], board: { name: "Grand Concourse" }, alight: [{ name: "Tremont Av", station: "D07", entrance: { id: "864", at: [-73.90547, 40.84974] } }] },
      { kind: "elevator", station: "D07", entrance: { id: "864", at: [-73.90547, 40.84974] }, way: "in" },
    ]);
    expect(part(/^Coming out:/).flatMap((x) => x.legs ?? []).map((l) => l.kind)).toEqual(["ride", "elevator", "walk", "bus"]);
    // A way in starts at the broken elevator, so the trip player walks from there.
    expect(part(/^Going in, for the B or D:/)[0].from).toEqual([-73.92564, 40.828]);
  });

  it("speaks the full forms", () => {
    expect(part(/^Going in, for the B or D:/)[0].say).toBe("Going in, for the B or D: walk east along 161st Street to Grand Concourse.");
  });

  it("points each step at its entrance: the broken one first, then the one to use", () => {
    const w = walk();
    const steps = [...w.overview, stairsStep(), ...part(/^Coming out:/)];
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
  it("tells one inside elevator by its levels, in rider words", () => {
    expect(walk(at("34 St-Penn Station")).overview[0].text).toBe("The elevator between the uptown C and E platform and the lower level at 34 Street-Penn Station is out. It should be back Tuesday about 5 PM.");
  });

  it("finds the street elevator's own entrance where the station has two (57 St-7 Av)", () => {
    expect(walk(at("57 St-7 Av")).overview[0].entrance).toMatchObject({ at: [-73.98075, 40.76418], state: "closed" });
  });

  it("never says what the map lacks (49 St, whose entrance our data does not have)", () => {
    expect(walk(at("49 St")).overview[0].text).toBe("The street elevator at the northeast corner of 49 Street and 7th Avenue is out. It should be back on February 1.");
  });

  it("names the nearest station with an elevator when the MTA gives no detour (61 St-Woodside)", () => {
    const w = walk(at("61 St-Woodside"));
    expect(w.ask!.choices[0].steps!.map((s) => s.text)).toEqual(["The nearest station with an elevator is Junction Boulevard, on the 7 train."]);
  });

  it("opens a walk for every elevator outage out that day", () => {
    for (const list of outageGroups(today.filter((o) => o.equipment === "Elevator"))) {
      const w = outageWalk(list, sys, NOON)!;
      const all = [...w.overview, ...(w.ask?.choices.flatMap((c) => c.steps ?? []) ?? [])];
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
  it("125 St (1): says what is out, then the other ways in and out, asking nothing (owner, 2026-11-29)", () => {
    const w = escWalk("125 St");
    expect(w.overview.map((s) => s.text)).toEqual([
      "The escalator from the southwest corner of 125 Street and Broadway to the fare gates at 125 Street is out. It should be back on December 21.",
      "Use the escalator at the northwest corner of West 125 Street and Old Broadway.",
      "Or the stairs at West 125 Street and Broadway.",
    ]);
    expect(w.ask).toBeNull();
    // Each step points the map at its entrance.
    expect(w.overview.slice(1).map((s) => s.entrance?.at)).toEqual([[-73.95844, 40.81516], [-73.95837, 40.81526]]);
  });

  it("never says why an entrance is left out, and never speaks of ways in while coming out", () => {
    for (const list of outageGroups(escalators)) {
      const w = outageWalk(list, sys, SAT)!;
      for (const s of w.overview) expect(s.text).not.toMatch(/can't tell|ways in/);
      for (const s of w.overview.filter((x) => /^Coming out/.test(x.text))) expect(s.text).not.toMatch(/\bway in\b|ways in/);
    }
  });

  it("pins the broken escalator when its corner is clear, and names the elevator only where our data has one", () => {
    const w = escWalk("Sutphin Blvd-Archer Av-JFK Airport");
    expect(w.overview[0].entrance?.state).toBe("closed");
    expect(w.overview[1].text).toBe("Use the elevator at the southwest corner of Archer Avenue and Sutphin Boulevard.");
  });

  it("an escalator inside the station: the stairs instead, and no route is claimed", () => {
    expect(escWalk("5 Av/53 St").overview.map((s) => s.text)).toEqual([
      "The escalator between the downtown platform and the fare gates at 5 Avenue/53 Street is out. It should be back on December 31.",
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

  it("opens every step-free detour with going in, coming out, changing trains or heading to Manhattan", () => {
    const steps = liveGroups.flatMap((g) => outageWalk(g, sys, SUN)!.ask?.choices.find((c) => c.key === "step-free")?.steps ?? []);
    const heads = steps.filter((x, k) => k === 0 || steps[k - 1].part !== x.part || x.part === undefined).map((x) => x.text);
    expect(heads.length).toBeGreaterThan(30);
    for (const h of heads) expect(h).toMatch(/^(?:Or, )?(?:[Gg]oing in(?:, for the [^:]+)?|[Cc]oming out|[Cc]hanging to [^:]+|[Hh]eading to Manhattan):|^Use the other elevator nearby\.$|^The nearest station with an elevator is /);
  });

  it("names the street corner riders know, not the landing, for an elevator under a street one (42 St)", () => {
    const w = liveWalk("42St/Port Authority-Bus Terminal");
    expect(w.overview[0].text).toBe("The elevator at the southwest corner of 8th Avenue and 44 Street can't take you to the A, C and E trains right now. It should be back on December 31.");
    expect(stepFree("42St/Port Authority-Bus Terminal").steps!.map((x) => x.text)).toEqual([
      "Going in: walk down 8 Avenue to the Port Authority Bus Terminal and take the elevator down there.",
      "Coming out: follow signs to the Port Authority Bus Terminal exit and take the elevator up there.",
    ]);
  });

  it("keeps one elevator's detours for distinct goals apart while dropping redundant alternatives (Court Sq)", () => {
    const steps = stepFree("Court Sq").steps!;
    expect(new Set(steps.map((x) => x.part)).size).toBe(3);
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

  it("asks no escalator rider anything: the other ways follow, or the stairs", () => {
    const esc = liveGroups.filter((g) => g.every((o) => o.equipment === "Escalator")).map((g) => outageWalk(g, sys, SUN)!);
    expect(esc).toHaveLength(10);
    expect(esc.filter((w) => w.ask)).toHaveLength(0);
    // Grand Central's escalator up to 42 Street names no corner, and is still a way out to the street.
    expect(liveWalk("Grand Central-42 St").overview[0].text).toBe("The escalator from the fare gates up to 42 Street (between Park Avenue and Lexington Avenue) at Grand Central-42 Street is out. It should be back Monday about 1:33 AM.");
  });

  it("gives both answers to \"Do you need an elevator?\" steps to play", () => {
    const chips = liveGroups.flatMap((g) => outageWalk(g, sys, SUN)!.ask?.choices ?? []);
    expect(chips.length).toBeGreaterThan(30);
    expect(chips.filter((c) => !c.steps?.length)).toEqual([]);
  });

  it("falls back in rider words where our data or the MTA has nothing", () => {
    expect(stepFree("Hoyt-Schermerhorn").steps!.map((s) => s.text)).toEqual(["The nearest station with an elevator is 7 Avenue, on the G train."]);
    expect(liveWalk("Smith-9 Sts").overview.slice(1).map((s) => s.text)).toEqual(["Use the stairs instead."]);
  });

  it("says no station part a rider can't see, and nothing about our data, in any live walk", () => {
    const said = liveGroups.flatMap((g) => allSteps(outageWalk(g, sys, SUN)!).map((s) => s.text)).join("\n");
    expect(said).not.toMatch(/mezzanine|landing|no elevator entrance is listed|not on the (?:subway )?map|map can't|The MTA gives no/i);
  });

  it("strips raw equipment IDs, fixes 'or a bus or', expands corner codes, keeps (Note.) whole, and drops empty exit duplicates", () => {
    const grandSt = {
      id: "EL786",
      station: "Grand St",
      routes: ["L"],
      equipment: "Elevator" as const,
      serving: "Street to mezzanine",
      reason: "",
      since: "",
      back: "",
      ada: "yes" as const,
      from: 0,
      to: 0,
      upcoming: false,
      stops: ["L12"],
    };
    const w = outageWalk([{
      ...grandSt,
      alternative: "Take a LaGuardia Airport-bound Q70 SBS bus or a Rockaway Park-bound Q53 SBS to 61 St-Woodside. Elevator access EL785 to Manhattan-bound L is located on the NW corner. Walk north along Smith St to enter Jay St-MetroTech station (Note. Smith St becomes Jay St north of Fulton St). If you are on the train: exit station. If you are on the train: take a downtown C train to 14 St.",
    }], sys, SUN)!;
    const texts = stepFreeSteps([
      {
        ...grandSt,
        alternative: "Going in: take a LaGuardia Airport-bound Q70 SBS bus or a Rockaway Park-bound Q53 SBS to 61 St-Woodside. Or, going in: use elevator EL785 on the NW corner. Coming out: leave the station.",
      },
    ]);
    expect(w.overview.length).toBeGreaterThan(0);
    const joined = texts.map((s) => s.text).join("\n");
    expect(joined).not.toMatch(/\b(?:EL|ES)\d+\b|or a bus or|\b(?:NE|NW|SE|SW) corner\b|\(Note\./);
    expect(joined).toContain("northwest corner");
    expect(texts.some((s) => /^(?:Or,\s*)?(?:coming out|going in):\s*leave the station\.?$/i.test(s.text))).toBe(false);
  });
});
