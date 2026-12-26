import { useSyncExternalStore } from "react";
import { appGeo } from "./devGeo";

/**
 * "My location": the person's exact position, shared only after they tap the
 * My location button (or after they explicitly turned on Exact location and
 * already allowed geolocation in the browser). The position lives in memory
 * for this tab only: it is never written to localStorage, cookies or the URL,
 * and "Stop sharing location" clears it and stops the browser watch. The one
 * exception is a walk in progress: its last believed spot is kept in this tab's
 * session storage until the walk ends, so a reload can carry the walk on
 * (src/lib/store/walkResume.ts).
 */
export type ShareStatus = "off" | "asking" | "on" | "denied" | "unavailable";
export interface SharedLocation {
  status: ShareStatus;
  coords: { lon: number; lat: number } | null;
  /** The browser's accuracy radius for `coords`, in metres (a sudden jump hints at a station or tunnel). */
  accuracy?: number | null;
  /** The direction of travel the device reports while moving (degrees from north), or null. */
  course?: number | null;
  /** Metres per second while moving, or null. */
  speed?: number | null;
  /** When `coords` was fixed (ms since 1970): underground the watch stops reporting, so the fix ages. */
  fixAt?: number | null;
  /** Temporary location hiccup while permission stays granted (e.g. cold-start timeout indoors). */
  error?: "timeout" | "unavailable" | null;
}

type Geo = Pick<Geolocation, "watchPosition" | "clearWatch">;

const HIGH_ACC_OPTS: PositionOptions = { enableHighAccuracy: true, maximumAge: 3000, timeout: 12_000 };
const LOW_ACC_OPTS: PositionOptions = { enableHighAccuracy: false, maximumAge: 60_000, timeout: 10_000 };

let state: SharedLocation = { status: "off", coords: null };
let watchId: number | null = null;
let pendingFirstFix: Promise<SharedLocation["coords"]> | null = null;
let manuallyStopped = false;
const listeners = new Set<() => void>();
const set = (next: SharedLocation) => {
  state = next;
  listeners.forEach((l) => l());
};

function geo(): Geo | null {
  return appGeo();
}

/**
 * Start sharing. Call from a tap (to trigger the browser's prompt), or via
 * `watchPermissionGrant` after the browser already reports permission granted.
 */
export function startSharing(g: Geo | null = geo()): Promise<SharedLocation["coords"]> {
  if (!g) {
    set({ status: "unavailable", coords: null });
    return Promise.resolve(null);
  }
  manuallyStopped = false;
  if (watchId !== null) {
    return state.coords ? Promise.resolve(state.coords) : (pendingFirstFix ?? Promise.resolve(null));
  }
  set({ status: "asking", coords: null });
  const promise = new Promise<SharedLocation["coords"]>((resolve) => {
    let first = true;
    let triedLowAcc = false;
    const finishFirst = (coords: SharedLocation["coords"]) => {
      if (!first) return;
      first = false;
      pendingFirstFix = null;
      resolve(coords);
    };
    const attach = (opts: PositionOptions, isHighAcc: boolean) => {
      watchId = g.watchPosition(
        (p) => {
          if (watchId === null) return;
          const coords = { lon: p.coords.longitude, lat: p.coords.latitude };
          const num = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) ? n : null);
          set({
            status: "on",
            coords,
            accuracy: num(p.coords.accuracy),
            course: num(p.coords.heading),
            speed: num(p.coords.speed),
            fixAt: num(p.timestamp) ?? Date.now(),
            error: null,
          });
          finishFirst(coords);
        },
        (e?: GeolocationPositionError) => {
          // Only a real permission refusal (code 1, or an unknown empty error) stops the watch and marks denied.
          // Timeouts (3) and temporary unavailability (2) fall back once to Wi-Fi/network accuracy before a first
          // fix lands, then keep the watch alive so a slow urban-canyon fix can still arrive (#380).
          if (e && e.code !== 1) {
            if (isHighAcc && !triedLowAcc && state.coords === null && watchId !== null) {
              triedLowAcc = true;
              g.clearWatch(watchId);
              attach(LOW_ACC_OPTS, false);
              return;
            }
            const errKind = e.code === 3 ? "timeout" : "unavailable";
            set({ ...state, error: errKind });
            finishFirst(null);
            return;
          }
          if (watchId !== null) g.clearWatch(watchId);
          watchId = null;
          set({ status: "denied", coords: null, error: null });
          finishFirst(null);
        },
        opts,
      );
    };
    attach(HIGH_ACC_OPTS, true);
  });
  pendingFirstFix = promise;
  return promise;
}

/** Stop sharing: end the browser watch and forget the position. */
export function stopSharing(g: Geo | null = geo()): void {
  manuallyStopped = true;
  if (watchId !== null) g?.clearWatch(watchId);
  watchId = null;
  pendingFirstFix = null;
  set({ status: "off", coords: null });
}

/**
 * Watch the browser's geolocation permission state so granting Allow in the
 * browser bar immediately activates location sharing without forcing a second
 * tap. Optionally auto-starts on mount if permission is already granted and
 * the user enabled Exact location.
 */
export function watchPermissionGrant(opts: {
  autoStartIfGranted?: boolean;
  permissions?: Pick<Permissions, "query"> | null;
  geo?: Geo | null;
} = {}): () => void {
  const perms = opts.permissions ?? (typeof navigator !== "undefined" ? navigator.permissions : null);
  if (!perms?.query) return () => {};
  let alive = true;
  let statusObj: PermissionStatus | null = null;
  const onChange = () => {
    if (!alive || !statusObj) return;
    if (statusObj.state === "granted" && !manuallyStopped && state.status === "off") {
      void startSharing(opts.geo);
    }
  };
  void perms
    .query({ name: "geolocation" as PermissionName })
    .then((perm) => {
      if (!alive) return;
      statusObj = perm;
      if (opts.autoStartIfGranted && perm.state === "granted" && !manuallyStopped && state.status === "off") {
        void startSharing(opts.geo);
      }
      perm.addEventListener("change", onChange);
    })
    .catch(() => {});
  return () => {
    alive = false;
    statusObj?.removeEventListener("change", onChange);
  };
}

/** The current shared position, or null when the person is not sharing. */
export function sharedCoords(): SharedLocation["coords"] {
  return state.status === "on" ? state.coords : null;
}

export function useSharedLocation(): SharedLocation {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    () => state,
    () => state,
  );
}

/** Test-only: reset location state including the manual-stop flag between tests. */
export function resetLocationForTests(): void {
  stopSharing(null);
  manuallyStopped = false;
}
