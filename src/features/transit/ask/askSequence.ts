/**
 * The order a walk that asks plays in (owner, 2026-11-29, `docs/design/notice-ask-preview.html`). Pure: the player
 * and the tests drive it.
 *
 * The overview plays once per opening (what changed, who it leaves alone, the MTA's tips, when), never again.
 *
 * A notice's stops ("125 St", "116 St") ask nothing: their chips are up from the start and, if the rider taps none, the walk
 * plays every chip's steps in turn, each chip lit while it plays, and ends after the last. A tap, during that or
 * after, plays only that chip's steps and stops; the walk does not carry on by itself. One stop plays its steps
 * after the overview and ends.
 *
 * An elevator or escalator outage keeps its first question ("Do you need an elevator?", "Going in or coming out?"),
 * which waits for a tap; picking one plays it, then "Anywhere else?" (or only the chips not heard yet, on a side
 * that is not asked again). "I need step-free" switches to the step-free detours, which ask nothing and walk in turn
 * like a notice's stops.
 *
 * Positions run over one list: the overview's steps, then the question when the side asks one, then the playing
 * chip's steps. A walk with nothing to ask is its overview alone.
 */

/** The questions' words, in English; the player translates them, and the server makes their speech ahead. */
export const ASK_QUESTIONS = {
  again: "Anywhere else?",
  need: "Do you need an elevator?",
} as const;

/** A chip the walk can play by itself: its key and how many steps it has. */
export interface AskRun { key: string; steps: number }

export interface AskState {
  /** Steps in the overview. */
  overview: number;
  /** True when there are chips after the overview. */
  asks: boolean;
  /** True when this side asks no question: its chips play in turn by themselves. */
  quiet: boolean;
  /** Steps in the playing chip (0 before one plays). */
  alt: number;
  /** Where the walk is, over overview, question, chip. */
  at: number;
  /** The chip whose steps are playing or last played on this side. */
  picked: string | null;
  /** Chips still to play by themselves, in order; emptied by a tap. */
  queue: AskRun[];
  /** Chips already played to the end, in the order heard. */
  heard: string[];
  /** Which question is asked: a side's key. */
  side: string;
  /** True once a chip has played on a side that asks: the question becomes "Anywhere else?". */
  again: boolean;
  /** False when the picked chip is the last one left on a side that asks: the walk ends after it. */
  more: boolean;
  /** True while the walk moves on by itself; false once it waits on the question or has ended. */
  playing: boolean;
  /** Which walk is open: its words, so a feed refresh that hands over the same walk again does not restart it. */
  walk: string;
  /** Counts each start of a step, so the player says it again when an arrow lands on the step already showing. */
  turn: number;
}

export type AskEvent =
  /**
   * `run` lists the first side's chips when that side asks no question. `walk` names the walk by its words; opening
   * the walk already open changes nothing, so the overview plays once.
   */
  | { type: "open"; overview: number; asks: boolean; play: boolean; side: string; run?: AskRun[]; walk?: string }
  /** The step at `at` has been said (and shown long enough). */
  | { type: "ended" }
  /** A tap on a chip: only its steps play. `more: false` when nothing else is left to pick on a side that asks. */
  | { type: "pick"; key: string; steps: number; more?: boolean }
  /** A chip that switches the side ("I need step-free"); `run` when that side asks no question. */
  | { type: "side"; to: string; run?: AskRun[] }
  /** The back and next arrows: say that step, then carry on from it. */
  | { type: "go"; to: number }
  | { type: "stop" };

export type AskItem = { kind: "overview"; i: number } | { kind: "ask"; side: string; again: boolean } | { kind: "alt"; i: number };

