/**
 * The order a notice walk plays in when it asks where the rider is going (owner approved
 * `docs/design/notice-ask-preview.html`, 2026-11-28): the overview once (what changed, who it leaves alone, when),
 * then the question, then only the alternative the rider picks. When that ends it asks "Anywhere else?"; picking
 * another plays only that one, and the overview never plays again. Pure: the player and the tests drive it.
 *
 * A walk can ask more than one question, each a "side" with its own chips: a skip asks "Where are you going?" and
 * switches to "Which stop are you leaving from?"; an elevator outage asks "Do you need an elevator?" and, for
 * step-free riders, "Where are you going, step-free?". A chip either plays its steps or switches the side.
 *
 * Positions run over one list: the overview's steps, then the question, then the picked alternative's steps.
 * A walk with nothing to ask is its overview alone.
 */

/** The questions' words, in English; the player translates them, and the server makes their speech ahead. */
export const ASK_QUESTIONS = {
  where: "Where are you going?",
  from: "Which stop are you leaving from?",
  again: "Anywhere else?",
  need: "Do you need an elevator?",
  stepFree: "Where are you going, step-free?",
} as const;

export interface AskState {
  /** Steps in the overview. */
  overview: number;
  /** True when there is a question to ask after the overview. */
  asks: boolean;
  /** Steps in the picked alternative (0 before a pick). */
  alt: number;
  /** Where the walk is, over overview, question, alternative. */
  at: number;
  /** The choice whose steps are playing or last played on this side. */
  picked: string | null;
  /** Choices already played to the end, in the order heard. */
  heard: string[];
  /** Which question is asked: a side's key. */
  side: string;
  /** True once an alternative has played: the question becomes "Anywhere else?". */
  again: boolean;
  /** True while the walk moves on by itself; false once it waits on the question or has ended. */
  playing: boolean;
  /** Counts each start of a step, so the player says it again when an arrow lands on the step already showing. */
  turn: number;
}

export type AskEvent =
  | { type: "open"; overview: number; asks: boolean; play: boolean; side: string }
  /** The step at `at` has been said (and shown long enough). */
  | { type: "ended" }
  | { type: "pick"; key: string; steps: number }
  /** A chip that asks another question ("Leaving from one of these", "I need step-free"). */
  | { type: "side"; to: string }
  /** The back and next arrows: say that step, then carry on from it. */
  | { type: "go"; to: number }
  | { type: "stop" };

export type AskItem = { kind: "overview"; i: number } | { kind: "ask"; side: string; again: boolean } | { kind: "alt"; i: number };

export const askStart = (overview: number, asks: boolean, play: boolean, side = ""): AskState => ({
  overview, asks: asks && overview > 0, alt: 0, at: 0, picked: null, heard: [], side, again: false, playing: play && overview > 0, turn: 0,
});

/** How many positions there are: the overview, the question when there is one, and the picked alternative. */
export const askTotal = (s: AskState): number => s.overview + (s.asks ? 1 + s.alt : 0);

/** What is at a position (the current one by default). */
export function askItem(s: AskState, at = s.at): AskItem {
  if (at < s.overview || !s.asks) return { kind: "overview", i: Math.min(at, s.overview - 1) };
  if (at === s.overview) return { kind: "ask", side: s.side, again: s.again };
  return { kind: "alt", i: at - s.overview - 1 };
}

export function askReducer(s: AskState, e: AskEvent): AskState {
  switch (e.type) {
    case "open":
      return askStart(e.overview, e.asks, e.play, e.side);
    case "stop":
      return s.playing ? { ...s, playing: false } : s;
    case "ended": {
      if (!s.playing) return s;
      const item = askItem(s);
      // The question waits for a tap.
      if (item.kind === "ask") return { ...s, playing: false };
      if (s.at + 1 < askTotal(s)) return { ...s, at: s.at + 1, turn: s.turn + 1 };
      // The picked alternative has ended: ask again, without the overview.
      if (item.kind === "alt" && s.picked) {
        const heard = s.heard.includes(s.picked) ? s.heard : [...s.heard, s.picked];
        return { ...s, heard, again: true, at: s.overview, turn: s.turn + 1 };
      }
      return { ...s, playing: false };
    }
    case "pick":
      if (!s.asks) return s;
      return { ...s, picked: e.key, alt: e.steps, at: e.steps > 0 ? s.overview + 1 : s.overview, playing: true, turn: s.turn + 1 };
    case "side":
      if (!s.asks) return s;
      // The other question's chips: nothing on them is picked yet, and its question is said.
      return { ...s, side: e.to, picked: null, alt: 0, again: false, at: s.overview, playing: true, turn: s.turn + 1 };
    case "go": {
      const to = Math.max(0, Math.min(askTotal(s) - 1, e.to));
      return { ...s, at: to, playing: true, turn: s.turn + 1 };
    }
  }
}
