import { describe, expect, it } from "vitest";
import type { TripWalk } from "@/lib/store/tripWalk";
import { buildTimeline } from "./flythrough";
import { hybridView } from "./tripCamera";
import { tripFromWalk } from "./tripFromWalk";

// The 161 St elevator outage's step-free way to the B or D, as src/features/transit/noticeTrip.ts hands it over.
const portal = (lon: number, lat: number, lift = false) => ({ lon, lat, label: lift ? "elevator" : "entrance", type: lift ? "Elevator" : "Stair", elevatorOnly: lift, outage: null, note: null });
const walk: TripWalk = {
  id: "notice-trip:161-to-bd", origin: { label: "161 St-Yankee Stadium", at: [-73.92565, 40.82791] }, destination: { label: "Tremont Av", at: [-73.90547, 40.84974] },
  legs: [
    { kind: "exit", station: { id: "D11", name: "161 St-Yankee Stadium", lon: -73.92565, lat: 40.82791 }, portal: portal(-73.9254, 40.8282), label: "Leave 161 St-Yankee Stadium" },
    { kind: "walk", label: "Walk east along 161 St to Grand Concourse. Walk to the Bx1 stop.", coords: [[-73.9254, 40.8282], [-73.92553, 40.82785]], durationS: 40, distanceM: 50, turns: [] },
    { kind: "ride", mode: "bus", route: "Bx1", label: "Take a Riverdale-bound Bx1 to Tremont Av.", coords: [[-73.92553, 40.82785], [-73.9056, 40.8496]], durationS: 600, stops: [], underground: false, geometrySource: "straight-line" },
    { kind: "walk", label: "Walk to Tremont Av", coords: [[-73.9056, 40.8496], [-73.90547, 40.84974]], durationS: 15, distanceM: 20, turns: [] },
    { kind: "enter", station: { id: "D07", name: "Tremont Av", lon: -73.90566, lat: 40.85041 }, portal: portal(-73.90547, 40.84974, true), label: "Enter Tremont Av by the elevator" },
  ],
};

describe("a notice's alternative played as a trip", () => {
  it("is a trip the player takes, with its routes and rough times", () => {
    const t = tripFromWalk(walk, new Date(2026, 10, 28, 12, 0));
    expect(t).toMatchObject({ id: walk.id, mode: "transit", routes: ["Bx1"], departIso: "2026-11-28T12:00", destination: walk.destination });
    expect(t.arriveIso > t.departIso).toBe(true);
  });

  it("plays 3D in the station, Street out to the stop, 3D behind the bus, Street to the elevator, 3D down", () => {
    expect(buildTimeline(tripFromWalk(walk)).map((s) => `${s.kind}:${hybridView(s)}`)).toEqual([
      "ascend:3d", "walk:street", "ride:3d", "walk:street", "descend:3d",
    ]);
  });
});
