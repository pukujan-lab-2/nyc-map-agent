import { CROSSING_START, crossingFrame } from "./unionSquarePreview";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { LngLat, type Map as MapLibreMap } from "maplibre-gl";
import { getMapInstance } from "@/lib/map/mapInstance";
import { keepInView } from "@/lib/map/keepInView";
import { framePadding } from "@/lib/map/mapCover";
import { ZoomKeeper, bindPreviewRelease, followMode, followRig, publishFollowPos, setFollowMode, setPreviewEye, setPreviewMini, setPreviewing, stableHeading, type FollowMode } from "@/lib/transit/follow";
import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";
import { readMap } from "@/lib/map/mapRead";
import { getAppLang } from "@/lib/i18n/appLang";
import { approachBearing } from "@/lib/map/walk";
import { getStreetXray, setStreetXray } from "@/lib/transit/streetXray";
import { setXray as setStationXray } from "@/lib/transit/stationXray";
import { along, buildTimeline, calloutInfoAt, cumulative, depthAt, moveAt, poseAt, waitAt, wallSeconds, type InsideWalk, type Segment } from "./flythrough";
import { blendCam, EYE_BLEND_S, eyeRig, hybridView, RIDE_GLIDE_S, rideFrame, rideHeading, rideWindowAt, rideWindows, type Cam, type RideWindow } from "./tripCamera";
import { initialPlayback, isActive, playback, type Playback } from "./playback";
import type { PlaybackSpeed, Trip } from "./schema";
import { setMarker, setPreviewDim, setRideStops, setTripBus, setXray } from "./tripLayer";
import { boardingAt } from "./busBoarding";
import { walkLine, walkPlace } from "./walkPlace";
import { dollhouseLeg } from "./dollhouseLeg";
import { nextStopAt, tripMiniLine } from "./tripMini";
import type { DollhouseView } from "@/lib/map/dollhousePreview";
import type { DollhouseState } from "@/lib/map/three/dollhouse";
import { useFlag } from "@/lib/flags";

export type Speed = PlaybackSpeed;
const playbackSeconds = (seg: Segment, speed: Speed, reduced: boolean) =>
  reduced ? (seg.illustration ? 15 : 3) : wallSeconds(seg, speed);

export interface PlayerState extends Playback {
  active: boolean; playing: boolean; segs: Segment[]; callout: string;
  /** "On Queens Blvd · near Aldi" while a walk plays, or where you end up once the trip ends. */
  where: string | null;
  /** How much of the whole preview has played, 0 to 1, by time and not by scene count. */
  progress: number;
}

/** How often a walk re-reads the street and storefronts under the marker. */
const PLACE_MS = 600;
/** How often the progress bar moves. */
const PROGRESS_MS = 200;
/** How often it re-reads the map's loaded tiles, which change as the camera moves. */
const TILES_MS = 2500;

/**
 * Drives the map camera through the trip timeline with requestAnimationFrame.
 * The rules (load, play, select another option, speed) live in ./playback;
 * this hook only draws, and owns exactly one animation frame at a time.
 */
/** Fit one leg of the trip in the clear map area, flat and north up. */
function frameLeg(map: MapLibreMap, coords: Array<[number, number]>, reduced: boolean) {
  if (!coords.length) return;
  const xs = coords.map((c) => c[0]), ys = coords.map((c) => c[1]);
  map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], {
    padding: framePadding(map, { top: 60, bottom: 60, left: 48, right: 48 }),
    maxZoom: 17, pitch: 0, bearing: 0, duration: reduced ? 0 : 800,
  });
}

/** Underground legs ride at the X-ray track depth, as followed trains do. */
const UNDERGROUND_M = -12;

/**
 * Ride the marker with a follow camera (Chase, Side, Overhead, Street), the same
 * rig a followed train uses (src/lib/transit/follow.ts). Your own zoom stays on top.
 * `blend`: the pose the Auto view is easing from as it leaves the rider's eyes, and how far through (0..1).
 */
function rideAlong(map: MapLibreMap, mode: FollowMode, at: [number, number], bearing: number, z: number, zoom: ZoomKeeper, blend?: { from: Cam; t: number }) {
  const { eye, look } = followRig(mode, bearing, z, map.getContainer().clientWidth < 640);
  const k = 111_320 * Math.cos((at[1] * Math.PI) / 180);
  const pt = (dx: number, dy: number) => new LngLat(at[0] + dx / k, at[1] + dy / 111_320);
  const cam = map.calculateCameraOptionsFromTo(pt(eye[0], eye[1]), eye[2], pt(look[0], look[1]), look[2]);
  if (blend && cam.center && cam.zoom !== undefined) {
    const c = LngLat.convert(cam.center);
    map.jumpTo(blendCam(blend.from, { center: [c.lng, c.lat], zoom: cam.zoom, pitch: cam.pitch ?? 0, bearing: cam.bearing ?? bearing, elevation: cam.elevation ?? 0 }, blend.t));
    return;
  }
  map.jumpTo(cam.zoom === undefined ? cam : { ...cam, zoom: zoom.next(cam.zoom, map.getZoom()) });
}

/** The camera where it is now, as a pose to ease from. */
function camNow(map: MapLibreMap): Cam {
  const c = map.getCenter();
  return { center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), elevation: map.getCenterElevation() };
}

/** An eye 1.7 m up reaches z22–23 on a tall screen; street view allows 24 (WALK_MAX_ZOOM). */
const EYE_MAX_ZOOM = 24;
/** Where the camera lands when a preview stops at eye level: the street map around the rider, like leaving street view. */
const EYE_EXIT_ZOOM = 16.5;

