import { describe, expect, it } from "vitest";
import { FOLLOW_PITCH, FOLLOW_ZOOM, OVERVIEW_MS, followCamera, movedByHand, nextWalkFollow, type WalkFollow } from "./walkFollow";

const run = (events: Parameters<typeof nextWalkFollow>[1][], from: WalkFollow = { kind: "off" }) => events.reduce(nextWalkFollow, from);

describe("the walk camera (follow, pause, re-center)", () => {
  it("shows the whole route first, then follows once the overview is up", () => {
    const s = run([{ type: "start", now: 1000 }]);
    expect(s).toEqual({ kind: "overview", until: 1000 + OVERVIEW_MS });
    expect(nextWalkFollow(s, { type: "tick", now: 1000 + OVERVIEW_MS - 1 })).toBe(s);
    expect(nextWalkFollow(s, { type: "tick", now: 1000 + OVERVIEW_MS })).toEqual({ kind: "follow" });
  });

  it("pauses on a hand on the map, during the overview or while following, and Re-center resumes", () => {
    expect(run([{ type: "start", now: 0 }, { type: "user-move" }])).toEqual({ kind: "paused" });
    const paused = run([{ type: "start", now: 0 }, { type: "tick", now: OVERVIEW_MS }, { type: "user-move" }]);
    expect(paused).toEqual({ kind: "paused" });
    expect(nextWalkFollow(paused, { type: "recenter" })).toEqual({ kind: "follow" });
  });

  it("stays paused through ticks, and a pause is not undone by more panning", () => {
    const paused: WalkFollow = { kind: "paused" };
    expect(nextWalkFollow(paused, { type: "tick", now: 99_999 })).toBe(paused);
    expect(nextWalkFollow(paused, { type: "user-move" })).toBe(paused);
  });

  it("ignores Re-center and hands when no walk is on, and End returns to the normal map from anywhere", () => {
    const off: WalkFollow = { kind: "off" };
    expect(nextWalkFollow(off, { type: "user-move" })).toBe(off);
    expect(nextWalkFollow(off, { type: "recenter" })).toBe(off);
    expect(nextWalkFollow({ kind: "follow" }, { type: "recenter" })).toEqual({ kind: "follow" });
    for (const s of [{ kind: "overview", until: 5 }, { kind: "follow" }, { kind: "paused" }] as WalkFollow[]) {
      expect(nextWalkFollow(s, { type: "end" })).toEqual({ kind: "off" });
    }
  });

  it("a new walk starts from its overview again, even mid-walk", () => {
    expect(run([{ type: "start", now: 0 }, { type: "tick", now: OVERVIEW_MS }, { type: "start", now: 10_000 }])).toEqual({ kind: "overview", until: 10_000 + OVERVIEW_MS });
  });

  it("follows close, a little tilted, with the way you walk up; north up when nothing is known", () => {
    expect(followCamera({ lon: -73.88, lat: 40.74 }, 95)).toEqual({ center: [-73.88, 40.74], zoom: FOLLOW_ZOOM, pitch: FOLLOW_PITCH, bearing: 95 });
    expect(followCamera({ lon: 1, lat: 2 }, null).bearing).toBe(0);
  });

  it("counts drags, pinches, wheels and + and − as a hand on the map, but not its own moves or other features'", () => {
    expect(movedByHand({ originalEvent: {} })).toBe(true);
    expect(movedByHand({ byHand: true })).toBe(true);
    expect(movedByHand({})).toBe(false);
    expect(movedByHand({ walkMove: true, originalEvent: {} })).toBe(false);
  });
});
