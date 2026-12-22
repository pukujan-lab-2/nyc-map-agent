import type { Vehicle } from "./model";

export function metresApart(a: { lon: number; lat: number }, b: { lon: number; lat: number }) {
  const k = 111_320;
  return Math.hypot((a.lon - b.lon) * k * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * k);
}
/** A schematic offset to the right of travel. On the shared Queens alignment
 * the express runs down the middle. Taper the change at either end. */
export function laneOffset(route: string, m: number, stops: Record<string, number>) {
  if (route !== "7" && route !== "7X") return 3;
  const a = stops["707"], b = stops["712"];
  if (a == null || b == null) return 3;
  const mix = Math.max(0, Math.min(1, (m - a) / 120, (b - m) / 120));
  return 3 + ((route === "7X" ? 0 : 7) - 3) * mix;
}

/** Only infer proximity for matching services approaching the same platform.
 * This cannot establish a signal hold or the dispatcher's track assignment. */
export function nearbyLeaders(list: Vehicle[], now: number) {
  const groups = new Map<string, Vehicle[]>();
  const leaders = new Map<string, string>();
  for (const v of list) {
    if (v.system !== "subway" || v.reportTime == null || now - v.reportTime > 60 ||
        v.progress == null || !v.platform || !/[NS]$/.test(v.platform)) continue;
    const key = v.route + "|" + v.platform;
    const group = groups.get(key) ?? [];
    group.push(v);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    group.sort((a,b) => b.progress! - a.progress!);
    for (let i = 1; i < group.length; i++) {
      const a = group[i-1], b = group[i];
      const gap = a.progress! - b.progress!;
      if (gap > 0 && gap <= 250 && a.key !== b.key) leaders.set(b.key, a.key);
    }
  }
  return leaders;
}

export function markNearbyTrains(vehicles: Vehicle[], now: number) {
  const leaders = nearbyLeaders(vehicles, now);
  for (const v of vehicles) {
    if (leaders.has(v.key) && !v.held && !v.cue) v.cue = "Train nearby";
  }
}

type Frame = { time: number; speed: number; fading: boolean; opacity: number };
/** Integrate elapsed time, independent of screen refresh rate. Large corrections
 * change location only at zero opacity. Shared by rail and unsnapped GPS. */
export class VehicleMotion {
  private frames = new Map<string, Frame>();
  retain(live: Map<string, Vehicle>) {
    for (const key of this.frames.keys()) if (!live.has(key)) this.frames.delete(key);
  }
  step(previous: Vehicle | undefined, target: Vehicle, now: number): Vehicle {
    const s = this.frames.get(target.key);
    if (!previous || !s) {
      this.frames.set(target.key, { time: now, speed: 0, fading: false, opacity: 1 });
      return target;
    }
    const dt = Math.min(0.25, Math.max(0, now - s.time));
    s.time = now;
    const gap = metresApart(previous, target);
    const bus = target.system === "bus";
    if (gap > (bus ? 90 : target.stopped ? 45 : 135) || previous.route !== target.route) s.fading = true;
    if (s.fading) {
      s.opacity = Math.max(0, s.opacity - dt * 2.5);
      if (s.opacity > 0) return { ...previous, alpha: Math.min(previous.alpha ?? 1, s.opacity), cue: "Updating" };
      s.fading = false;
      s.speed = 0;
      return { ...target, alpha: 0 };
    }
    s.opacity = Math.min(1, s.opacity + dt * 2.5);
    const max = bus ? 15 : target.system === "subway" ? 22 : 40;
    const desired = Math.min(max, gap / 1.2, target.stopped ? Math.sqrt(2.6 * gap) : Infinity);
    s.speed = Math.max(0, Math.min(s.speed + 1.1 * dt, Math.max(desired, s.speed - 1.3 * dt)));
    const f = gap ? Math.min(1, dt * s.speed / gap) : 1;
    if (f === 1 && target.stopped) s.speed = 0;
    const turn = ((target.bearing - previous.bearing + 540) % 360) - 180;
    const approaching = target.stopped && gap > 12;
    return {
      ...target, alpha: s.opacity * (target.alpha ?? 1),
      lon: previous.lon + f * (target.lon - previous.lon),
      lat: previous.lat + f * (target.lat - previous.lat),
      z: previous.z != null && target.z != null ? previous.z + f * (target.z - previous.z) : target.z,
      zAhead: previous.zAhead != null && target.zAhead != null ? previous.zAhead + f * (target.zAhead - previous.zAhead) : target.zAhead,
      bearing: (previous.bearing + turn * (1 - Math.exp(-dt * 4)) + 360) % 360,
      stopped: approaching ? undefined : target.stopped,
      nextStop: approaching ? target.stopped?.stop : target.nextStop,
      eta: approaching ? undefined : target.eta,
    };
  }
}
