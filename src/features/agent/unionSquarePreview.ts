import type { Trip } from "./schema";


export type Crossing = "enter" | "exit";
// EL217 street landing from the recorded Union Square exit (union-sq-line.json).
const street = [-73.98984, 40.73471] as const;

/** Match the recorded corner, not the illustrative blueprint's exit coordinate. */
export function unionSquareCrossing(trip: Trip, index: number): Crossing | undefined {
  const leg = trip.legs[index];
  if (leg.kind !== "enter" && leg.kind !== "exit") return;
  const { station, portal } = leg;
  if (!/union sq/i.test(station.name) || !portal.elevatorOnly || !portal.stepFree || portal.outage) return;
  if (trip.impacts.some((i) => i.blocks) || trip.elevators.some((s) => /EL21[79]|elevator.*union sq|union sq.*elevator/i.test(s))) return;
  if (Math.hypot((portal.lon - street[0]) * 84300, (portal.lat - street[1]) * 111320) > 25) return;
  const down = leg.kind === "enter";
  const ride = trip.legs[index + (down ? 1 : -1)];
  if (ride?.kind !== "ride" || ride.mode !== "subway" || !/^[NQRW]$/.test(ride.route)) return;
  // Use the local direction at this platform, even for a long ride that later turns.
  const line = down ? ride.coords : [...ride.coords].reverse();
  const near = line.find(([x, y]) => Math.hypot((x - line[0][0]) * 84300, (y - line[0][1]) * 111320) >= 80);
  if (!near || (near[1] - line[0][1]) * (down ? 1 : -1) < 0.0003) return;
  return leg.kind;
}

const crossingCues = {
  enter: ["Take EL217 down to the mezzanine", "Follow signs for uptown N/Q/R/W", "Take EL219 down to the platform", "Continue onto the uptown platform", "Uptown N/Q/R/W platform"],
  exit: ["Follow signs for elevator EL219", "Take EL219 up to the mezzanine", "Follow signs for the street elevator", "Take EL217 up to the street", "14 St & 4 Av, northeast corner"],
};

export const CROSSING_START = 0.06;
// The 57 m concourse needs more time than either lift or the short platform walk.
const boundaries = {
  enter: [CROSSING_START, 0.21, 0.61, 0.76, 0.91],
  exit: [CROSSING_START, 0.21, 0.36, 0.76, 0.91],
};

export const crossingCallouts = (direction: Crossing) => crossingCues[direction].map((text, n) => ({
  f: n ? boundaries[direction][n] : 0, text,
}));

export function crossingFrame(f: number, reduced: boolean, direction: Crossing) {
  const times = boundaries[direction];
  let step = 0;
  while (step + 1 < times.length && f >= times[step + 1]) step++;
  const phase = reduced || step === 4 ? 0 : Math.max(0, (f - times[step]) / (times[step + 1] - times[step]));
  const edge = Math.max(0, Math.min(1, f / CROSSING_START, (1 - f) / CROSSING_START));
  return { progress: (step + phase) / 4, opacity: reduced ? 1 : edge * edge * (3 - 2 * edge) };
}
