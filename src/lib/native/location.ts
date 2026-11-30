/**
 * Location in the phone app (#342): the same watchPosition and clearWatch the app uses on the website,
 * fed by the native location service through @capacitor-community/background-geolocation.
 *
 * While walking guidance runs (`useBackgroundLocation(true)` in RouteGuide), the one native watch is
 * restarted with background updates on, so the walk keeps going with the screen locked: iPhone shows its
 * blue location pill, Android a "Guiding your walk" notice (a foreground service, which Android requires;
 * it is not a push notification). Background updates never ask for "Always" permission: the walk started
 * in the foreground with "While using", which is enough on both systems. Positions stay on the phone.
 */
import type { BackgroundGeolocationPlugin, CallbackError, Location } from "@capacitor-community/background-geolocation";
import { useEffect } from "react";
import { isNativeApp } from "./shell";

type Geo = Pick<Geolocation, "watchPosition" | "clearWatch">;
type Watch = { ok: PositionCallback; fail?: PositionErrorCallback | null };

/** The words on Android's notice while a walk runs in the background. */
const BACKGROUND_TITLE = "Guiding your walk";
const BACKGROUND_MESSAGE = "Turn by turn until you arrive. Ending the walk turns this off.";

let plugin: Promise<BackgroundGeolocationPlugin> | null = null;
const load = () =>
  (plugin ??= import("@capacitor/core").then(({ registerPlugin }) => registerPlugin<BackgroundGeolocationPlugin>("BackgroundGeolocation")));

const watches = new Map<number, Watch>();
let nextId = 1;
let nativeId: string | null = null;
let background = false;
let holds = 0;
// Starting and stopping the native watch are async: run them one after another.
let queue: Promise<void> = Promise.resolve();

/** A native fix as the browser's GeolocationPosition, which sharedLocation and RouteGuide read. */
export function toPosition(l: Location): GeolocationPosition {
  const coords = {
    latitude: l.latitude,
    longitude: l.longitude,
    accuracy: l.accuracy,
    altitude: l.altitude,
    altitudeAccuracy: l.altitudeAccuracy,
    heading: l.bearing,
    speed: l.speed,
  };
  const timestamp = l.time ?? Date.now();
  return { coords: { ...coords, toJSON: () => coords }, timestamp, toJSON: () => ({ coords, timestamp }) } as GeolocationPosition;
}

/** A native error as the browser's GeolocationPositionError (RouteGuide compares code with PERMISSION_DENIED). */
export function toPositionError(e: CallbackError): GeolocationPositionError {
  const code = e.code === "NOT_AUTHORIZED" ? 1 : 2;
  return { code, message: e.message, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError;
}

async function restart(): Promise<void> {
  const bg = await load();
  if (nativeId !== null) {
    const id = nativeId;
    nativeId = null;
    await bg.removeWatcher({ id }).catch(() => undefined);
  }
  if (!watches.size) return;
  nativeId = await bg.addWatcher(
    {
      ...(background ? { backgroundMessage: BACKGROUND_MESSAGE, backgroundTitle: BACKGROUND_TITLE } : {}),
      // The first watch asks; switching to background must not escalate to "Always" (see the top of this file).
      requestPermissions: !background,
      stale: false,
      distanceFilter: 0,
    },
    (location, error) => {
      if (error) {
        const e = toPositionError(error);
        watches.forEach((w) => w.fail?.(e));
        return;
      }
      if (!location) return;
      const p = toPosition(location);
      watches.forEach((w) => w.ok(p));
    },
  );
}

function schedule(): void {
  queue = queue.then(restart).catch(() => undefined);
}

/** The app's Geo inside the phone app; `appGeo()` in devGeo.ts picks it there. */
export const nativeGeo: Geo = {
  watchPosition(ok, fail) {
    const id = nextId++;
    watches.set(id, { ok, fail });
    if (watches.size === 1) schedule();
    return id;
  },
  clearWatch(id) {
    if (watches.delete(id) && !watches.size) schedule();
  },
};

function setBackground(on: boolean): void {
  if (on === background) return;
  background = on;
  if (watches.size) schedule();
}

/** Keeps location coming with the screen locked while `on` (the phone app only; the website cannot). */
export function useBackgroundLocation(on: boolean): void {
  useEffect(() => {
    if (!on || !isNativeApp()) return;
    holds += 1;
    setBackground(true);
    return () => {
      holds -= 1;
      if (holds === 0) setBackground(false);
    };
  }, [on]);
}
