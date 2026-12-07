import { useSyncExternalStore } from "react";

/**
 * What the camera does on a walk, the way Apple and Google Maps navigate on foot (owner, 2026-11-28):
 * - "overview": the whole route for a moment after Walk me there;
 * - "follow": close in around you, tilted a little, the way you walk pointing up, moving with you;
 * - "paused": you panned or zoomed by hand, so the camera stays put and Re-center waits where Locate sits;
 * - "off": no walk, the normal map.
 * Pure, for tests; the store below is the one copy the map and the buttons share. Memory only.
 */
export type WalkFollow =
  | { kind: "off" }
  | { kind: "overview"; until: number }
  | { kind: "follow" }
  | { kind: "paused" };

export type WalkFollowEvent =
  | { type: "start"; now: number }
  | { type: "tick"; now: number }
  | { type: "user-move" }
  | { type: "recenter" }
  | { type: "end" };

/** How long the whole route shows before the camera closes in. */
export const OVERVIEW_MS = 2000;
/** Walking zoom: a block or two around you. */
export const FOLLOW_ZOOM = 18;
/** A slight tilt, enough to read as "ahead of you" without hiding the street. */
export const FOLLOW_PITCH = 40;

const OFF: WalkFollow = { kind: "off" };

export function nextWalkFollow(s: WalkFollow, e: WalkFollowEvent): WalkFollow {
  switch (e.type) {
    case "start":
      return { kind: "overview", until: e.now + OVERVIEW_MS };
    case "tick":
      return s.kind === "overview" && e.now >= s.until ? { kind: "follow" } : s;
    case "user-move":
      return s.kind === "follow" || s.kind === "overview" ? { kind: "paused" } : s;
    case "recenter":
      return s.kind === "paused" ? { kind: "follow" } : s;
    case "end":
      return s.kind === "off" ? s : OFF;
  }
}

/** Where the following camera stands: on you, close, a little tilted, your way up. */
export function followCamera(here: { lon: number; lat: number }, heading: number | null): { center: [number, number]; zoom: number; pitch: number; bearing: number } {
  return { center: [here.lon, here.lat], zoom: FOLLOW_ZOOM, pitch: FOLLOW_PITCH, bearing: heading ?? 0 };
}

/** Tag on camera moves the walk makes itself, so they never count as a hand on the map. */
export const WALK_MOVE = { walkMove: true } as const;
/** Tag on moves a button makes for the person (+ and −), which pause following like a pinch does. */
export const BY_HAND = { byHand: true } as const;

/** True when a camera move came from the person: a drag, a pinch, a wheel, or + and −. */
export function movedByHand(ev: { originalEvent?: unknown; byHand?: boolean; walkMove?: boolean }): boolean {
  if (ev.walkMove) return false;
  return Boolean(ev.originalEvent) || Boolean(ev.byHand);
}

let state: WalkFollow = OFF;
const subs = new Set<() => void>();

export function sendWalkFollow(e: WalkFollowEvent): void {
  const next = nextWalkFollow(state, e);
  if (next === state) return;
  state = next;
  subs.forEach((f) => f());
}

export function walkFollow(): WalkFollow {
  return state;
}

export function useWalkFollow(): WalkFollow {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => state, () => OFF);
}