/** Below this depth the station is drawn at eye level over the map, as in street view. */
const INSIDE_M = -1.2;
/**
 * The view inside a station opens to this many degrees top to bottom. The map's own 37 is a narrow
 * slot on a tall phone: about 17 degrees side to side, so a corridor was all wall (owner, 2026-11-10:
 * "hard to see where you're going ... fov might be the issue"). It widens over the first metres down.
 */
const INSIDE_FOV = 66;
const FOV_OVER_M = 2.5;
/** How far off the trip's train first shows, metres from its stop to its middle: its front a few hundred metres up the tunnel. */
const TRAIN_APPROACH_M = 340;

/** Metres the trip's train is past its stop (negative: still pulling in), or null when it is not in the station. */
function trainAt(seg: Segment, wait: number | null): number | null {
  if (wait === null) return null;
  if (seg.kind === "ascend") return TRAIN_APPROACH_M * wait * wait;
  const s = Math.min(1, wait / 0.6);
  return -TRAIN_APPROACH_M * (1 - s) * (1 - s);
}

/**
 * Compass bearing for watching the train on the platform: towards the track,
 * turned up the line to where it comes in from (or, getting off, where it leaves to).
 */
function faceTrain(walk: InsideWalk, leaving: boolean): number {
  const [dx, dy] = [walk.track.at[0] - walk.board[0], walk.track.at[1] - walk.board[1]];
  const d = Math.hypot(dx, dy) || 1, along = leaving ? 1 : -1;
  // Mostly up the line, so the train shows coming in from the tunnel rather than as a wall of car side.
  const [vx, vy] = [(dx / d) * 0.45 + Math.cos(walk.track.angle) * along, (dy / d) * 0.45 + Math.sin(walk.track.angle) * along];
  return ((Math.atan2(vx, vy) * 180) / Math.PI + 360) % 360;
}

/** Look down a flight going down, up one going up, a little down on the level so the guide line shows. */
function lookPitch(seg: Segment, f: number): number {
  const len = cumulative(seg.coords).at(-1) || 1;
  const dz = depthAt(seg, Math.min(1, f + 0.01)) - depthAt(seg, f);
  return Math.max(62, Math.min(96, 80 + (Math.atan2(dz, 0.01 * len) * 180) / Math.PI));
}

/** What is said or shown as a trip's steps: each scene's label and its spoken callouts. Stop names stay as the signs read. */
function stepLines(t: Segment[]): string[] {
  return t.flatMap((seg) => [seg.label, ...seg.callouts.filter((c) => !c.quiet).map((c) => c.text)]);
}

/** The street a trip's exit comes up on, from its step ("Use the E exit on Fulton Street at Fulton St"), for the Exit signs on the way. */
/** The dollhouse walk's pace: seconds on the platform (the overview, the train pulling out, where you got off), then metres a second. */
const DOLL_WAIT_S = 12;
const DOLL_WALK_MPS = 1.2;

function exitStreet(seg: Segment): string | undefined {
  if (seg.kind !== "ascend") return undefined;
  return /\bexit (?:on|by) (.+?) at /.exec(seg.label)?.[1];
}

/** An MTA bus's blue, for a bus whose line colour the planner did not give. */
const BUS_BLUE = "#0039A6";

type StationEye = { lon: number; lat: number; bearing: number; pitch: number; z: number; fov?: number };

