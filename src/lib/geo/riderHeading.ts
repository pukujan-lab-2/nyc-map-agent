import { useSyncExternalStore } from "react";
import type { HeadingSource } from "@/lib/compass/heading";

/**
 * Which way the rider faces, chosen once and shared by the dot's cone, the walk camera and street view
 * (owner, 2026-11-28: one heading everywhere). In order: the phone's compass, then the way they are
 * walking (the GPS course, or the bearing between fixes), then, on a walk, the route's own direction.
 * Memory only.
 */
export type RiderHeadingFrom = HeadingSource | "route";

export function pickRiderHeading(facing: { heading: number | null; source: HeadingSource }, route: number | null): { heading: number | null; from: RiderHeadingFrom } {
  if (facing.heading !== null && facing.source !== "none") return { heading: facing.heading, from: facing.source };
  if (route !== null) return { heading: route, from: "route" };
  return { heading: null, from: "none" };
}

/** A route's direction says less than a compass: the cone opens wide. */
export const ROUTE_SPREAD = 50;

let routeBearing: number | null = null;
let rider: number | null = null;
/** Walking guidance draws its own arrow for you (street level, classic Navigate); the dot steps aside then. */
let guidePuck = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => (subs.add(f), () => subs.delete(f));

/** The walk's route direction at the rider, the last fallback; null when no walk is on. */
export function setWalkRouteBearing(deg: number | null): void {
  if (deg === routeBearing) return;
  routeBearing = deg;
  emit();
}

export function useWalkRouteBearing(): number | null {
  return useSyncExternalStore(subscribe, () => routeBearing, () => null);
}

/** Set by the dot, which reads the compass: everything else reads it from here. */
export function setRiderHeading(deg: number | null): void {
  if (deg === rider) return;
  rider = deg;
  emit();
}

export function riderHeading(): number | null {
  return rider;
}

export function useRiderHeading(): number | null {
  return useSyncExternalStore(subscribe, () => rider, () => null);
}

export function setGuidePuck(on: boolean): void {
  if (on === guidePuck) return;
  guidePuck = on;
  emit();
}

export function guidePuckShown(): boolean {
  return guidePuck;
}
