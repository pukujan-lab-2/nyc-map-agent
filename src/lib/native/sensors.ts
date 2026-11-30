/**
 * The phone app's compass and barometer (#342), from the small native plugin in native/sensors.
 * Each watcher falls back to today's web behaviour: on the website, or when the phone lacks the sensor,
 * `onUnavailable` runs and the caller carries on as before. Readings stay in memory on the phone.
 */
import type { PluginListenerHandle } from "@capacitor/core";
import { useEffect, useState } from "react";
import { isNativeApp } from "./shell";

export interface CompassReading {
  /** Degrees clockwise from north (true north on iPhone when it knows where it is, else magnetic). */
  heading: number;
  /** ± degrees; negative while the compass needs a figure 8, as Safari's webkitCompassAccuracy. */
  accuracy: number;
  time: number;
}

export interface AltitudeReading {
  /** Metres up (positive) or down since the watch started. */
  relativeAltitude: number;
  /** Air pressure in kPa. */
  pressure: number;
  time: number;
}

interface NativeSensorsPlugin {
  available(): Promise<{ heading: boolean; altitude: boolean }>;
  startHeading(): Promise<void>;
  stopHeading(): Promise<void>;
  startAltitude(): Promise<void>;
  stopAltitude(): Promise<void>;
  addListener(event: "heading", fn: (r: CompassReading) => void): Promise<PluginListenerHandle>;
  addListener(event: "altitude", fn: (r: AltitudeReading) => void): Promise<PluginListenerHandle>;
}

let plugin: Promise<NativeSensorsPlugin> | null = null;
const load = () => (plugin ??= import("@capacitor/core").then(({ registerPlugin }) => registerPlugin<NativeSensorsPlugin>("NativeSensors")));

/**
 * Starts a native sensor and returns a stop function at once. `onUnavailable` runs (once) on the website,
 * or when the phone has no such sensor or refuses it.
 */
function watch<R>(
  event: "heading" | "altitude",
  start: (p: NativeSensorsPlugin) => Promise<void>,
  stop: (p: NativeSensorsPlugin) => Promise<void>,
  onReading: (r: R) => void,
  onUnavailable: () => void,
): () => void {
  if (!isNativeApp()) {
    onUnavailable();
    return () => {};
  }
  let stopped = false;
  let handle: PluginListenerHandle | null = null;
  void load()
    .then(async (p) => {
      const h = await p.addListener(event as "heading", onReading as (r: CompassReading) => void);
      if (stopped) return void h.remove();
      handle = h;
      await start(p);
    })
    .catch(() => {
      void handle?.remove();
      handle = null;
      if (!stopped) onUnavailable();
    });
  return () => {
    stopped = true;
    void handle?.remove();
    handle = null;
    void load().then(stop).catch(() => undefined);
  };
}

/** The native compass: no permission prompt, and steadier than the web's deviceorientation. */
export function watchCompass(onReading: (r: CompassReading) => void, onUnavailable: () => void): () => void {
  return watch("heading", (p) => p.startHeading(), (p) => p.stopHeading(), onReading, onUnavailable);
}

/** The barometer's change in height, which finds elevator and stair rides underground. The web has no barometer. */
export function watchRelativeAltitude(onReading: (r: AltitudeReading) => void, onUnavailable: () => void): () => void {
  return watch("altitude", (p) => p.startAltitude(), (p) => p.stopAltitude(), onReading, onUnavailable);
}

/** How much barometer history the hook keeps: long enough for an elevator ride and the wait either side of it. */
const KEEP_MS = 5 * 60_000;

/**
 * For the underground guidance: while `on`, the barometer's recent heights as [time ms, metres] rows,
 * the shape the recorder's `findRides` (src/features/recorder/clean/levels.ts) reads to find elevator
 * and stair rides. `available` is null until known, false on the website or without a barometer.
 */
export function useRelativeAltitude(on: boolean): { available: boolean | null; trace: ReadonlyArray<readonly [number, number]> } {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [trace, setTrace] = useState<ReadonlyArray<readonly [number, number]>>([]);
  useEffect(() => {
    if (!on) return;
    setTrace([]);
    return watchRelativeAltitude(
      (r) => {
        setAvailable(true);
        setTrace((rows) => [...rows.filter(([t]) => r.time - t <= KEEP_MS), [r.time, r.relativeAltitude] as const]);
      },
      () => setAvailable(false),
    );
  }, [on]);
  return { available, trace };
}
