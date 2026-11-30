/**
 * The one reminder after a restroom walk (owner, 2026-11-30): nobody knows at the door whether they will get to use
 * it, so nothing is asked on arrival. The visit is remembered on the phone, and one question comes later, once the
 * rider has been there a while or has walked away: "Jollibee: did you get to use the restroom?". It is asked once,
 * and forgotten if they never open the app that day. Only a walk the phone itself made counts; a Street view preview
 * is never remembered.
 */
export interface Visit {
  id: string;
  name: string;
  lon: number;
  lat: number;
  /** When the phone arrived (ms since epoch). */
  arrivedAt: number;
}

/** Ask once they have been there this long. */
export const ASK_AFTER_MS = 10 * 60_000;
/** Or once they are this far away again... */
export const AWAY_M = 100;
/** ...and at least this long after arriving (a few metres of GPS wander at the door is not leaving). */
export const AWAY_AFTER_MS = 2 * 60_000;
/** A visit not asked about within this long is forgotten. */
export const FORGET_MS = 6 * 3_600_000;

const M_PER_DEG = 111_320;
function metres(a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  const cos = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot((b.lon - a.lon) * M_PER_DEG * cos, (b.lat - a.lat) * M_PER_DEG);
}

/** What to do about a remembered visit now: wait, ask, or forget it. */
export function visitDue(v: Visit, now: number, here: { lon: number; lat: number } | null): "wait" | "ask" | "forget" {
  const since = now - v.arrivedAt;
  if (since < 0 || since > FORGET_MS) return "forget";
  if (since >= ASK_AFTER_MS) return "ask";
  if (since >= AWAY_AFTER_MS && here && metres(here, v) > AWAY_M) return "ask";
  return "wait";
}

const KEY = "restroom-visit";

/** The remembered visit, if any. Local storage can be missing or blocked; then there is none. */
export function loadVisit(): Visit | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Visit>;
    return typeof v.id === "string" && typeof v.name === "string" && Number.isFinite(v.lon) && Number.isFinite(v.lat) && Number.isFinite(v.arrivedAt) ? (v as Visit) : null;
  } catch {
    return null;
  }
}

/** Remembers this visit, replacing any earlier one. */
export function saveVisit(v: Visit): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* No storage: no reminder. */
  }
}

export function clearVisit(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* Nothing to clear. */
  }
}