export const askStart = (overview: number, asks: boolean, play: boolean, side = "", walk = "", run?: AskRun[]): AskState => {
  const quiet = Boolean(run);
  const queue = (run ?? []).filter((r) => r.steps > 0);
  const s: AskState = {
    walk, overview, asks: asks && (quiet ? queue.length > 0 : overview > 0), quiet, alt: 0, at: 0, picked: null, queue,
    heard: [], side, again: false, more: true, playing: play && (overview > 0 || queue.length > 0), turn: 0,
  };
  // No overview: the first chip is where the walk starts.
  return overview === 0 && s.asks && quiet ? { ...next(s), playing: s.playing, turn: 0 } : s;
};

/** 1 when the side's question has a place: a side that asks nothing has none. */
const asked = (s: AskState) => (s.asks && !s.quiet ? 1 : 0);

/** How many positions there are: the overview, the question when there is one, and the playing chip. */
export const askTotal = (s: AskState): number => s.overview + (s.asks ? asked(s) + s.alt : 0);

/** What is at a position (the current one by default). */
export function askItem(s: AskState, at = s.at): AskItem {
  if (!s.asks || (at < s.overview) || (s.quiet && s.alt === 0)) return { kind: "overview", i: Math.max(0, Math.min(at, s.overview - 1)) };
  if (!s.quiet && at === s.overview) return { kind: "ask", side: s.side, again: s.again };
  return { kind: "alt", i: at - s.overview - asked(s) };
}

/** The next chip in the queue starts, or the walk ends. */
function next(s: AskState): AskState {
  const [first, ...rest] = s.queue;
  if (!first) return { ...s, playing: false };
  return { ...s, picked: first.key, alt: first.steps, queue: rest, at: s.overview, playing: true, turn: s.turn + 1 };
}

export function askReducer(s: AskState, e: AskEvent): AskState {
  switch (e.type) {
    case "open":
      // The same walk again (the live feed refreshed every 30 s and rebuilt it): carry on where it is.
      if (e.walk && e.walk === s.walk) return s;
      return askStart(e.overview, e.asks, e.play, e.side, e.walk, e.run);
    case "stop":
      return s.playing ? { ...s, playing: false } : s;
    case "ended": {
      if (!s.playing) return s;
      const item = askItem(s);
      // The question waits for a tap.
      if (item.kind === "ask") return { ...s, playing: false };
      if (s.at + 1 < askTotal(s)) return { ...s, at: s.at + 1, turn: s.turn + 1 };
      // The overview has ended on a side that asks nothing: its chips play in turn.
      if (item.kind === "overview") return s.asks && s.quiet ? next(s) : { ...s, playing: false };
      if (!s.picked) return { ...s, playing: false };
      const heard = s.heard.includes(s.picked) ? s.heard : [...s.heard, s.picked];
      // A side that asks nothing: the next chip, or the end (a tap emptied the queue).
      if (s.quiet) return next({ ...s, heard });
      // A side that asks: "Anywhere else?", without the overview, or the end when nothing is left.
      if (!s.more) return { ...s, heard, playing: false };
      return { ...s, heard, again: true, at: s.overview, turn: s.turn + 1 };
    }
    case "pick":
      if (!s.asks || e.steps <= 0) return s;
      // A tap plays only that chip, and the walk stops after it.
      return { ...s, picked: e.key, alt: e.steps, queue: [], more: s.quiet ? false : e.more ?? true, at: s.overview + asked(s), playing: true, turn: s.turn + 1 };
    case "side": {
      if (!s.asks) return s;
      // The other question's chips: nothing on them is picked yet. One that asks says its question; one that asks
      // nothing plays its chips in turn.
      const base = { ...s, side: e.to, picked: null, alt: 0, again: false, more: true, at: s.overview, playing: true, turn: s.turn + 1 };
      if (!e.run) return { ...base, quiet: false, queue: [] };
      return next({ ...base, quiet: true, queue: e.run.filter((r) => r.steps > 0) });
    }
    case "go": {
      const to = Math.max(0, Math.min(askTotal(s) - 1, e.to));
      return { ...s, at: to, playing: true, turn: s.turn + 1 };
    }
  }
}
