import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import plan from "./fixtures/motis-plan.json";
import { motisResponse, toOtpItinerary } from "./motis";
import { planDirect, planTime, type PlanDirectDeps } from "./planDirect";
import { whenOf } from "./tools";
import { nyLocalToDate } from "./trip";
import type { Trip } from "../../../src/features/agent/schema";
import type { StationEntrances } from "./transit";

const noStations: StationEntrances = { stations: () => Promise.resolve([]), entrances: () => Promise.resolve([]) };
const now = nyLocalToDate("2026-11-29T17:00");
type Answer = Trip & { message?: string };
const read = async (r: Response) => (await r.json()) as Answer;
const ask = (body: unknown, deps: PlanDirectDeps) => planDirect(new Request("http://x/api/agent/plan", { method: "POST", body: JSON.stringify(body) }), deps);
const here = { label: "your location", at: [-73.885, 40.7448] };
const luna = { label: "Luna Park", at: [-73.9787, 40.5755] };

describe("a trip planned without the chat", () => {
  let asked: Array<{ local: string; arriveBy: boolean }>;
  let deps: PlanDirectDeps;
  beforeEach(() => {
    // Weather and alerts are not part of this; offline they are left out.
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    asked = [];
    deps = {
      now: () => now,
      otp: { plan: (_o, _d, local, arriveBy) => { asked.push({ local, arriveBy }); return Promise.resolve([toOtpItinerary(motisResponse.parse(plan).itineraries[0])]); } },
      planner: { plan: () => Promise.resolve(null) },
      entrances: noStations, access: null, changes: [],
      geocode: (text) => Promise.resolve(/luna/i.test(text) ? luna as never : null),
    };
  });
  afterEach(() => vi.restoreAllMocks());

  it("leaves now with no question, and says so in the trip", async () => {
    const res = await ask({ from: here, to: luna, when: { kind: "now" } }, deps);
    expect(res.status).toBe(200);
    const t = await read(res);
    expect(asked).toEqual([{ local: "2026-11-29T17:00", arriveBy: false }]);
    expect(t.when).toEqual({ kind: "now" });
    expect(t.legs.length).toBeGreaterThan(0);
    expect(t.destination.label).toBe("Luna Park");
  });

  it("plans to arrive by a time, and to leave at one", async () => {
    const arrive = await read(await ask({ from: here, to: luna, when: { kind: "arrive", at: "2026-11-30T09:00" } }, deps));
    expect(asked.at(-1)).toEqual({ local: "2026-11-30T09:00", arriveBy: true });
    expect(arrive.when).toEqual({ kind: "arrive", at: "2026-11-30T09:00" });
    const depart = await read(await ask({ from: here, to: luna, when: { kind: "depart", at: "2026-11-29T18:15" } }, deps));
    expect(asked.at(-1)).toEqual({ local: "2026-11-29T18:15", arriveBy: false });
    expect(depart.when).toEqual({ kind: "depart", at: "2026-11-29T18:15" });
  });

  it("looks up a typed place, and says which one it could not find", async () => {
    expect((await ask({ from: here, to: { text: "Luna Park" }, when: { kind: "now" } }, deps)).status).toBe(200);
    const miss = await ask({ from: { text: "Atlantis" }, to: luna, when: { kind: "now" } }, deps);
    expect(miss.status).toBe(404);
    expect((await read(miss)).message).toMatch(/where you are starting/);
  });

  it("refuses a missing place or a time it cannot plan", async () => {
    expect((await ask({ to: luna, when: { kind: "now" } }, deps)).status).toBe(400);
    expect((await ask({ from: here, to: luna, when: { kind: "depart" } }, deps)).status).toBe(400);
    expect((await ask({ from: here, to: luna, when: { kind: "depart", at: "2026-11-28T09:00" } }, deps)).status).toBe(400);
    expect(asked).toEqual([]);
  });
});

describe("the time a trip is planned at", () => {
  it("is now, the picked time, or nothing outside the next two months", () => {
    expect(planTime({ kind: "now" }, now)).toBe("2026-11-29T17:00");
    expect(planTime({ kind: "arrive", at: "2026-11-29T16:55" }, now)).toBe("2026-11-29T16:55");
    expect(planTime({ kind: "arrive", at: "2026-11-29T16:00" }, now)).toBeNull();
    expect(planTime({ kind: "depart", at: "2027-03-01T09:00" }, now)).toBeNull();
  });
});

describe("a trip the agent planned says what time it was for", () => {
  it("is now unless the rider named a time, and arrive by when they must be there", () => {
    expect(whenOf("now", "2026-11-29T17:00", false)).toEqual({ kind: "now" });
    expect(whenOf("", "2026-11-29T17:00", false)).toEqual({ kind: "now" });
    expect(whenOf("tomorrow 9am", "2026-11-30T09:00", false)).toEqual({ kind: "depart", at: "2026-11-30T09:00" });
    expect(whenOf("9am", "2026-11-30T09:00", true)).toEqual({ kind: "arrive", at: "2026-11-30T09:00" });
  });
});
