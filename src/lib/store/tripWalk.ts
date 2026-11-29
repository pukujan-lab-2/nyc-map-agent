/**
 * A walk told somewhere else, played as a trip (owner, 2026-11-28): a notice's chosen alternative that leaves the
 * station (walk out, take a bus, go to another station) is handed to the trip player, which plays it in its Auto
 * view, 3D in and around stations and on the ride, Street on the walks. The transit feature builds the legs
 * (src/features/transit/noticeTrip.ts); the agent feature plays them. Neither imports the other, so the legs are
 * described here, in the trip contract's own shape (src/features/agent/schema.ts), and the player registers.
 */
export type Pos = [number, number];

/** A station entrance or exit, as the trip contract's `portal`. */
export interface WalkPortal { lon: number; lat: number; label: string; type: string; elevatorOnly: boolean; outage: null; note: null; stepFree?: boolean }
export interface WalkStation { id: string; name: string; lon: number; lat: number }

export type WalkLeg =
  | { kind: "walk"; label: string; coords: Pos[]; durationS: number; distanceM: number; turns: Array<{ at: Pos; text: string }> }
  | {
      kind: "ride"; mode: "subway" | "bus"; route: string; label: string; coords: Pos[]; durationS: number; stops: Array<{ at: Pos; text: string }>;
      underground: boolean; geometrySource: "straight-line"; fromStop?: string; toStop?: string; color?: string;
    }
  | { kind: "enter" | "exit"; station: WalkStation; portal: WalkPortal; label: string };

export interface TripWalk {
  /** Stable for the same walk, so playing it again does not start a new trip. */
  id: string;
  origin: { label: string; at: Pos };
  destination: { label: string; at: Pos };
  legs: WalkLeg[];
}

type Listener = (walk: TripWalk) => void;
let listener: Listener | null = null;
let pending: TripWalk | null = null;

/**
 * Play a walk in the trip player. A walk asked for before the player has loaded is kept and played once it does.
 * True when it will play.
 */
export function playTripWalk(walk: TripWalk): boolean {
  if (listener) listener(walk);
  else pending = walk;
  return true;
}

/** The trip player registers here; the returned function unregisters. */
export function onTripWalk(fn: Listener): () => void {
  listener = fn;
  if (pending) {
    const w = pending;
    pending = null;
    fn(w);
  }
  return () => {
    if (listener === fn) listener = null;
  };
}
