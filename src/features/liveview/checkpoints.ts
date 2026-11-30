import { pickGuideLandmarks, type GuideLandmark, type GuidePick } from "@/lib/guide/landmarkGuide";

/**
 * A landmark with a photo just ahead, as a hint in the walk's tray; never repeat one the walker confirmed. Only near
 * ones: a skyline tower 700 m away is no help finding a door 170 m away (owner, 2026-11-29).
 */
export const HINT_M = 400;
export function nextCheckpoint(at: { lon: number; lat: number }, heading: number, list: readonly GuideLandmark[], confirmed: readonly string[]): GuidePick | null {
  return pickGuideLandmarks(at, heading, {
    max: list.length, maxDistanceM: HINT_M,
    list: list.filter((l) => l.picture && !confirmed.includes(l.id)),
  }).find((p) => p.turn !== null && Math.abs(p.turn) <= 90) ?? null;
}
