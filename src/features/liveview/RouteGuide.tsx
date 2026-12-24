import "./nav.css";
import "@/components/task-screens.css";
import { useSharedLocation } from "@/lib/geo/sharedLocation";
import { turnAroundLine, useWrongWay } from "@/lib/geo/wrongWay";
import { initialOff, initialSteady, nearestOnRoute, offRouteStep, snapToRoute, steadyFix, type Reading, type SteadyState } from "@/lib/geo/walkFix";
import { loadWalk, saveLastGood } from "@/lib/store/walkResume";
import { metres } from "@/lib/map/mapRead";
import { useFlag } from "@/lib/flags";
import { loadGuideLandmarks, type GuideLandmark } from "@/lib/guide/landmarkGuide";
import { nextCheckpoint } from "./checkpoints";
import { photoCredit } from "@/lib/guide/photoCredit";
import { useQuery } from "@tanstack/react-query";
import { ArrowUp, CornerUpLeft, CornerUpRight, Flag, LocateFixed, Navigation, Square, Undo2 } from "lucide-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { onMapInstance } from "@/lib/map/mapInstance";
import { keepInView } from "@/lib/map/keepInView";
import { framePadding } from "@/lib/map/mapCover";
import { followCamera, movedByHand, OVERVIEW_MS, sendWalkFollow, useWalkFollow, WALK_MOVE } from "@/lib/map/walkFollow";
import { setGuidePuck, setWalkRouteBearing, useRiderHeading } from "@/lib/geo/riderHeading";
import { setYouCamera } from "@/lib/geo/youCamera";
import { walkingMapsUrl } from "@/lib/geo/openInMaps";
import { LOOK_CENTER_DISTANCE_M, poseAlongRoute } from "@/lib/map/walk";
import { useDataView } from "@/lib/store/DataViewContext";
import { setTripStep, useTripStep } from "@/lib/store/tripStep";
import { useCssHeight } from "@/lib/useCssHeight";
import { PullSheet } from "@/components/PullSheet";
import { useNavBanner } from "@/lib/sheet/sheet";
import type { SheetLevel } from "@/components/sheetSwipe";
import { appGeo } from "@/lib/geo/devGeo";
import { useBackgroundLocation } from "@/lib/native/location";
import { useMapState } from "@/lib/store/MapStateContext";
import { useActiveTrip } from "@/lib/transit/activeTrip";
import { useLostHelper } from "@/lib/underground/lostHelper";
import { bearingTo } from "./heading";
import { installNavLayers, readNavColors, removeNavLayers, roadNameAt, updateNavLayers } from "./layers";
import { distanceAlong, fetchGuidedRoute, formatMetres, metresLeft, progressAt, type GuidedRoute, type RouteStep } from "./steps";
import { sendCamera, useCameraMode } from "@/lib/map/cameraMode";

const MILE = 1609.344;
const LiveViewBeta = lazy(() => import("./LiveViewBeta"));

function TurnIcon({ step }: { step: RouteStep | null }) {
  const cls = "h-4 w-4 sm:h-7 sm:w-7 shrink-0 text-primary";
  if (!step) return <ArrowUp className={cls} />;
  if (step.type === "arrive") return <Flag className={cls} />;
  const m = step.modifier ?? "";
  if (m === "uturn") return <Undo2 className={cls} />;
  if (m.includes("left")) return <CornerUpLeft className={cls} />;
  if (m.includes("right")) return <CornerUpRight className={cls} />;
  return <ArrowUp className={cls} />;
}

interface Fix {
  lon: number;
  lat: number;
  accuracy: number;
  heading: number | null;
  /** When the phone took the reading (ms since 1970). */
  at: number;
}

/**
 * Navigation guidance for the walking route: glowing route with chevrons and a
 * turn arrow, a compact next-turn card, and a street-name pill. In street
 * view it follows the camera; in 2D, "Navigate" follows your location on a
 * still, top-down, north-up map. Location is asked for only when you tap Navigate,
 * stays in this tab, and is never sent to our API.
 */
