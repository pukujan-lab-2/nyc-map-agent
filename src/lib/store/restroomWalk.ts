import { useSyncExternalStore } from "react";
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
