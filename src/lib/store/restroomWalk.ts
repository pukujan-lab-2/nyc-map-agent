import { useSyncExternalStore } from "react";
import type { OpenState } from "@/lib/openHours";
import type { RestroomFloor } from "@/lib/restroomFloor";

/**
 * The restroom a walk is heading to (#249), on the phone only: the arrival
 * question asks about it, and the street-view mini map points to it rather
 * than to the nearest public restroom. Cleared on arrival or when the walk
 * ends somewhere else.
 */
export interface RestroomWalkTarget {
  id: string;
  name: string;
  lon: number;
  lat: number;
  business: boolean;
  /** Its floor, for the step at the entrance ("Go up one level to Level 2"). */
  floor?: RestroomFloor | null;
  /** For the store's photo on arrival. */
  address?: string | null;
  googlePlaceId?: string | null;
  /** Its hours, for the card after the arrival question. */
  open?: OpenState;
  fee?: boolean | null;
  /** Preview in Street view: the walk plays at street level; the rider is not there. */
  preview?: boolean;
}

let target: RestroomWalkTarget | null = null;
const listeners = new Set<() => void>();

export function setRestroomWalk(next: RestroomWalkTarget | null): void {
  target = next;
  for (const l of listeners) l();
}

export function useRestroomWalk(): RestroomWalkTarget | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => target,
  );
}

/**
 * Where the last restroom walk arrived, and when: for a little while a shop
 * card opened there leaves out "Directions from here" and Save as Home or Work
 * (owner, 2026-11-29: "literally no point" once you are at the door).
 */
let arrived: { lon: number; lat: number; at: number } | null = null;
const ARRIVED_KEEP_MS = 30 * 60_000;
const ARRIVED_NEAR_M = 40;

export function setRestroomArrived(at: { lon: number; lat: number } | null, now = Date.now()): void {
  arrived = at ? { lon: at.lon, lat: at.lat, at: now } : null;
}

/** True when a restroom walk arrived within 40 m of this point in the last half hour. */
export function arrivedNear(p: { lon: number; lat: number }, now = Date.now()): boolean {
  if (!arrived || now - arrived.at > ARRIVED_KEEP_MS) return false;
  const k = Math.cos(((p.lat + arrived.lat) / 2) * (Math.PI / 180));
  return Math.hypot((p.lon - arrived.lon) * k * 111_320, (p.lat - arrived.lat) * 110_540) <= ARRIVED_NEAR_M;
}