/** The walk's saved last spot as walking guidance's starting belief, when the saved walk goes to this end. */
function seedSteady(endLon: number | null, endLat: number | null): SteadyState {
  if (endLon === null || endLat === null) return initialSteady;
  const w = loadWalk();
  const same = w && Math.abs(w.target.lon - endLon) < 1e-6 && Math.abs(w.target.lat - endLat) < 1e-6;
  return same && w.lastGood ? { good: w.lastGood, heldSince: null } : initialSteady;
}

export default function RouteGuide() {
  const home = useFlag("agentHome");
  const { routeStart, routeEnd, clearRoute, followingRoute, rerouteFrom } = useDataView();
  const { walking, stopWalk } = useMapState();
  // Where am I opens the where-am-I helper with this walk's destination and landmark (#131).
  const walkTo = useActiveTrip()?.destination.label ?? null;
  const lost = useLostHelper();
  const [landmarks, setLandmarks] = useState<readonly GuideLandmark[]>([]);
  const [confirmed, setConfirmed] = useState<string[]>([]);
  useEffect(() => { void loadGuideLandmarks().then(setLandmarks).catch(() => {}); }, []);
  useEffect(() => { setConfirmed([]); }, [routeStart, routeEnd]);
  const shared = useSharedLocation();
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [pos, setPos] = useState<{ lon: number; lat: number; bearing: number } | null>(null);
  // Guidance is a camera mode: it can't overlap a street walk, and a view you pick keeps it from re-tilting.
  const camera = useCameraMode();
  const navigating = camera.kind === "guide" || (camera.kind === "street" && camera.back === "guide");
  const centered = camera.kind === "guide" && camera.centred;
  const tilt = camera.kind === "guide" && camera.tilt;
  const [fix, setFix] = useState<Fix | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const watchRef = useRef<number | null>(null);
  const arFlag = useFlag("liveviewAr");

  useEffect(() => onMapInstance(setMap), []);

  const { data: route } = useQuery<GuidedRoute | null>({
    queryKey: ["walk-steps", routeStart?.lon, routeStart?.lat, routeEnd?.lon, routeEnd?.lat],
    enabled: routeStart !== null && routeEnd !== null,
    // A reroute to the same place keeps guiding on the old route until the new one comes.
    placeholderData: (prev, q) => (q && q.queryKey[3] === routeEnd?.lon && q.queryKey[4] === routeEnd?.lat ? prev : undefined),
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1,
    queryFn: ({ signal }) => fetchGuidedRoute(routeStart!, routeEnd!, signal),
  });

  const active = Boolean(route) && (walking || navigating || (home && followingRoute));
  // A real walk (not the street-view camera) keeps guiding with the screen locked in the phone app (#342).
  useBackgroundLocation(active && !walking);
  // The rest of a train or bus trip, waiting at the end of this walk.
  const tripStep = useTripStep();
  const banner = useCssHeight("--task-top-h", 12);
  const [trayLevel, setTrayLevel] = useState<SheetLevel>(1);
  useEffect(() => { if (!followingRoute && !walking && !navigating) setTripStep(null); }, [followingRoute, walking, navigating]);

  // Layers live while guidance is active; re-added after a style reload and on theme change.
  useEffect(() => {
    if (!map || !active) return;
    let busy = false;
    const install = () => {
      // Only when missing, and never re-entrantly: installing fires styledata itself.
      if (busy || map.getSource("nav-puck") || !map.isStyleLoaded()) return;
      busy = true;
      try {
        installNavLayers(map, readNavColors());
      } finally {
        busy = false;
      }
    };
    install();
    map.on("styledata", install);
    const obs = new MutationObserver(() => {
      removeNavLayers(map);
      install();
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    return () => {
      map.off("styledata", install);
      obs.disconnect();
      removeNavLayers(map);
    };
  }, [map, active]);

  // Street view: the camera is the walker.
  useEffect(() => {
    if (!map || !walking || !route) return;
    const read = () => {
      // The street camera looks at a point LOOK_CENTER_DISTANCE_M ahead; step back to the eye.
      const c = map.getCenter();
      const b = (map.getBearing() * Math.PI) / 180;
      const back = LOOK_CENTER_DISTANCE_M / 111_320;
      setPos({
        lon: c.lng - (Math.sin(b) * back) / Math.cos((c.lat * Math.PI) / 180),
        lat: c.lat - Math.cos(b) * back,
        bearing: map.getBearing(),
      });
    };
    read();
    map.on("move", read);
    return () => {
      map.off("move", read);
    };
  }, [map, walking, route]);

  // 2D navigation: geolocation only after the tap, cleared on stop and unmount.
  const stopNav = () => {
    if (watchRef.current !== null) appGeo()?.clearWatch(watchRef.current);
    watchRef.current = null;
    sendCamera({ type: "stop-guide" });
    setFix(null);
  };
  // Precise GPS for the walker, shared by navigation and the home screen's Live View.
  const watchFix = () => {
    const g = appGeo();
    if (!g) {
      setGeoError("This browser has no location access.");
      return false;
    }
    setGeoError(null);
    if (watchRef.current !== null) return true;
    watchRef.current = g.watchPosition(
      (p) =>
        setFix({
          lon: p.coords.longitude,
          lat: p.coords.latitude,
          accuracy: p.coords.accuracy,
          heading: p.coords.speed && p.coords.speed > 0.5 ? p.coords.heading : null,
          at: p.timestamp || Date.now(),
        }),
      (e) => setGeoError(e.code === e.PERMISSION_DENIED ? "Location permission was declined." : "Location is unavailable."),
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20_000 },
    );
    return true;
  };
  const startNav = () => {
    if (watchFix()) sendCamera({ type: "guide" });
  };
  // Live View opened from the home walking card: GPS only while the camera is up.
  const liveViewOpen = (open: boolean) => {
    if (open) watchFix();
    else if (!navigating) {
      if (watchRef.current !== null) appGeo()?.clearWatch(watchRef.current);
      watchRef.current = null;
      setFix(null);
    }
  };
  useEffect(() => () => {
    if (watchRef.current !== null) appGeo()?.clearWatch(watchRef.current);
    sendCamera({ type: "stop-guide" });
  }, []);
  useEffect(() => {
    if (!routeStart || !routeEnd) stopNav();
  }, [routeStart, routeEnd]);

  // The phone's reading, believed only when it is sure enough or a walk away from the last good one (walkFix.ts):
  // coming back from another app, iPhone's first readings are often hundreds of metres off (owner, 2026-11-29).
  const raw: Reading | null = fix
    ? { lon: fix.lon, lat: fix.lat, accuracy: fix.accuracy, at: fix.at }
    : home && followingRoute && shared.coords
      ? { lon: shared.coords.lon, lat: shared.coords.lat, accuracy: shared.accuracy ?? 30, at: shared.fixAt ?? Date.now() }
      : null;
  const steady = useRef<SteadyState>(initialSteady);
  // A new walk starts its belief afresh, or, after a reload mid-walk, from the last believed spot, so a coarse first
  // reading cannot move the dot (walkResume.ts).
  const endLon = routeEnd?.lon ?? null;
  const endLat = routeEnd?.lat ?? null;
  const steadyFor = useRef<string | null>(null);
  const believed = useMemo(() => {
    const walkKey = `${endLon},${endLat}`;
    if (steadyFor.current !== walkKey) {
      steadyFor.current = walkKey;
      steady.current = seedSteady(endLon, endLat);
    }
    if (!raw) return steady.current.good && endLon !== null ? steady.current.good : null;
    steady.current = steadyFix(steady.current, raw);
    return steady.current.good;
  }, [raw?.lon, raw?.lat, raw?.accuracy, raw?.at, endLon, endLat]); // eslint-disable-line react-hooks/exhaustive-deps
  // Keep the last believed spot with the walk, for a reload.
  useEffect(() => {
    if (believed && routeEnd && home && followingRoute) saveLastGood(routeEnd, believed);
  }, [believed, routeEnd, home, followingRoute]);
  // On the route when walking it, as Google and Apple Maps draw the dot.
  const onRoute = believed && route ? snapToRoute(route.coordinates, [believed.lon, believed.lat], believed.accuracy) : null;
  const real = onRoute ? { lon: onRoute[0], lat: onRoute[1] } : believed ? { lon: believed.lon, lat: believed.lat } : null;
  const here = walking ? pos : real ?? (home && followingRoute ? routeStart : null);
  const along = route && here ? distanceAlong(route.coordinates, here) : 0;
  const routeBearing = route ? poseAlongRoute(route.coordinates, along + 1)?.bearing ?? 0 : 0;
  // Walking guidance from the answer draws you as the blue dot, with the one heading the dot chose:
  // the compass, then the way you walk, then this route's direction (src/lib/geo/riderHeading.ts).
  const homeWalk = home && followingRoute && !walking && !navigating && here !== null;
  const rider = useRiderHeading();
  const sharedCourse = shared.course != null && (shared.speed ?? 0) > 0.5 ? shared.course : null;
  const heading = walking ? pos?.bearing ?? 0 : fix?.heading ?? (homeWalk ? (sharedCourse ?? rider ?? routeBearing) : routeBearing);
  const progress = route && here ? progressAt(route, here) : null;
  const stepStreet = progress && route ? route.steps[progress.nextIndex - 1]?.name ?? "" : "";
  // In street view the eye is below the screen; probe a little ahead along the heading.
  const probe = here && walking ? poseAlongRoute(route?.coordinates ?? [], along + 15) : here;
  const street = stepStreet || (map && active && probe ? roadNameAt(map, probe.lon, probe.lat) : "");
  // Real walking only (not the street-view camera): warn when you head away from the next turn, unless GPS is coarse.
  const accuracy = believed ? believed.accuracy : (raw ? raw.accuracy : shared.accuracy ?? null);
  const awayFrom = active && !walking && progress && here ? progress.next.name || street : null;
  const away = useWrongWay(awayFrom !== null && (accuracy === null || accuracy <= 35) && progress && here ? { key: String(progress.nextIndex), metres: metres([here.lon, here.lat], progress.next.location), accuracy, place: awayFrom } : null);

  // Off the route, or still walking away from the next turn after a few seconds: a new route from where the rider
  // is, to the same place, as Google and Apple Maps do (owner, Elmhurst, 2026-11-29: it only said to walk back).
  const offState = useRef(initialOff);
  useEffect(() => { offState.current = initialOff; }, [routeEnd?.lon, routeEnd?.lat]);
  useEffect(() => {
    if (!active || walking || !route || !believed || !routeEnd) return;
    const p: [number, number] = [believed.lon, believed.lat];
    // Nearly there: the last few metres are the rider's own.
    if (metres(p, [routeEnd.lon, routeEnd.lat]) < 30) return;
    const r = offRouteStep(offState.current, { offBy: nearestOnRoute(route.coordinates, p).metres, away, accuracy: believed.accuracy, at: believed.at });
    offState.current = r.state;
    if (r.reroute) rerouteFrom({ lon: believed.lon, lat: believed.lat });
  }, [believed, away]); // eslint-disable-line react-hooks/exhaustive-deps

  // Draw the frame.
  useEffect(() => {
    if (!map || !active || !route || !map.getSource("nav-route")) return;
    updateNavLayers(map, {
      route,
      along,
      next: progress?.next ?? null,
      puck: here && !homeWalk
        ? { lon: here.lon, lat: here.lat, bearing: heading, accuracyM: fix?.accuracy ?? accuracy ?? 0, show: !walking }
        : null,
    });
  });

  // The camera follows the fix until you pan away.
  useEffect(() => {
    if (!map || !navigating || walking) return;
    const off = () => sendCamera({ type: "pan" });
    map.on("dragstart", off);
    return () => {
      map.off("dragstart", off);
    };
  }, [map, navigating, walking]);
  // Top-down and north up. The first fix frames you close (until you pick a view yourself);
  // after that the map stays still and re-centres only when you near the edge, not on every fix.
  const framed = useRef(false);
  useEffect(() => {
    if (!map || camera.kind !== "guide" || !centered) { framed.current = false; return; }
    if (!fix) return;
    if (!framed.current) {
      framed.current = true;
      map.easeTo({ center: [fix.lon, fix.lat], pitch: 0, bearing: 0, ...(tilt ? { zoom: Math.max(map.getZoom(), 17) } : {}), duration: 600 });
      return;
    }
    keepInView(map, [fix.lon, fix.lat]);
  }, [map, camera.kind, fix, centered, tilt]);
  // Walking guidance from the answer, the way Apple and Google Maps navigate on foot (owner, 2026-11-28):
  // the whole route for a moment, then close in around you, tilted, the way you walk up, moving with you.
  // A hand on the map pauses that, and Re-center (where Locate sits) resumes it; End returns to the normal map.
  useEffect(() => {
    setWalkRouteBearing(homeWalk ? routeBearing : null);
  }, [homeWalk, routeBearing]);
  useEffect(() => () => setWalkRouteBearing(null), []);
  useEffect(() => {
    setGuidePuck(active && !homeWalk);
    return () => setGuidePuck(false);
  }, [active, homeWalk]);
  const walkOn = homeWalk && Boolean(route);
  useEffect(() => {
    if (!map || !walkOn || !route) return;
    // The walk drives the camera now; Center on my location's own following would only fight it.
    setYouCamera("off");
    sendWalkFollow({ type: "start", now: Date.now() });
    const xs = route.coordinates.map((c) => c[0]), ys = route.coordinates.map((c) => c[1]);
    try {
      map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]],
        { padding: framePadding(map, { top: 96, bottom: 96, left: 48, right: 72 }), maxZoom: 17, pitch: 0, bearing: 0, duration: 600 }, WALK_MOVE);
    } catch { /* the map is not ready yet: following picks it up */ }
    const t = window.setTimeout(() => sendWalkFollow({ type: "tick", now: Date.now() }), OVERVIEW_MS);
    return () => {
      window.clearTimeout(t);
      sendWalkFollow({ type: "end" });
      map.easeTo({ pitch: 0, bearing: 0, duration: 600 }, WALK_MOVE);
    };
  }, [map, walkOn, route]);
  useEffect(() => {
    if (!map || !walkOn) return;
    const start = (e: unknown) => { if (movedByHand(e as { originalEvent?: unknown; byHand?: boolean; walkMove?: boolean })) sendWalkFollow({ type: "user-move" }); };
    map.on("movestart", start);
    return () => { map.off("movestart", start); };
  }, [map, walkOn]);
  const following = useWalkFollow().kind === "follow" && walkOn;
  const entered = useRef(false);
  useEffect(() => {
    if (!following) { entered.current = false; return; }
    if (!map || !here) return;
    // Closing in eases slowly; after that each fix or turn keeps up quickly.
    map.easeTo({ ...followCamera(here, heading), duration: entered.current ? 400 : 900 }, WALK_MOVE);
    entered.current = true;
  }, [map, following, here?.lon, here?.lat, Math.round(heading)]); // eslint-disable-line react-hooks/exhaustive-deps
  const bannerUp = useNavBanner("walk", home && active && !lost);

  if (!route) return null;

  const left = here ? metresLeft(route, here) : route.steps.reduce((s, x) => s + x.distance, 0);

  const checkpoint = here ? nextCheckpoint(here, heading, landmarks, confirmed) : null;
  if (home && active) {
    // An open answer no longer hides the walk: the one sheet shows whichever view is on top.
    if (lost) return null;
    const mins = Math.max(1, Math.round(left / 80));
    // Near the place itself, not only the route's end: the router stops on the street, sometimes a block short (#249).
    const arrived = left <= 20 && (!routeEnd || !here || metres([here.lon, here.lat], [routeEnd.lon, routeEnd.lat]) <= 25);
    const arriveAt = new Date(Date.now() + mins * 60_000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const end = () => { stopNav(); stopWalk(); clearRoute(); setTripStep(null); };
    // Near the station the next step of the trip wins over a landmark hint.
    const hint = checkpoint?.landmark.picture && !(tripStep && left < 150) ? checkpoint : null;
    // The banner says the turn, as Google and Apple Maps do; the last one names the place (owner, 2026-11-29:
    // "Walk toward Chrysler Building" stood where "Turn left" should).
    const place = walkTo ? walkTo.split(",")[0] : null;
    const headline = arrived
      ? place ? `You're at ${place}` : "You're here"
      : progress ? (progress.next.type === "arrive" && place ? `Arrive at ${place}` : progress.instruction) : "Follow the walking route";
    const credit = hint ? photoCredit(hint.landmark.picture!.artist) : null;
    return <>
      {/* The turn banner, as Apple Maps navigates: compact single-line pill on phones, full card from 640 px. */}
      {bannerUp ? <section ref={banner} data-testid="walk-banner" className="task-panel task-top flex items-center gap-2 sm:gap-3.5 sm:px-4 sm:py-3.5" aria-label="Walking guidance">
        <TurnIcon step={arrived ? { type: "arrive" } as RouteStep : progress?.next ?? null} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="min-w-0 truncate text-[13px] font-bold leading-tight sm:text-xl"><span className="sm:line-clamp-2 sm:whitespace-normal">{headline}</span></h2>
            {!away && !arrived && progress ? <span className="shrink-0 text-[12px] font-semibold tabular-nums text-[#F7B500] sm:hidden">{formatMetres(progress.metresToNext)}</span> : null}
          </div>
          {away ? <p className="mt-0.5 truncate text-xs font-semibold text-amber-300 sm:text-sm" role="alert" data-testid="wrong-way">{turnAroundLine(awayFrom ?? "")}</p> : !arrived ? <p className="mt-0.5 hidden truncate text-sm text-slate-300 sm:block">{[progress ? `In ${formatMetres(progress.metresToNext)}` : null, street].filter(Boolean).join(" · ")}</p> : null}
        </div>
        {arFlag && progress ? (
          <Suspense fallback={null}>
            <LiveViewBeta
              compact
              onOpenChange={liveViewOpen}
              accuracyM={fix?.accuracy ?? null}
              targetBearing={here ? bearingTo(here, { lon: progress.next.location[0], lat: progress.next.location[1] }) : routeBearing}
              instruction={progress.instruction}
              distanceLabel={formatMetres(progress.metresToNext)}
              frame={{ route, along, next: progress.next }}
              at={fix}
            />
          </Suspense>
        ) : null}
      </section> : null}
      {/* The rest is the sheet's: time and distance left, the next landmark as a hint, and End. */}
      <PullSheet testId="walk-tray" label="Walking" level={trayLevel} onLevel={(l) => setTrayLevel(l || 1)}
        header={<div className="flex min-h-11 items-center gap-2.5" data-testid="walk-left">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[17px] font-bold">{arrived ? "Arrived" : `${mins} min · ${formatMetres(left)}`}</p>
            {arrived ? null : <p className="truncate text-[13px] text-slate-300">Arrive {arriveAt}</p>}
          </div>
          <button type="button" className="task-action shrink-0 bg-red-600 px-5" aria-label="End walking guidance" onClick={end}>{arrived ? "Done" : "End"}</button>
        </div>}>
        <div className="pull-sheet-body mt-1 flex flex-col gap-2">
          {hint ? <div className="flex items-center gap-2.5" data-testid="walk-hint">
            <img src={hint.landmark.picture!.url} alt="" className="h-12 w-12 shrink-0 rounded-xl border border-slate-400/25 object-cover" />
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-[15px] font-semibold leading-snug">{hint.landmark.name} {hint.direction}</p>
              <p className="truncate text-[13px] text-slate-300">in {formatMetres(hint.distanceM)}{credit ? <> · <a href={hint.landmark.picture!.page} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">Photo: {credit}</a></> : null}</p>
            </div>
          </div> : null}
          {tripStep ? <div className="flex items-center gap-2.5" data-testid="walk-next">
            <p className="line-clamp-2 min-w-0 flex-1 text-[15px] font-semibold leading-snug">{tripStep.then}</p>
            <button type="button" className="task-action shrink-0 px-4" onClick={() => { stopNav(); stopWalk(); tripStep.go(); }}>{tripStep.action}</button>
          </div> : null}
          {(accuracy !== null && accuracy > 40) || shared.error || routeEnd ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-slate-300">
              {accuracy !== null && accuracy > 40 ? (
                <span data-testid="weak-gps" className="rounded bg-amber-500/20 px-2 py-0.5 font-medium text-amber-200">
                  Weak GPS (±{Math.round(accuracy)} m)
                </span>
              ) : shared.error ? (
                <span data-testid="gps-waiting" className="rounded bg-slate-700/70 px-2 py-0.5 text-slate-200">
                  Finding GPS…
                </span>
              ) : <span />}
              {routeEnd ? (
                <a href={walkingMapsUrl(real ?? routeStart, routeEnd)} target="_blank" rel="noreferrer"
                  className="inline-flex min-h-[28px] items-center rounded-md px-2 py-0.5 font-medium text-sky-300 underline-offset-2 hover:underline">
                  Open in Maps
                </a>
              ) : null}
            </div>
          ) : null}
        </div>
      </PullSheet>
    </>;
  }

  return (
    <>
      {active && progress ? (
        <div className={`pointer-events-none absolute left-1/2 z-30 w-[min(20rem,calc(100%-1.5rem))] -translate-x-1/2 ${walking ? "bottom-[16rem] sm:bottom-24" : "bottom-40"}`}>
          <div className="flex items-center gap-3 rounded-lg border bg-background/90 p-3 shadow-lg backdrop-blur" role="status">
            <TurnIcon step={progress.next} />
            <div className="min-w-0">
              <div className={`truncate text-sm font-semibold ${away ? "text-amber-600" : "text-foreground"}`} data-testid={away ? "wrong-way" : undefined}>
                {away ? turnAroundLine(awayFrom ?? "") : `${progress.instruction}, ${formatMetres(progress.metresToNext)}`}
              </div>
              <div className="text-xs tabular-nums text-muted-foreground">{(left / MILE).toFixed(2)} mi to go</div>
            </div>
          </div>
        </div>
      ) : null}

      {active && street && walking ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-[4.5rem] z-30 flex justify-center">
          <span className="rounded-full border bg-background/90 px-3 py-1 text-xs font-medium text-foreground shadow">
            {street}
          </span>
        </div>
      ) : null}

      {!walking ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-8 z-30 flex flex-col items-center gap-2 [&>*]:pointer-events-auto">
          {navigating && !centered ? (
            <Button type="button" size="sm" variant="secondary" onClick={() => sendCamera({ type: "recenter" })}>
              <LocateFixed className="h-4 w-4" /> Recenter
            </Button>
          ) : null}
          <Button type="button" size="sm" variant={navigating ? "outline" : "default"} onClick={navigating ? stopNav : startNav}>
            {navigating ? <Square className="h-4 w-4" /> : <Navigation className="h-4 w-4" />}
            {navigating ? "Stop navigation" : "Navigate"}
          </Button>
          {arFlag && navigating && progress ? (
            <Suspense fallback={null}>
              <LiveViewBeta
                accuracyM={fix?.accuracy ?? null}
                targetBearing={fix ? bearingTo(fix, { lon: progress.next.location[0], lat: progress.next.location[1] }) : routeBearing}
                instruction={progress.instruction}
                distanceLabel={formatMetres(progress.metresToNext)}
                frame={route ? { route, along, next: progress.next } : null}
                at={fix}
              />
            </Suspense>
          ) : null}
          {navigating && fix ? (
            <span className="rounded bg-background/90 px-2 py-0.5 text-[11px] text-muted-foreground">
              Location accuracy: about {Math.round(fix.accuracy)} m
            </span>
          ) : null}
          {geoError ? <span className="rounded bg-background/90 px-2 py-0.5 text-[11px] text-destructive">{geoError}</span> : null}
        </div>
      ) : null}
    </>
  );
}
