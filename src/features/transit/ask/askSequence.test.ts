import { describe, expect, it } from "vitest";
import { askItem, askReducer, askStart, askTotal, type AskEvent, type AskRun, type AskState } from "./askSequence";

const run = (s: AskState, ...events: AskEvent[]) => events.reduce(askReducer, s);
const ended = { type: "ended" } as const;
/** Ends steps until the walk stops by itself, recording which chip played at each step and what kind it was. */
function playOut(s: AskState, cap = 50) {
  const seen: Array<{ kind: string; picked: string | null }> = [];
  let k = 0;
  while (s.playing && k++ < cap) { seen.push({ kind: askItem(s).kind, picked: s.picked }); s = askReducer(s, ended); }
  return { s, seen };
}

// A notice (owner, 2026-11-29): the overview, then its stops' chips, with no question.
describe("a notice's stops play in turn by themselves", () => {
  const stops: AskRun[] = [{ key: "125|off", steps: 3 }, { key: "116|off", steps: 2 }, { key: "110|off", steps: 2 }];
  const open = askStart(4, true, true, "to", "35318", stops);

  it("plays the overview once, then every chip's steps in order, and ends after the last", () => {
    const { s, seen } = playOut(open);
    expect(seen.map((x) => x.kind)).toEqual(["overview", "overview", "overview", "overview", "alt", "alt", "alt", "alt", "alt", "alt", "alt"]);
    expect(seen.filter((x) => x.kind === "alt").map((x) => x.picked)).toEqual(["125|off", "125|off", "125|off", "116|off", "116|off", "110|off", "110|off"]);
    // No question anywhere: no "Where are you going?", no "Anywhere else?".
    expect(seen.some((x) => x.kind === "ask")).toBe(false);
    expect(s.playing).toBe(false);
    expect(s.heard).toEqual(["125|off", "116|off", "110|off"]);
    expect(askItem(s)).toEqual({ kind: "alt", i: 1 });
    expect(s.picked).toBe("110|off");
    // Nothing moves after the end.
    expect(run(s, ended)).toBe(s);
  });

  it("a tap during the walk plays only that chip, then stops: the walk does not carry on", () => {
    const during = run(open, ended, ended, ended, ended, ended);
    expect(during.picked).toBe("125|off");
    const tapped = run(during, { type: "pick", key: "110|off", steps: 2 });
    expect(askItem(tapped)).toEqual({ kind: "alt", i: 0 });
    expect(askTotal(tapped)).toBe(4 + 2);
    const { s, seen } = playOut(tapped);
    expect(seen.map((x) => x.picked)).toEqual(["110|off", "110|off"]);
    expect(s.playing).toBe(false);
    expect(s.picked).toBe("110|off");
    expect(s.heard).toEqual(["110|off"]);
  });

  it("a tap after the walk has ended plays only that chip, then stops", () => {
    const done = playOut(open).s;
    const { s, seen } = playOut(run(done, { type: "pick", key: "116|off", steps: 2 }));
    expect(seen.map((x) => x.kind)).toEqual(["alt", "alt"]);
    expect(seen.every((x) => x.picked === "116|off")).toBe(true);
    expect(s.playing).toBe(false);
  });

  it("one stop plays its steps after the overview, and ends", () => {
    const one = askStart(4, true, true, "to", "35124", [{ key: "125|off", steps: 3 }]);
    const { s, seen } = playOut(one);
    expect(seen.map((x) => x.kind)).toEqual(["overview", "overview", "overview", "overview", "alt", "alt", "alt"]);
    expect(s.playing).toBe(false);
    expect(askItem(s)).toEqual({ kind: "alt", i: 2 });
  });

  it("the overview plays once per opening: the same walk handed over again (a live refresh) carries on", () => {
    const reopen = { type: "open", overview: 4, asks: true, play: true, side: "to", run: stops, walk: "35318" } as const;
    const opened = run(askStart(4, true, false, "to", "", stops), reopen);
    expect(opened.playing).toBe(true);
    const mid = run(opened, ended, ended, ended, ended, ended, ended);
    expect(run(mid, reopen)).toBe(mid);
    const done = playOut(opened).s;
    expect(run(done, reopen)).toBe(done);
    // Another walk starts from its own overview.
    expect(run(done, { ...reopen, walk: "36214" })).toMatchObject({ at: 0, heard: [], walk: "36214", playing: true });
  });

  it("opened without a tap, it shows the first step and waits", () => {
    const quiet = askStart(4, true, false, "to", "35318", stops);
    expect(quiet.playing).toBe(false);
    expect(run(quiet, ended)).toBe(quiet);
  });
});

describe("an outage keeps its first question", () => {
  it("an elevator asks if you need one, then the step-free detours play in turn (owner, 2026-11-29)", () => {
    const need = run(askStart(1, true, true, "ask", "42 St"), ended);
    expect(askItem(need)).toEqual({ kind: "ask", side: "ask", again: false });
    // The question waits for a tap.
    const waiting = run(need, ended);
    expect(waiting.playing).toBe(false);
    expect(run(waiting, ended)).toBe(waiting);
    // "Stairs are fine": its step, then "Anywhere else?".
    const stairs = run(waiting, { type: "pick", key: "stairs", steps: 1 });
    expect(askItem(stairs)).toEqual({ kind: "alt", i: 0 });
    const again = run(stairs, ended);
    expect(askItem(again)).toEqual({ kind: "ask", side: "ask", again: true });
    // "I need step-free": no question, each detour in turn, then the end.
    const sf = run(again, ended, { type: "side", to: "ask:step-free", run: [{ key: "bd", steps: 2 }, { key: "elev", steps: 1 }] });
    const { s, seen } = playOut(sf);
    expect(seen).toEqual([{ kind: "alt", picked: "bd" }, { kind: "alt", picked: "bd" }, { kind: "alt", picked: "elev" }]);
    expect(s.playing).toBe(false);
    expect(s.heard).toEqual(["stairs", "bd", "elev"]);
    // A tap on a detour plays only that one.
    const tap = playOut(run(sf, { type: "pick", key: "elev", steps: 1 }));
    expect(tap.seen).toEqual([{ kind: "alt", picked: "elev" }]);
    expect(tap.s.playing).toBe(false);
  });

  it("an escalator asks going in or coming out, and ends after the last way left", () => {
    const asked = run(askStart(1, true, true, "ask", "125 St"), ended, ended);
    const going = playOut(run(asked, { type: "pick", key: "in", steps: 2, more: true })).s;
    expect(askItem(going)).toEqual({ kind: "ask", side: "ask", again: true });
    const out = playOut(run(going, { type: "pick", key: "out", steps: 1, more: false })).s;
    expect(askItem(out)).toEqual({ kind: "alt", i: 0 });
    expect(out.heard).toEqual(["in", "out"]);
  });

  it("the overview never plays again after a pick", () => {
    const asked = run(askStart(3, true, true, "ask"), ended, ended, ended, ended);
    const first = playOut(run(asked, { type: "pick", key: "a", steps: 2 }));
    const second = playOut(run(first.s, { type: "pick", key: "b", steps: 2 }));
    expect([...first.seen, ...second.seen].map((x) => x.kind)).not.toContain("overview");
  });
});

describe("the arrows and a walk with nothing to ask", () => {
  it("the arrows say the step they land on and carry on from it", () => {
    const open = askStart(3, true, true, "ask");
    const back = run(open, ended, { type: "go", to: 0 });
    expect(back.at).toBe(0);
    expect(back.turn).toBeGreaterThan(open.turn);
    expect(back.playing).toBe(true);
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
});