export function usePlayer(onCallout?: (text: string) => void) {
  const reduced = usePrefersReducedMotion();
  const [pb, dispatch] = useReducer(playback, initialPlayback);
  const [segs, setSegs] = useState<Segment[]>([]);
  const [callout, setCallout] = useState("");
  const [where, setWhere] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const progressAt = useRef(0);
  /** The map read and when it, and the place, were last taken. */
  const place = useRef<{ read: ReturnType<typeof readMap> | null; readAt: number; at: number }>({ read: null, readAt: 0, at: 0 });
  const pbRef = useRef(pb);
  pbRef.current = pb;
  /** The destination's name ("Aldi"), left out of what to look for around it. */
  const dest = useRef("");
  const segsRef = useRef(segs);
  segsRef.current = segs;
  /** The trip's parts for the mini map, drawn again only when the legs change. */
  const miniLine = useRef<GeoJSON.FeatureCollection | null>(null);
  miniLine.current = useMemo(() => tripMiniLine(segs), [segs]);
  /** Seconds into the current leg, and the speed they were counted at. */
  const elapsed = useRef(0);
  const playedSpeed = useRef<Speed>(pb.speed);
  /** Which restart and leg `elapsed` belongs to; a new one starts the leg at 0. */
  const counted = useRef({ restart: -1, seg: -1 });
  /** Seconds into the leg the progress bar was dragged to, until the loop picks them up. */
  const seekAt = useRef<number | null>(null);
  const lastCallout = useRef("");
  const styledSeg = useRef(-1);
  const say = useRef(onCallout);
  say.current = onCallout;
  /**
   * The steps in the rider's language, by their English text (owner, 2026-11-10: the demo is spoken
   * in several languages). They arrive a moment after the trip loads; until then a step shows as written.
   */
  const words = useRef(new Map<string, string>());
  const inLang = useCallback((text: string) => words.current.get(text.trim()) ?? text, []);
  const translate = useCallback((tripId: string, t: Segment[], more = false) => {
    const lang = getAppLang();
    // `more`: the same trip with steps added (the walk through the station), so what is translated already stays.
    if (!more) words.current = new Map();
    if (lang === "en") return;
    const lines = stepLines(t);
    // Loaded only for another language, so English previews carry none of it.
    void import("@/lib/i18n/translateLines").then(({ translateLines }) => translateLines(lines, lang)).then((got) => {
      if (pbRef.current.tripId !== tripId || !got.size) return;
      words.current = more ? new Map([...words.current, ...got]) : got;
      // The step on screen now, said again in its language.
      setCallout((c) => got.get(lastCallout.current.trim()) ?? got.get(c.trim()) ?? c);
    });
  }, []);
  /** The camera as it was before Play, to go back to when the preview closes. */
  const home = useRef<Cam | null>(null);
  const rafId = useRef(0);
  /** The follow camera last drawn, and the steadied heading and zoom it rides with. */
  const camMode = useRef<FollowMode>("map");
  /** What the last frame drew: the rider's eyes, the bus stop, the still view over a ride, or anything else; the next view eases from it. */
  const camKind = useRef<"eye" | "board" | "ride" | "other">("other");
  /**
   * The Auto view's still camera over a ride (owner, 2026-11-29): the ride, its stretches, the one on screen,
   * the pose it eases from and for how long so far, and whether it has settled (then the map is left alone).
   */
  const rideCam = useRef<{ seg: Segment; windows: RideWindow[]; heading: number; win: number; to: Cam; from: Cam | null; t: number; glide: number; settled: boolean } | null>(null);
  /** How many of the ride's stops were behind the train when they were last drawn, so they are redrawn only as one is passed. */
  const stopsDrawn = useRef<{ seg: Segment | null; passed: number }>({ seg: null, passed: -1 });
  /** Whether the trip's bus is on the map, so other legs take it away once and not every frame. */
  const busShown = useRef(false);
  const heading = useRef<{ bearing: number; streak: number } | null>(null);
  const zoomKeep = useRef(new ZoomKeeper());
  /**
   * The rider's-eye camera while it drives the map: its steadied heading, the pose it
   * eases in from and for how long so far, and the map settings it changed.
   */
  const eye = useRef<{ bearing: number; from: Cam | null; t: number; maxZoom: number } | null>(null);
  /** The Auto view easing from the rider's eyes up to the 3D camera: the pose it left, and seconds so far. */
  const rise = useRef<{ from: Cam; t: number } | null>(null);
  /** The station shown in x-ray on the stairs, and whether the ground was see-through before. */
  const stairs = useRef<{ station: string; streetXray: boolean } | null>(null);
  /** A station walked at eye level: the leg, the eye and train it draws each frame, its canvas below the street, and how to take it down. */
  const inside = useRef<{ seg: Segment; eye: StationEye | null; train: number | null; canvas: HTMLCanvasElement | null; stop: () => void } | null>(null);
  /**
   * Leaving a train at a station with a model (#129; Fulton St, Brooklyn Bridge, Atlantic Av): the model in the map with a figure walking
   * it, seen from behind and above, through that leg and on along the street walk after it.
   */
  const doll = useRef<{ seg: Segment; next: Segment | undefined; state: DollhouseState; view: DollhouseView | null; stop: () => void } | null>(null);
  const dollhouseOn = useRef(false);
  dollhouseOn.current = useFlag("dollhouseWalk");
  const hideDoll = useCallback(() => {
    doll.current?.stop();
    doll.current = null;
  }, []);
  type Illustration = { seg: Segment; f: number; reduced: boolean; view?: ReturnType<typeof import("@/lib/map/three/unionSquareScene").mountCrossing> };
  const illustration = useRef<Illustration | null>(null);
  const hideIllustration = useCallback(() => {
    illustration.current?.view?.stop();
    illustration.current = null;
  }, []);
  const showIllustration = useCallback((map: MapLibreMap, seg: Segment, f: number, reduced: boolean) => {
    const direction = seg.illustration;
    if (illustration.current?.seg !== seg) hideIllustration();
    if (!direction) return;
    if (illustration.current) {
      const state = illustration.current;
      state.f = f;
      state.reduced = reduced;
      state.view?.render(crossingFrame(f, reduced, direction), reduced);
      return;
    }
    const state: Illustration = { seg, f, reduced };
    illustration.current = state;
    void import("@/lib/map/three/unionSquareScene").then(async ({ loadUnionSquare, mountCrossing }) => {
      const data = await loadUnionSquare();
      if (illustration.current !== state) return;
      state.view = mountCrossing(map, data, direction);
      state.view?.render(crossingFrame(state.f, state.reduced, direction), state.reduced);
    }).catch(() => {
      // A missing blueprint or WebGL context leaves the map and the same timed cues.
      state.view?.stop();
      state.view = undefined;
    });
  }, [hideIllustration]);
  const hideInside = useCallback(() => {
    hideIllustration();
    inside.current?.stop();
    inside.current = null;
    hideDoll();
  }, [hideDoll, hideIllustration]);
  /**
   * Draw a station leg's walls, guide line and train (owner, 2026-11-08): below the street on a
   * canvas over the map, as street view does; an elevated platform on the map itself.
   */
  const showInside = useCallback((map: MapLibreMap, seg: Segment) => {
    const walk = seg.inside;
    if (inside.current?.seg === seg || !walk) return;
    hideInside();
    const view: NonNullable<typeof inside.current> = { seg, eye: null, train: null, canvas: null, stop: () => {} };
    inside.current = view;
    // The line of the ride this walk leads to (or comes from), for the signs along the way.
    const at = segsRef.current.indexOf(seg);
    const ride = segsRef.current[seg.kind === "ascend" ? at - 1 : at + 1];
    const line = ride?.kind === "ride" && ride.route ? ride.route.replace(/^([0-9A-Z])X$/, "$1") : null;
    const bullets = walk.station.signs.stations.flatMap((s) => s.routes).filter((b) => b.route === line).slice(0, 1);
    const trip = { guide: walk.guide, board: walk.board, track: walk.track, color: walk.color, train: () => view.train, signs: { exit: seg.kind === "ascend", routes: bullets, words: exitStreet(seg) } };
    const firstPerson = () => void import("@/lib/map/three/stationScene").then(({ createStationLayer, mountStationView, STATION_LAYER }) => {
      if (inside.current !== view) return;
      const { model, tracks, signs } = walk.station;
      if (model.elevated) {
        if (map.getLayer(STATION_LAYER)) return;
        map.addLayer(createStationLayer(model, tracks, trip, signs));
        view.stop = () => { if (map.getLayer(STATION_LAYER)) map.removeLayer(STATION_LAYER); };
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.setAttribute("aria-hidden", "true");
      canvas.dataset.testid = "trip-station-inside";
      canvas.className = "pointer-events-none absolute inset-0 z-[1] h-full w-full";
      canvas.style.display = "none";
      map.getContainer().appendChild(canvas);
      const unmount = mountStationView(canvas, model, tracks, () => view.eye, map.getVerticalFieldOfView(), trip, signs, map);
      view.canvas = canvas;
      view.stop = () => { unmount(); canvas.remove(); };
    });
    // Leaving a train at a station with a model (see stationModels), a figure walks the model seen from above (#129),
    // to the exit the trip chose; with no walk to that exit, the first-person walk plays instead.
    const station = dollhouseOn.current ? dollhouseLeg(seg, ride) : null;
    if (!station) { firstPerson(); return; }
    const d: NonNullable<typeof doll.current> = { seg, next: segsRef.current[at + 1], state: { walk: null, wait: null, street: null }, view: null, stop: () => {} };
    doll.current = d;
    const exit = seg.coords[seg.coords.length - 1] ?? null;
    void import("@/lib/map/dollhousePreview")
      .then(({ openDollhouse }) => openDollhouse(map, exit, () => d.state, exitStreet(seg) ?? null, station))
      .catch(() => null)
      .then((opened) => {
        if (doll.current !== d) { opened?.stop(); return; }
        if (!opened) { doll.current = null; if (inside.current === view) firstPerson(); return; }
        d.view = opened;
        d.stop = opened.stop;
        // Slow and spoken (owner, 2026-11-12): the walk keeps a walking pace whatever the speed, and the
        // voice says where on the train the figure got off, then each turn and stair, in the app's language.
        seg.paced = { seconds: DOLL_WAIT_S + opened.lengthM / DOLL_WALK_MPS, waitS: DOLL_WAIT_S };
        const w = DOLL_WAIT_S / seg.paced.seconds;
        seg.callouts = opened.callouts.map((c) => ({ f: c.wait ? 0 : w + (1 - w) * Math.min(c.f, 0.97), text: c.text }));
        const tripId = pbRef.current.tripId;
        if (tripId) translate(tripId, segsRef.current, true);
      });
  }, [hideInside, translate]);

  /**
   * Out of the rider's eyes. `toMap` also brings the camera down to the flat map: stopping a preview
   * mid-walk only gave back the zoom limit, so the camera stayed at eye level, clamped to zoom 22 and
   * looking at the horizon, a nearly black screen at night with a few tiles drawn (owner, 2026-11-30).
   */
  const leaveEye = useCallback((map: MapLibreMap, toMap = false) => {
    if (!eye.current) return;
    map.setMaxZoom(eye.current.maxZoom);
    setPreviewEye(false);
    eye.current = null;
    if (toMap) map.easeTo({ pitch: 0, zoom: Math.min(map.getZoom(), EYE_EXIT_ZOOM), duration: reduced ? 0 : 700 });
  }, [reduced]);
  /** Show a station's insides and a see-through ground while the rider is on its stairs; null puts them back. */
  const showStairs = useCallback((station: string | null) => {
    if (stairs.current?.station === station) return;
    if (stairs.current) {
      setStationXray(null);
      setStreetXray(stairs.current.streetXray);
      stairs.current = null;
    }
    if (!station) return;
    stairs.current = { station, streetXray: getStreetXray() };
    setStationXray(station);
    setStreetXray(true);
  }, []);
  /**
   * Fetch now what playing this trip's station walks will need (#132): the walk's code and the station
   * model. Below the street the signal drops, and Play is often pressed there.
   */
  const warmReplay = useCallback((t: Segment[]) => {
    if (t.some((seg) => seg.illustration)) void import("@/lib/map/three/unionSquareScene").then((m) => m.loadUnionSquare()).catch(() => undefined);

    if (!t.some((seg) => seg.station)) return;
    void import("@/lib/map/three/stationScene").catch(() => undefined);
    const stations = new Set(t.flatMap((seg, i) => (seg.kind === "ascend" ? t.slice(Math.max(0, i - 2), i).map((ride) => dollhouseLeg(seg, ride)) : [])).filter((s) => s != null));
    if (dollhouseOn.current) for (const s of stations) void import("@/lib/map/dollhousePreview").then(({ warmDollhouse }) => warmDollhouse(s)).catch(() => undefined);
  }, []);
  /** Once the stations are in, send the trip's stairs through the real station (same legs, new paths). */
  const addStairs = useCallback((tripId: string, t: Segment[]) => {
    if (!t.some((seg) => seg.station)) return;
    void import("./stationWalks").then(async ({ withStationWalks }) => {
      const next = await withStationWalks(t);
      if (pbRef.current.tripId !== tripId || segsRef.current !== t) return;
      segsRef.current = next;
      setSegs(next);
      // The station walk adds steps of its own ("Step off the 4 train"), which stayed in English (live check, 2026-11-10).
      translate(tripId, next, true);
    });
  }, [translate]);

  const clearLayers = useCallback(() => {
    const map = getMapInstance();
    if (!map) return;
    setXray(map, false);
    setPreviewDim(map, false);
    setMarker(map, null);
    setTripBus(map, null);
    setRideStops(map, null);
    stopsDrawn.current = { seg: null, passed: -1 };
    rideCam.current = null;
    busShown.current = false;
    publishFollowPos(null);
    setPreviewMini(null);
    leaveEye(map, true);
    showStairs(null);
    hideInside();
  }, [leaveEye, showStairs, hideInside]);

  /** Put a trip in the player, paused at its start. Nothing moves until play(). */
  const load = useCallback((trip: Trip, speed?: Speed) => {
    const t = buildTimeline(trip);
    dest.current = trip.destination.label.split(",")[0].trim();
    setSegs(t);
    setCallout(t[0]?.label ?? "");
    setWhere(null);
    setProgress(0);
    hideIllustration();
    home.current = null;
    // A new preview starts in the Auto view (owner, 2026-11-28); a view picked during it then stays until it ends.
    setFollowMode("hybrid");
    dispatch({ type: "load", tripId: trip.id, segCount: t.length, speed });
    pbRef.current = { ...pbRef.current, tripId: trip.id };
    segsRef.current = t;
    addStairs(trip.id, t);
    translate(trip.id, t);
    warmReplay(t);
  }, [addStairs, translate, warmReplay, hideIllustration]);
  /**
   * Fetch what a trip's replay needs as soon as its card shows, before anyone presses Play (#132):
   * the rider may already be below the street with no signal by then. Loads nothing into the player.
   */
  const warm = useCallback((trip: Trip) => {
    const t = buildTimeline(trip);
    if (!t.some((seg) => seg.station)) return;
    warmReplay(t);
    // The steps in the rider's language too: translateLines remembers them for the page, so Play finds them offline.
    const lang = getAppLang();
    const say = (steps: Segment[]) => lang === "en" ? undefined : import("@/lib/i18n/translateLines").then(({ translateLines }) => translateLines(stepLines(steps), lang));
    void say(t)?.catch(() => undefined);
    void import("./stationWalks").then(({ withStationWalks }) => withStationWalks(t)).then((next) => say(next)).catch(() => undefined);
  }, [warmReplay]);
  /** Load and play at once, for the Play button. */
  const start = useCallback((trip: Trip, speed?: Speed) => {
    if (pbRef.current.tripId !== trip.id || !isActive(pbRef.current)) load(trip, speed);
    else if (speed) dispatch({ type: "speed", speed });
    dispatch({ type: "play" });
  }, [load]);
  /** Another option chosen: keep playing (or stay paused) on the new route, from its start. */
  const select = useCallback((trip: Trip) => {
    if (!isActive(pbRef.current) || pbRef.current.tripId === trip.id) return;
    const t = buildTimeline(trip);
    dest.current = trip.destination.label.split(",")[0].trim();
    setSegs(t);
    setCallout(t[0]?.label ?? "");
    setWhere(null);
    if (pbRef.current.status !== "playing") clearLayers();
    dispatch({ type: "select", tripId: trip.id, segCount: t.length });
    pbRef.current = { ...pbRef.current, tripId: trip.id };
    segsRef.current = t;
    addStairs(trip.id, t);
    translate(trip.id, t);
    warmReplay(t);
  }, [clearLayers, addStairs, translate, warmReplay]);
  /** Drop the preview camera without easing the map home. Follow and Ask use this. */
  const release = useCallback(() => {
    cancelAnimationFrame(rafId.current);
    clearLayers();
    setWhere(null);
    dispatch({ type: "stop" });
  }, [clearLayers]);
  const stop = useCallback(() => {
    // Only a preview moved the camera. Every new question calls this, and easing home without one
    // threw street view overhead under the street bar, entrance labels piled up (owner report, 2026-10-28).
    const playing = isActive(pbRef.current);
    release();
    if (!playing) return;
    // Back to the map as it was before Play (the route, as the trip card showed it), not a far-off overview:
    // snapping from eye level to zoom 14 in half a second lost people (owner, 2026-11-10).
    const h = home.current;
    home.current = null;
    getMapInstance()?.easeTo(h ? { center: h.center, zoom: h.zoom, pitch: h.pitch, bearing: h.bearing, duration: 1100 } : { pitch: 0, zoom: 14, bearing: 0, duration: 600 });
  }, [release]);
  const toggle = useCallback(() => dispatch({ type: "toggle" }), []);
  const play = useCallback(() => dispatch({ type: "play" }), []);
  const setSpeed = useCallback((speed: Speed) => dispatch({ type: "speed", speed }), []);
  const jump = useCallback((direction: 1 | -1) => {
    const s = pbRef.current;
    const next = Math.max(0, s.seg + direction);
    if (s.status === "paused" && next < s.segCount && segsRef.current.some((seg) => seg.illustration)) {
      // Settle on the new scene even with the playback clock stopped.
      const target = segsRef.current[next];
      seekAt.current = target?.illustration ? CROSSING_START * playbackSeconds(target, s.speed, reduced) : 0;
      dispatch({ type: "seek", seg: next });
    } else dispatch({ type: direction === 1 ? "skip" : "back" });
  }, [reduced]);
  const skip = useCallback(() => jump(1), [jump]);
  const back = useCallback(() => jump(-1), [jump]);
  /** Jump to a spot (0 to 1) of the whole preview, as dragging a video's bar does. */
  const seek = useCallback((f: number) => {
    const s = pbRef.current;
    const all = segsRef.current.map((x) => playbackSeconds(x, s.speed, reduced));
    if (!isActive(s) || !all.length) return;
    const sum = all.reduce((a, b) => a + b, 0);
    let t = Math.max(0, Math.min(1, f)) * sum, seg = 0;
    while (seg < all.length - 1 && t >= all[seg]) { t -= all[seg]; seg++; }
    // Never the very end of a leg: that would count as finished and move on.
    seekAt.current = Math.min(t, all[seg] * 0.999);
    setProgress(f);
    dispatch({ type: "seek", seg });
  }, [reduced]);

  const on = isActive(pb);
  useEffect(() => { setPreviewing(on); }, [on]);
  useEffect(() => () => { setPreviewing(false); setPreviewEye(false); }, []);
  useEffect(() => hideInside, [hideInside]);

  useEffect(() => {
    bindPreviewRelease(release);
    return () => bindPreviewRelease(null);
  }, [release]);

  // One loop per (run, leg) while playing. Every exit path cancels its frame,
  // so a new trip or speed never leaves an old loop drawing over the new one.
  useEffect(() => {
    // Paused, the loop runs only to settle the camera on a spot the progress bar was dragged to.
    const settling = pb.status === "paused" && seekAt.current !== null;
    if (pb.status !== "playing" && !settling) return;
    let alive = true;
    const s0 = pbRef.current;
    const settleUntil = performance.now() + 700;
    if (seekAt.current !== null) {
      // A seek is already expressed in seconds at the selected speed.
      playedSpeed.current = s0.speed;
      elapsed.current = seekAt.current;
      seekAt.current = null;
      counted.current = { restart: s0.restart, seg: s0.seg };
    } else if (counted.current.restart !== s0.restart || counted.current.seg !== s0.seg) {
      // A new leg starts at 0; a restart also re-styles the map and repeats the first callout.
      elapsed.current = 0;
      if (counted.current.restart !== s0.restart) {
        lastCallout.current = "";
        styledSeg.current = -1;
      }
      counted.current = { restart: s0.restart, seg: s0.seg };
    }
    if (!home.current) { const m0 = getMapInstance(); if (m0) home.current = camNow(m0); }
    let prev = performance.now();
    const tick = (now: number) => {
      if (!alive) return;
      const s = pbRef.current;
      // A tap on the arrows moves the player on before this loop is torn down: a frame of the old leg must
      // not count its seconds against the new one and skip it (seen at 1280 px, where frames come slowly).
      if (s.seg !== s0.seg || s.run !== s0.run || s.restart !== s0.restart) return;
      const seg = segsRef.current[s.seg];
      const map = getMapInstance();
      if (!seg || !map) return;
      if (playedSpeed.current !== s.speed) {
        // Keep the camera where it is and change how fast the rest of the leg plays.
        if (!reduced) {
          const prevTotal = wallSeconds(seg, playedSpeed.current);
          const nextTotal = wallSeconds(seg, s.speed);
          elapsed.current = prevTotal > 0 ? elapsed.current * (nextTotal / prevTotal) : 0;
        }
        playedSpeed.current = s.speed;
      }
      const dt = (now - prev) / 1000;
      if (!settling) elapsed.current += dt;
      prev = now;
      const total = playbackSeconds(seg, s.speed, reduced);
      const f = reduced && !seg.illustration ? 1 : Math.min(1, elapsed.current / total);
      // A station leg walks, then stands on the platform for the train (or the other way round).
      const fm = moveAt(seg, f);
      const wait = waitAt(seg, f);
      const depth = depthAt(seg, fm);
      const pose = poseAt(seg, fm);
      // A bus ride starts at the stop: the bus pulls in, the rider steps on, then it drives off (owner, 2026-11-13).
      const bus = seg.kind === "ride" && seg.mode === "bus";
      const board = bus && wait !== null ? boardingAt(seg, wait) : null;
      const corner = seg.illustration ? seg.coords[seg.illustration === "enter" ? 0 : seg.coords.length - 1] : null;
      const mark = corner ?? (board ? board.rider : seg.kind === "ride" ? along(seg.coords, fm) : pose.center);

      const mode = followMode();
      const newLeg = styledSeg.current !== s.seg;
      if (newLeg) {
        // getStyle() serialises the whole style: once per leg, never per frame.
        styledSeg.current = s.seg;
        setPreviewDim(map, true);
        // Inside a station walked at eye level the walls show the way, not an x-ray (owner, 2026-11-08).
        setXray(map, seg.underground && seg.kind !== "walk" && !seg.inside && !seg.illustration);
        showStairs(seg.depths && seg.station && !seg.inside ? seg.station : null);
      }
      // The walk through the station can arrive after its leg has started.
      showIllustration(map, seg, f, reduced);
      if (seg.inside) showInside(map, seg);
      else if (inside.current) { inside.current.stop(); inside.current = null; }
      // The dollhouse lasts through its leg and the street walk after it.
      const dh = doll.current && (doll.current.seg === seg || doll.current.next === seg) ? doll.current : null;
      if (doll.current && !dh) hideDoll();
      if (dh) dh.state = dh.seg === seg ? { walk: wait !== null ? 0 : fm, wait, street: null } : { walk: 1, wait: null, street: { lon: mark[0], lat: mark[1], heading: pose.bearing } };
      // Auto: Street on the walks and through a station we have the inside of, 3D everywhere else.
      // Map stays flat the whole way; the follow cameras ride the marker the whole way.
      const hybrid = mode === "hybrid";
      const eyeLeg = hybrid && hybridView(seg) === "street";
      if (!eyeLeg && eye.current) {
        // Out of the rider's eyes into 3D: ease up, as the eye eases in.
        if (hybrid && !reduced) rise.current = { from: camNow(map), t: 0 };
        leaveEye(map);
      }
      // Off the stop with the bus, or off the train: ease from the held view to the 3D camera.
      else if (hybrid && !reduced && !board && (camKind.current === "board" || camKind.current === "ride")) rise.current = { from: camNow(map), t: 0 };
      if (eyeLeg || !hybrid) rise.current = null;
      if (corner) {
        if (newLeg) map.easeTo({ center: corner, zoom: 18.5, pitch: 45, duration: reduced || settling ? 0 : 900 });
      } else if (eyeLeg) {
        // On foot the preview sees through the rider's eyes, from the start until the train and from
        // getting off to the door (owner, 2026-11-07); it eases in from wherever the camera was.
        if (!eye.current) {
          eye.current = { bearing: pose.bearing, from: reduced ? null : camNow(map), t: 0, maxZoom: map.getMaxZoom() };
          map.setMaxZoom(EYE_MAX_ZOOM);
          // The map takes street view's haze, pavement and buildings while this is on (MapView).
          setPreviewEye(true);
        }
        const e = eye.current;
        // Waiting to board, turn to face the track the train comes in on. Getting off, keep facing the way out:
        // watching the train leave meant seconds of dark tunnel (owner, 2026-11-10).
        e.bearing = approachBearing(e.bearing, seg.inside && wait !== null && seg.kind !== "ascend" ? faceTrain(seg.inside, false) : pose.bearing, dt, 4);
        const rig = (dh?.view && dh.view.rig(dt)) || eyeRig(mark, e.bearing, depth, !seg.inside);
        const cam = map.calculateCameraOptionsFromTo(new LngLat(...rig.eye), rig.eyeAlt, new LngLat(...rig.look), rig.lookAlt);
        const to: Cam = { center: rig.look, zoom: cam.zoom ?? map.getZoom(), pitch: cam.pitch ?? 0, bearing: cam.bearing ?? e.bearing, elevation: rig.lookAlt };
        e.t += dt;
        const at = e.from && e.t < EYE_BLEND_S ? blendCam(e.from, to, e.t / EYE_BLEND_S) : to;
        if (e.t >= EYE_BLEND_S) e.from = null;
        map.jumpTo(at);
      } else if (board && hybrid) {
        // Hold on the stop, looking up the road the bus comes along, until it has left with the rider.
        if (camKind.current !== "board") map.easeTo({ center: seg.coords[0], zoom: 18.2, pitch: 58, bearing: board.heading, duration: reduced ? 0 : 900 });
        rise.current = null;
      } else if (hybrid && seg.kind === "ride") {
        // Auto on a train or bus: up over the line, tilted a little, and still while the marker moves along it
        // and the stops tick past, a few at a time on a long ride (owner, 2026-11-29: a camera low on the tracks
        // raced kilometres in seconds). The way in is a 1.5 s glide, each new stretch a 2.5 s one.
        let rc = rideCam.current;
        if (!rc || rc.seg !== seg || camKind.current !== "ride") rc = rideCam.current = { seg, windows: rideWindows(seg), heading: rideHeading(seg), win: -1, to: camNow(map), from: null, t: 0, glide: EYE_BLEND_S, settled: false };
        const win = rideWindowAt(rc.windows, fm);
        if (win !== rc.win) {
          const box = map.getContainer(), pad = map.getPadding();
          // A view picked mid-ride, or a seek while paused (the loop only runs a moment then), goes straight there.
          rc.from = reduced || settling ? null : camNow(map);
          // Into the ride from the walk or the stairs in 1.5 s; on to the next stretch more slowly, as that is a pan.
          rc.glide = rc.win < 0 ? EYE_BLEND_S : RIDE_GLIDE_S;
          rc.to = rideFrame(seg, rc.windows[win], rc.heading, box.clientWidth - (pad.left ?? 0) - (pad.right ?? 0), box.clientHeight - (pad.top ?? 0) - (pad.bottom ?? 0));
          rc.win = win;
          rc.t = 0;
          rc.settled = false;
        }
        rc.t += dt;
        if (rc.from && rc.t < rc.glide) map.jumpTo(blendCam(rc.from, rc.to, rc.t / rc.glide));
        // Settled, the map is left alone: a pinch or a drag mid-ride stays until the next stretch.
        else if (!rc.settled) { map.jumpTo(rc.to); rc.settled = true; }
        rise.current = null;
      } else if (mode !== "map") {
        // A view picked from Change view: the camera rides the marker, leg after leg, until you pick Map.
        // Auto rides it with Chase, the 3D view, between its walks.
        const rig: FollowMode = hybrid ? "chase" : mode;
        if (camMode.current !== mode) { heading.current = null; zoomKeep.current.reset(); }
        heading.current = stableHeading(heading.current?.bearing ?? null, pose.bearing, heading.current?.streak ?? 0);
        const r = rise.current;
        if (r) {
          r.t += dt;
          // Your own zoom counts again once the camera has settled.
          if (r.t >= EYE_BLEND_S) { rise.current = null; zoomKeep.current.reset(); }
        }
        const blend = rise.current ? { from: rise.current.from, t: rise.current.t / EYE_BLEND_S } : undefined;
        rideAlong(map, rig, board ? seg.coords[0] : mark, board ? board.heading : heading.current.bearing, seg.underground && seg.kind !== "walk" ? UNDERGROUND_M : 0, zoomKeep.current, blend);
      } else if (newLeg || camMode.current !== "map" || camKind.current !== "other") {
        // Each leg is framed once, top-down and north up, clear of the open panels.
        frameLeg(map, seg.coords, reduced);
      } else {
        // Then the map stays still while the marker moves, and glides only when it nears the edge.
        keepInView(map, mark);
      }
      const view = inside.current;
      if (view) {
        const base = map.getVerticalFieldOfView();
        const wide = Math.min(1, Math.max(0, (INSIDE_M - depth) / FOV_OVER_M));
        view.eye = { lon: mark[0], lat: mark[1], bearing: eye.current?.bearing ?? pose.bearing, pitch: wait !== null ? 86 : lookPitch(seg, fm), z: depth, fov: base + (INSIDE_FOV - base) * wide };
        view.train = trainAt(seg, wait);
        if (view.canvas) view.canvas.style.display = eyeLeg && depth < INSIDE_M ? "" : "none";
      }
      camMode.current = mode;
      camKind.current = eyeLeg ? "eye" : board && hybrid ? "board" : hybrid && seg.kind === "ride" ? "ride" : "other";
      // The ride's stops, named on the map; the ones behind the train fade as it passes them.
      const stops = seg.kind === "ride" ? seg.stops ?? [] : [];
      const passed = stops.filter((x) => x.f <= fm).length;
      if (stopsDrawn.current.seg !== (stops.length ? seg : null) || stopsDrawn.current.passed !== passed) {
        stopsDrawn.current = { seg: stops.length ? seg : null, passed };
        setRideStops(map, stops.length ? stops.map((x) => ({ at: x.at, name: inLang(x.name), passed: x.f <= fm })) : null, seg.route);
      }
      // The bus: coming up to the stop, then carrying the rider along the route.
      if (bus) setTripBus(map, { at: board ? board.bus : mark, heading: board ? board.heading : pose.bearing, color: seg.color ?? BUS_BLUE });
      else if (busShown.current) setTripBus(map, null);
      busShown.current = bus;
      setMarker(map, mark, seg.route);
      if (seg.kind === "walk" && !seg.underground && now - place.current.at >= PLACE_MS) {
        place.current.at = now;
        if (!place.current.read || now - place.current.readAt >= TILES_MS) place.current = { read: readMap(map, { pois: true }), readAt: now, at: now };
        const line = walkLine(walkPlace(place.current.read!.placeAt(pose.center), pose.center, dest.current));
        setWhere((w) => (line ?? w));
      } else if (seg.kind !== "walk" && place.current.at !== -1) {
        // Off the street (riding, driving, underground): nothing to read until the next walk.
        place.current = { read: null, readAt: 0, at: -1 };
        setWhere(null);
      }
      const { text, quiet } = calloutInfoAt(seg, f);
      if (text !== lastCallout.current) {
        lastCallout.current = text;
        // Dragging back and forth along the bar stays quiet; playing from there speaks again.
        if (!quiet && !settling) say.current?.(inLang(text));
        setCallout(inLang(text));
      }
      if (now - progressAt.current >= PROGRESS_MS) {
        progressAt.current = now;
        const all = segsRef.current.map((x) => playbackSeconds(x, s.speed, reduced));
        const sum = all.reduce((a, b) => a + b, 0) || 1;
        setProgress((all.slice(0, s.seg).reduce((a, b) => a + b, 0) + f * total) / sum);
        // The mini map follows the rider, as it follows a train, at the same calm pace as the bar.
        publishFollowPos({ lon: mark[0], lat: mark[1], bearing: pose.bearing });
        const next = nextStopAt(segsRef.current, s.seg, f, dest.current || null);
        if (s.tripId && miniLine.current) setPreviewMini({ key: s.tripId, line: miniLine.current, next: next && inLang(next) });
      }
      if (settling) {
        if (now < settleUntil) rafId.current = requestAnimationFrame(tick);
        return;
      }
      if (elapsed.current >= total) {
        alive = false;
        dispatch({ type: "legDone" });
        return;
      }
      rafId.current = requestAnimationFrame(tick);
    };
    rafId.current = requestAnimationFrame(tick);
    return () => {
      alive = false;
      cancelAnimationFrame(rafId.current);
    };
  }, [pb.status, pb.seg, pb.run, reduced, leaveEye, showStairs, showInside, showIllustration, hideInside, hideDoll, inLang]);

  // Where the trip ended: the street and what to look for at the destination.
  useEffect(() => {
    if (pb.status !== "ended") return;
    // Arrived: the station layer goes, so it stops drawing over the map.
    hideInside();
    const end = segsRef.current.at(-1)?.coords.at(-1);
    const map = getMapInstance();
    place.current = { read: null, readAt: 0, at: 0 };
    if (end && map) setWhere(walkLine(walkPlace(readMap(map, { pois: true }).placeAt(end), end, dest.current)));
    // Arrived: in the Auto view, out to the whole trip, flat (owner, 2026-11-28); on foot in another view,
    // up from the rider's eyes to the map around the last stretch.
    const last = segsRef.current.at(-1);
    rise.current = null;
    if (map && followMode() === "hybrid") {
      leaveEye(map);
      camKind.current = "other";
      frameLeg(map, segsRef.current.flatMap((x) => x.coords), reduced);
    } else if (map && eye.current && last) {
      leaveEye(map);
      camKind.current = "other";
      frameLeg(map, last.coords, reduced);
    }
  }, [pb.status, leaveEye, reduced, hideInside]);

  const state: PlayerState = { ...pb, active: isActive(pb), playing: pb.status === "playing", segs, callout, where, progress: pb.status === "ended" ? 1 : progress };
  return { state, load, warm, start, select, stop, release, toggle, play, setSpeed, skip, back, seek };
}
