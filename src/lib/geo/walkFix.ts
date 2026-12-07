/**
 * Walking guidance's own reading of the rider's position (owner, Elmhurst, 2026-11-29: the dot jumped around after
 * switching apps, and walking past the turn only ever said "turn around"). Three pure parts, so tests drive them:
 *
 * - `steadyFix`: which GPS readings to believe. iPhone stops a web page's GPS in the background, and the first
 *   readings after coming back are coarse (Wi-Fi or cell, often 50 to 300 m off). A reading much vaguer than the last
 *   good one, or a jump no walker could make, keeps the last good spot until GPS settles.
 * - `snapToRoute`: a believed spot within a few metres of the route sits on it, as Google and Apple Maps draw it.
 * - `offRouteStep`: when the rider has clearly left the route (or kept walking away from the next turn), it is time
 *   to fetch a new route from where they are, at most once every so often.
 */

export type Pos = [number, number];
export interface Reading { lon: number; lat: number; accuracy: number; at: number }

const M_PER_DEG = 111_320;
export function metresApart(a: Pos, b: Pos): number {
  const cos = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((b[0] - a[0]) * M_PER_DEG * cos, (b[1] - a[1]) * M_PER_DEG);
}

/** Faster than this between two readings is a GPS jump, not a walk (a brisk run is about 4 m/s). */
const MAX_WALK_MPS = 4;
/** A reading this sure is believed without needing a second confirmation when plausible. */
const SURE_M = 25;
/** Readings vaguer than this are blended smoothly up to BLEND_MAX_M instead of frozen. */
const VAGUE_M = 40;
/** Moderate-accuracy readings (40..100 m) blend smoothly rather than freezing for 12 s. */
const BLEND_MAX_M = 100;
/** A single-reading jump larger than this beyond the walk envelope needs 2 consecutive agreeing fixes. */
const TELEPORT_SLACK_M = 35;
/** How long a held spot waits for a better reading before taking what GPS gives. */
const HOLD_MS = 12_000;

export interface SteadyState { good: Reading | null; heldSince: number | null; pending?: Reading | null }
export const initialSteady: SteadyState = { good: null, heldSince: null, pending: null };

/** The next believed spot for one reading. */
export function steadyFix(s: SteadyState, r: Reading): SteadyState {
  const g = s.good;
  if (!g) return { good: r, heldSince: null, pending: null };
  const dt = Math.max(0.001, (r.at - g.at) / 1000);
  const d = metresApart([g.lon, g.lat], [r.lon, r.lat]);
  const envelope = Math.max(g.accuracy, r.accuracy) + MAX_WALK_MPS * dt;
  const plausible = d <= envelope;
  // Two consecutive fixes agreeing at a new spot confirm an app-switch or tunnel exit jump.
  const confirmedPending = s.pending
    && (r.at - s.pending.at) <= 15_000
    && metresApart([s.pending.lon, s.pending.lat], [r.lon, r.lat]) <= 25;
  if (!plausible && d > envelope + TELEPORT_SLACK_M) {
    if (confirmedPending && r.accuracy <= BLEND_MAX_M) return { good: r, heldSince: null, pending: null };
    return { good: g, heldSince: s.heldSince ?? r.at, pending: r };
  }
  if (r.accuracy <= SURE_M || (r.accuracy <= Math.max(VAGUE_M, g.accuracy * 1.5) && plausible)) {
    return { good: r, heldSince: null, pending: null };
  }
  // Moderate urban-canyon accuracy (40..100 m): glide smoothly toward the new reading instead of freezing for 12 s.
  if (r.accuracy <= BLEND_MAX_M && plausible) {
    const alpha = Math.min(0.35, Math.max(0.12, (g.accuracy / (g.accuracy + r.accuracy)) * 0.45));
    const blended: Reading = {
      lon: g.lon + (r.lon - g.lon) * alpha,
      lat: g.lat + (r.lat - g.lat) * alpha,
      accuracy: Math.round(g.accuracy + (r.accuracy - g.accuracy) * alpha),
      at: r.at,
    };
    return { good: blended, heldSince: null, pending: null };
  }
  // Very coarse (>100 m): hold the last good spot, but not forever.
  const since = s.heldSince ?? r.at;
  if (r.at - since >= HOLD_MS) return { good: r, heldSince: null, pending: null };
  return { good: g, heldSince: since, pending: null };
}

/** The point on the route nearest `p`, and how far it is, in metres. */
export function nearestOnRoute(coords: Pos[], p: Pos): { at: Pos; metres: number } {
  let best: { at: Pos; metres: number } = { at: coords[0] ?? p, metres: coords[0] ? metresApart(coords[0], p) : Infinity };
  const cos = Math.cos((p[1] * Math.PI) / 180);
  for (let i = 1; i < coords.length; i += 1) {
    const a = coords[i - 1], b = coords[i];
    const ax = (a[0] - p[0]) * cos, ay = a[1] - p[1];
    const dx = (b[0] - a[0]) * cos, dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const at: Pos = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const m = metresApart(at, p);
    if (m < best.metres) best = { at, metres: m };
  }
  return best;
}

/** On the route when within this many metres of it (or the reading's own uncertainty, if smaller). */
const SNAP_M = 20;
/** The spot to draw: on the route when the rider is clearly walking it. */
export function snapToRoute(coords: Pos[], p: Pos, accuracy: number): Pos {
  if (coords.length < 2) return p;
  const n = nearestOnRoute(coords, p);
  return n.metres <= Math.min(SNAP_M, Math.max(8, accuracy)) ? n.at : p;
}

/** Off the route by more than this (or the reading's uncertainty, if larger) counts as off. */
const OFF_M = 35;
/** Off, or walking away from the next turn, this long before asking for a new route. */
const OFF_FOR_MS = 5_000;
/** At most one new route this often. */
const COOLDOWN_MS = 15_000;
/** Readings vaguer than this never start a new route. */
const SHARP_M = 40;

export interface OffState { since: number | null; last: number | null }
export const initialOff: OffState = { since: null, last: null };

/**
 * One reading's say on rerouting. `offBy`: metres from the route; `away`: walking away from the next turn (the
 * wrong-way check). Returns the next state and whether to fetch a new route from here now.
 */
export function offRouteStep(s: OffState, r: { offBy: number; away: boolean; accuracy: number; at: number }): { state: OffState; reroute: boolean } {
  if (r.accuracy > SHARP_M) return { state: s, reroute: false };
  const off = r.offBy > Math.max(OFF_M, r.accuracy) || r.away;
  if (!off) return { state: { ...s, since: null }, reroute: false };
  const since = s.since ?? r.at;
  const ready = r.at - since >= OFF_FOR_MS && (s.last === null || r.at - s.last >= COOLDOWN_MS);
  return ready ? { state: { since: null, last: r.at }, reroute: true } : { state: { ...s, since }, reroute: false };
}
