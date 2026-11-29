import { describe, expect, it } from "vitest";
import { askItem, askReducer, askStart, askTotal, type AskEvent, type AskState } from "./askSequence";

const run = (s: AskState, ...events: AskEvent[]) => events.reduce(askReducer, s);
const ended = { type: "ended" } as const;

describe("a walk that asks (docs/design/notice-ask-preview.html)", () => {
  // Three overview steps (what changed, who it leaves alone, when), then the question.
  const open = askStart(3, true, true, "to");

  it("plays the overview once, then asks where you are going and waits", () => {
    expect(askItem(open)).toEqual({ kind: "overview", i: 0 });
    const asked = run(open, ended, ended, ended);
    expect(askItem(asked)).toEqual({ kind: "ask", side: "to", again: false });
    expect(asked.playing).toBe(true);
    const waiting = run(asked, ended);
    expect(waiting.playing).toBe(false);
    expect(askItem(waiting)).toEqual({ kind: "ask", side: "to", again: false });
    // Nothing moves on while it waits.
    expect(run(waiting, ended)).toBe(waiting);
  });

  it("plays only the picked stop's steps, then asks 'Anywhere else?'", () => {
    const waiting = run(open, ended, ended, ended, ended);
    const picked = run(waiting, { type: "pick", key: "125|off", steps: 3 });
    expect(askItem(picked)).toEqual({ kind: "alt", i: 0 });
    expect(askTotal(picked)).toBe(3 + 1 + 3);
    const done = run(picked, ended, ended, ended);
    expect(askItem(done)).toEqual({ kind: "ask", side: "to", again: true });
    expect(done.heard).toEqual(["125|off"]);
    expect(run(done, ended).playing).toBe(false);
  });

  it("never plays the overview again: another pick goes straight to its own steps", () => {
    const first = run(open, ended, ended, ended, ended, { type: "pick", key: "125|off", steps: 3 }, ended, ended, ended, ended);
    const second = run(first, { type: "pick", key: "116|off", steps: 2 });
    expect(askItem(second)).toEqual({ kind: "alt", i: 0 });
    // Every position the walk passes after the pick is the question or this alternative, never the overview.
    const seen: string[] = [];
    let s = second;
    for (let k = 0; k < 6; k++) { seen.push(askItem(s).kind); s = askReducer(s, ended); }
    expect(seen).not.toContain("overview");
    expect(s.heard).toEqual(["125|off", "116|off"]);
  });

  it("'Leaving from one of these' asks the other question and keeps what was heard", () => {
    const heard = run(open, ended, ended, ended, ended, { type: "pick", key: "125|off", steps: 1 }, ended, ended);
    const flipped = run(heard, { type: "side", to: "from" });
    expect(askItem(flipped)).toEqual({ kind: "ask", side: "from", again: false });
    expect(flipped.picked).toBeNull();
    expect(flipped.heard).toEqual(["125|off"]);
    expect(askItem(run(flipped, { type: "side", to: "to" }))).toEqual({ kind: "ask", side: "to", again: false });
  });

  it("an elevator asks if you need one, then where you are going step-free (owner, 2026-11-28)", () => {
    // Overview: what is broken. Then "Do you need an elevator?".
    const need = run(askStart(1, true, true, "need"), ended);
    expect(askItem(need)).toEqual({ kind: "ask", side: "need", again: false });
    // "Stairs are fine": one step, then "Anywhere else?".
    const stairs = run(need, ended, { type: "pick", key: "stairs", steps: 1 });
    expect(askItem(stairs)).toEqual({ kind: "alt", i: 0 });
    expect(askItem(run(stairs, ended))).toEqual({ kind: "ask", side: "need", again: true });
    // "I need step-free": the step-free question, then only the picked detour.
    const sf = run(stairs, ended, { type: "side", to: "step-free" });
    expect(askItem(sf)).toEqual({ kind: "ask", side: "step-free", again: false });
    const bd = run(sf, ended, { type: "pick", key: "bd", steps: 4 });
    expect(askItem(bd)).toEqual({ kind: "alt", i: 0 });
    expect(bd.heard).toEqual(["stairs"]);
  });

  it("the arrows say the step they land on and carry on from it", () => {
    const back = run(open, ended, { type: "go", to: 0 });
    expect(back.at).toBe(0);
    expect(back.turn).toBeGreaterThan(open.turn);
    expect(back.playing).toBe(true);
    // They stop at the ends.
    expect(run(open, { type: "go", to: -1 }).at).toBe(0);
    expect(run(open, { type: "go", to: 99 }).at).toBe(3);
  });

  it("a walk with nothing to ask is its overview, and ends there", () => {
    const plain = askStart(2, false, true, "");
    const end = run(plain, ended, ended);
    expect(askItem(end)).toEqual({ kind: "overview", i: 1 });
    expect(end.playing).toBe(false);
    expect(askTotal(end)).toBe(2);
    expect(run(end, { type: "pick", key: "x", steps: 2 })).toBe(end);
  });

  it("opened without a tap, it shows the first step and waits", () => {
    const quiet = askStart(3, true, false, "to");
    expect(quiet.playing).toBe(false);
    expect(run(quiet, ended)).toBe(quiet);
  });
});
