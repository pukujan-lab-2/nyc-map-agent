import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { slimOutages } from "../../../server/features/transit/outages";
import { outageWalk } from "./outageWalk";
import { noticeTrip, type BusStopSpot } from "./noticeTrip";
import type { StaticSystem } from "./model";

const sys = JSON.parse(readFileSync("public/transit/subway.json", "utf8")) as StaticSystem;
// The MTA's elevator feeds as they stood on 2026-11-27 (elevatorWalk.fixtures.json), read at noon that day.
const saved = JSON.parse(readFileSync(new URL("./elevatorWalk.fixtures.json", import.meta.url), "utf8")) as { current: Array<Record<string, string>>; equipment: Array<Record<string, string>> };
const yankee = slimOutages(saved.current, saved.equipment).filter((o) => o.station === "161 St-Yankee Stadium");
const NOON = Date.UTC(2026, 10, 27, 17) / 1000;
/** "I need step-free" plays every detour in a row; one detour is the steps of one part, found by how it opens. */
const journey = (opens: RegExp) => {
  const all = outageWalk(yankee, sys, NOON)!.ask!.choices.find((c) => c.key === "step-free")!.steps!;
  const first = all.find((s) => opens.test(s.text))!;
  return all.filter((s) => s.part === first.part);
};
// The street elevator that is out: the northeast corner of 161 St and River Av.
const STREET: [number, number] = [-73.9254, 40.8282];
const TREMONT_LIFT: [number, number] = [-73.90547, 40.84974];
const D11 = sys.stations.features.find((f) => f.properties.id === "D11")!.geometry.coordinates as [number, number];

describe("161 St elevator outage, step-free to the B or D", () => {
  const steps = journey(/^Going in, for the B or D:/);

  it("walks from the street to the bus, rides it to Tremont Av, walks to the elevator and goes down", () => {
    const t = noticeTrip(steps, sys, { start: { at: STREET, label: "161 St and River Av" } })!;
    expect(t.legs.map((l) => (l.kind === "ride" ? `${l.mode} ${l.route}` : l.kind))).toEqual(["walk", "bus Bx1", "walk", "enter"]);
    expect(t.legs[0].label).toMatch(/^Going in, for the B or D: walk east along 161 Street to Grand Concourse\. Walk to the Bx1 stop\.$/);
    const into = t.legs[3];
    expect(into.kind === "enter" && [into.station.name, into.portal.lon, into.portal.lat, into.portal.elevatorOnly]).toEqual(["Tremont Av", ...TREMONT_LIFT, true]);
    expect(t.destination).toEqual({ label: "Tremont Av", at: TREMONT_LIFT });
  });

  it("boards at Bus Time's stop on the bus's right and says to cross Grand Concourse for it", () => {
    // The bus heads north-northeast to Tremont Av; the Riverdale-bound stop is 12 m to its right (east), the Mott
    // Haven-bound one 12 m to its left, across Grand Concourse.
    const stops: BusStopSpot[] = [
      { name: "GRAND CONCOURSE/E 161 ST", at: [D11[0] + 0.000116, D11[1] - 0.000062], routes: ["BX1", "BX2"] },
      { name: "GRAND CONCOURSE/E 161 ST", at: [D11[0] - 0.000116, D11[1] + 0.000062], routes: ["BX1", "BX2"] },
      { name: "E 161 ST/GRAND CONCOURSE", at: [D11[0] - 0.0004, D11[1]], routes: ["BX6"] },
    ];
    const t = noticeTrip(steps, sys, { start: { at: STREET, label: "161 St and River Av" }, stops: () => stops })!;
    const bus = t.legs[1];
    expect(bus.kind === "ride" && bus.coords[0]).toEqual(stops[0].at);
    expect(t.legs[0].label).toMatch(/Walk to the Bx1 stop at Grand Concourse\/E 161 St\. Cross Grand Concourse at E 161 St\. The Bx1 stop is on the east side\.$/);
  });

  it("from inside the station, comes up first by the way out nearest the stop", () => {
    const t = noticeTrip(steps, sys)!;
    expect(t.legs.map((l) => l.kind)).toEqual(["exit", "walk", "ride", "walk", "enter"]);
  });
});

describe("161 St elevator outage, from the 4 platform to the street", () => {
  it("rides the 4 to 170 St, leaves by its elevator, then takes the bus back", () => {
    const t = noticeTrip(journey(/^Coming out:/), sys)!;
    expect(t.legs.map((l) => (l.kind === "ride" ? `${l.mode} ${l.route}` : l.kind))).toEqual(["subway 4", "exit", "walk", "bus Bx1"]);
    const out = t.legs[1];
    expect(out.kind === "exit" && [out.station.name, out.portal.elevatorOnly]).toEqual(["170 St", true]);
  });
});

describe("an alternative that stays on the line", () => {
  it("gives no trip, so the notice keeps its own view", () => {
    // The prototype's skip at 125 St: on to 116 St, then an uptown 1 back.
    const steps = [
      { text: "Stay on the downtown 1 to 116 St.", map: { stations: ["116", "117"], lines: ["1"], ride: { line: "1", from: "116", to: "117", toward: "downtown" } } },
      { text: "Change to an uptown 1 and ride one stop back.", map: { stations: ["117", "116"], lines: ["1"], change: [{ at: "117", kind: "cross" as const }], ride: { line: "1", from: "117", to: "116", toward: "uptown" } } },
    ];
    expect(noticeTrip(steps, sys)).toBeNull();
  });
  it("gives no trip for a shuttle bus, which runs in place of the line and has the notice's own guide", () => {
    const steps = [{ text: "Take the free shuttle bus from 7 Avenue at 42 Street.", map: { stations: ["127", "128"], lines: ["2"], bus: [{ route: "shuttle", shuttle: true, stops: [{ station: "127", corner: "7 Avenue at 42 Street" }, { station: "128", corner: "7 Avenue at 34 Street" }] }] } }];
    expect(noticeTrip(steps, sys)).toBeNull();
  });

  it("never builds a zero-second same-station subway ride leg (audit E-42)", () => {
    const port = sys.stations.features.find((f) => f.properties.name.includes("Port Authority"))!;
    const id = port.properties.id;
    const pos = port.geometry.coordinates as [number, number];
    const t = noticeTrip([{ text: "Synthetic same-stop ride", map: { stations: [id], lines: ["A"], ride: { line: "A", from: id, to: id, toward: "uptown" }, entrances: [{ station: id, id: null, at: pos, state: "use" }] } }], sys);
    expect(t).toBeNull();
  });
});
