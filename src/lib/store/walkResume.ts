import type { RestroomWalkTarget } from "./restroomWalk";

/**
 * A walk that survives the page reloading (owner, Times Square, 2026-11-29: after a few minutes in Google Maps,
 * the browser had thrown the tab away; coming back, the page loaded from scratch, the walk was gone and the dot
 * started a block off). While a walk to a restroom runs, this tab's session storage keeps where it goes, when it
 * started, and the last position walking guidance believed. A reload within {@link RESUME_MS} picks the walk up
 * again from there. Session storage stays in this tab and goes with it; the record is cleared as soon as the walk
 * ends, arrives, or another route replaces it.
 */
export interface WalkRecord {
  target: RestroomWalkTarget;
  startedAt: number;
  /** The last reading walking guidance believed (walkFix.ts), so the dot does not start from a coarse first reading. */
  lastGood?: { lon: number; lat: number; accuracy: number; at: number } | null;
}

/** A walk older than this is not picked up again. */
export const RESUME_MS = 2 * 3_600_000;
const KEY = "nma:walk";

export function loadWalk(now = Date.now()): WalkRecord | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const w = JSON.parse(raw) as WalkRecord;
    if (!w?.target?.id || !Number.isFinite(w.target.lon) || !Number.isFinite(w.target.lat) || !Number.isFinite(w.startedAt)) return null;
    if (now - w.startedAt > RESUME_MS || now < w.startedAt) {
      clearWalk();
      return null;
    }
    return w;
  } catch {
    return null;
  }
}

export function saveWalk(w: WalkRecord): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(w));
  } catch {
    /* No storage: a reload ends the walk, as before. */
  }
}

/** Keeps the last believed position on the walk being saved, if it is the walk to `end`. */
export function saveLastGood(end: { lon: number; lat: number }, good: NonNullable<WalkRecord["lastGood"]>): void {
  const w = loadWalk();
  if (!w || Math.abs(w.target.lon - end.lon) > 1e-6 || Math.abs(w.target.lat - end.lat) > 1e-6) return;
  saveWalk({ ...w, lastGood: good });
}

export function clearWalk(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* Nothing to clear. */
  }
}

/** Where the map last looked in this tab, so a reload starts there and not at the whole city. */
export interface MapView { lon: number; lat: number; zoom: number; bearing: number }
const VIEW_KEY = "nma:view";

export function loadView(): MapView | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(VIEW_KEY) ?? "null") as MapView | null;
    return v && [v.lon, v.lat, v.zoom, v.bearing].every(Number.isFinite) ? v : null;
  } catch {
    return null;
  }
}

export function saveView(v: MapView): void {
  try {
    window.sessionStorage.setItem(VIEW_KEY, JSON.stringify(v));
  } catch {
    /* No storage: a reload starts at the city, as before. */
  }
}
