/**
 * Shared interactive 3D station cutaway simulator rendered natively inside the live
 * MapLibre NYC map (using `mountSchematicOnMap`), keeping only the essentials:
 * active train line chips (or trip line), one accessibility (♿) toggle that auto-routes
 * through the nearest elevator entrance, the current step, and playback controls.
 */
import "@/components/task-screens.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Accessibility, AlertTriangle, ArrowLeft, Compass, Layers, Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { PullSheet } from "@/components/PullSheet";
import type { SheetLevel } from "@/components/sheetSwipe";
import { useSharedLocation } from "@/lib/geo/sharedLocation";
import { useAppLang } from "@/lib/i18n/appLang";
import { unlockAudio } from "@/lib/voice/audioUnlock";
import { say } from "@/lib/voice/say";
import { useVoicePrefs } from "@/lib/voice/voicePrefs";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { useCssHeight } from "@/lib/useCssHeight";
import { onMapInstance } from "@/lib/map/mapInstance";
import { loadSchematic, type SchematicIndexEntry } from "@/lib/map/schematicRegistry";
import type { StationSchematicOpen } from "@/lib/map/schematicStore";
import { useColumnWide, useLeftColumn, useNavBanner } from "@/lib/sheet/sheet";
import {
  mountSchematicOnMap,
  type SchematicCameraMode,
  type SchematicMapController,
} from "@/lib/map/three/schematicMapLayer";
import {
  extractRoutes,
  sampleRouteAt,
  type NormalizedRoute,
  type StationSchematic,
} from "@/lib/map/three/schematicStation";
import { useWalkingRoute } from "@/lib/api/routing";
import {
  haversineM,
  listEntrances,
  listPlatforms,
  nearestEntrance,
} from "@/lib/map/three/stationGraphRouter";
import { StationMiniMap } from "./StationMiniMap";
import { resolveWalkNotices } from "./liveWalkContext";
import {
  buildJourneyPlan,
  OUTDOOR_MAX_M,
  OUTDOOR_MIN_M,
  resolveWorkingEntrance,
  type StreetApproachSource,
} from "./journeyContract";
import { useAlerts, useNow, useTransitData } from "../hooks";
import { stationOf, stationRows } from "../model";

const ROUTE_COLORS: Record<string, string> = {
  "1": "#ee352e", "2": "#ee352e", "3": "#ee352e",
  "4": "#00933c", "5": "#00933c", "6": "#00933c", "6X": "#00933c",
  "7": "#b933ad", "7X": "#b933ad",
  A: "#0039a6", C: "#0039a6", E: "#0039a6",
  B: "#ff6319", D: "#ff6319", F: "#ff6319", FX: "#ff6319", M: "#ff6319",
  G: "#6cbe45", J: "#996633", Z: "#996633", L: "#a7a9ac",
  N: "#fccc0a", Q: "#fccc0a", R: "#fccc0a", W: "#fccc0a",
  S: "#808183", GS: "#808183", FS: "#808183", H: "#808183",
  SI: "#0039a6", SIR: "#0039a6",
  AT: "#0078c6", Q70: "#0078c6", M60: "#0078c6",
  TA: "#0284c7", TB: "#0284c7", TC: "#0284c7",
  T1: "#0284c7", T4: "#0284c7", T5: "#0284c7", T7: "#0284c7", T8: "#0284c7",
};

const DARK_TEXT_LINES = new Set(["N", "Q", "R", "W"]);

export function StationSchematicOverlay({
  request,
  onClose,
  stations,
  onSelectStation,
}: {
  request: NonNullable<StationSchematicOpen>;
  onClose: () => void;
  stations?: SchematicIndexEntry[];
  onSelectStation?: (id: string) => void;
}) {
  const isCompact = !useMediaQuery("(min-width: 640px)");
  const wide = useColumnWide();
  const leftSlot = useLeftColumn((s) => s.slot);
  const bannerUp = useNavBanner("schematic");
  const bannerRef = useCssHeight("--task-top-h", 12);

  const [map, setMap] = useState<MapLibreMap | null>(null);
  useEffect(() => onMapInstance(setMap), []);

  const [schematic, setSchematic] = useState<StationSchematic | null>(null);
  const [failed, setFailed] = useState(false);

  const mode = request.mode ?? "board";
  const [entranceId, setEntranceId] = useState<string>(request.entranceId ?? "");
  const [targetRoute, setTargetRoute] = useState<string>(request.targetRoute ?? "");
  const [direction, setDirection] = useState<"N" | "S" | "">(request.direction ?? "");
  const [stepFree, setStepFree] = useState<boolean>(Boolean(request.stepFree));

  const appLang = useAppLang();
  const { speak: voiceOn } = useVoicePrefs();
  const transitData = useTransitData(["subway"]);
  const alertsData = useAlerts(true).data;
  const nowSec = useNow();
  const [northUp, setNorthUp] = useState(true);
  const autoPlayedRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [cameraMode, setCameraMode] = useState<SchematicCameraMode>("follow");
  const [expanded, setExpanded] = useState(true);
  const [manual, setManual] = useState(false);
  const [sheetLevel, setSheetLevel] = useState<SheetLevel>(0);
  const [noticeExpanded, setNoticeExpanded] = useState(false);

  const labelsRef = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<SchematicMapController | null>(null);

  // User location fallback when no planned trip coordinates or explicit entrance were supplied.
  const shared = useSharedLocation();
  const userGeo = useMemo<[number, number] | undefined>(
    () => (shared.status === "on" && shared.coords ? [shared.coords.lon, shared.coords.lat] : undefined),
    [shared.status, shared.coords],
  );
  // Keep the simulated starting point fixed while playing or paused mid-walk.
  const [startGeo, setStartGeo] = useState(userGeo);
  useEffect(() => {
    if (!playing && progress === 0) setStartGeo(userGeo);
  }, [userGeo, playing, progress]);
  const effectiveGeo = request.nearGeo ?? startGeo;

  useEffect(() => {
    autoPlayedRef.current = false;
    setEntranceId(request.entranceId ?? "");
    setTargetRoute(request.targetRoute ?? "");
    setDirection(request.direction ?? "");
    setStepFree(Boolean(request.stepFree));
    setPlaying(false);
    setProgress(0);
    setCameraMode("follow");
    setManual(false);
    setNoticeExpanded(false);
  }, [request.schematicId, request.entranceId, request.mode, request.targetRoute, request.direction, request.stepFree]);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    setSchematic(null);
    loadSchematic(request.schematicId)
      .then((data) => {
        if (!alive) return;
        if (!data?.levels?.length) {
          setFailed(true);
          return;
        }
        setSchematic(data);
        if (data.graph?.nodes?.length) {
          const platform = listPlatforms(data).find((node) =>
            (!request.targetStopId || node.stop_id === request.targetStopId) &&
            (!request.targetRoute || node.routes?.includes(request.targetRoute)) &&
            (!request.direction || node.direction === request.direction));
          if (!request.targetRoute && platform?.routes?.[0]) setTargetRoute(platform.routes[0]);
          if (!request.direction && !request.autoPlay && platform?.direction) setDirection(platform.direction);
        }
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [request.schematicId, request.targetStopId, request.targetRoute, request.direction, request.autoPlay]);

  const outages = useMemo(() => {
    const ids = new Set(request.outOfServiceEquipment ?? []);
    const targetStops = new Set(
      [request.targetStopId, schematic?.stop_id, ...((schematic?.graph?.nodes ?? []).map((n) => n.stop_id))]
        .filter((s): s is string => Boolean(s))
        .map((s) => stationOf("subway", s)),
    );
    for (const o of alertsData?.outages ?? []) {
      if (o.stops.some((s) => targetStops.has(stationOf("subway", s)))) ids.add(o.id);
    }
    return ids;
  }, [request.outOfServiceEquipment, request.targetStopId, schematic, alertsData?.outages]);
  const hasGraph = Boolean(schematic?.graph?.nodes?.length && schematic?.graph?.edges?.length);
  const entrances = useMemo(() => (schematic && hasGraph ? listEntrances(schematic) : []), [schematic, hasGraph]);
  const platforms = useMemo(() => (schematic && hasGraph ? listPlatforms(schematic) : []), [schematic, hasGraph]);
  const stationHasElevator = useMemo(
    () => Boolean(
      schematic?.graph?.edges?.some((e) => e.kind === "elevator") ||
      schematic?.graph?.nodes?.some((n) => n.kind === "entrance" && n.accessibility === "ramp"),
    ),
    [schematic],
  );
  const stopIds = useMemo(
    () => [...new Set(
      [request.targetStopId, schematic?.stop_id, ...platforms.map((p) => p.stop_id)]
        .filter((s): s is string => Boolean(s))
        .map((s) => stationOf("subway", s)),
    )],
    [request.targetStopId, schematic?.stop_id, platforms],
  );
  const walkNotices = useMemo(
    () =>
      resolveWalkNotices({
        alerts: alertsData?.alerts ?? [],
        stat: transitData.subway?.stat,
        stopIds,
        route: targetRoute,
        direction,
      }),
    [alertsData?.alerts, transitData.subway?.stat, stopIds, targetRoute, direction],
  );
  const effectiveDirection = walkNotices.effectiveDirection || direction;

  // Pick the nearest (or requested) entrance without remounting the 3D scene when GPS updates.
  useEffect(() => {
    if (!schematic || !hasGraph) return;
    if (stepFree && !stationHasElevator) {
      setStepFree(false);
      return;
    }
    const explicit = request.entranceId && entrances.find((e) => e.id === request.entranceId);
    const near = effectiveGeo ? nearestEntrance(schematic, effectiveGeo, { stepFree }) : null;
    const fallback = entrances.find((e) => !stepFree || (e.accessibility !== "stairs" && e.accessibility !== "escalator")) ?? entrances[0];
    const nextId = explicit ? explicit.id : near?.id ?? fallback?.id ?? "";
    setEntranceId((prev) => (prev === nextId ? prev : nextId));
  }, [schematic, hasGraph, entrances, stationHasElevator, request.entranceId, effectiveGeo, stepFree]);

  // Deduplicated line bullets (strip trailing X express suffix so F and FX don't repeat).
  const lineChips = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of platforms) {
      for (const r of p.routes ?? []) {
        const clean = r.replace(/X$/, "");
        if (!seen.has(clean)) {
          seen.add(clean);
          out.push(clean);
        }
      }
    }
    return out.slice(0, 7);
  }, [platforms]);

  const legacyRoutes = useMemo(() => (schematic && !hasGraph ? extractRoutes(schematic) : []), [schematic, hasGraph]);

  const explicitEntranceId = request.entranceId || (entranceId && request.entranceId ? entranceId : undefined);
  const entPreview = useMemo(
    () =>
      schematic && hasGraph
        ? resolveWorkingEntrance(schematic, {
            mode,
            explicitEntranceId: explicitEntranceId || (entranceId && !effectiveGeo ? entranceId : undefined),
            nearGeo: effectiveGeo,
            targetRoute: mode === "exit" ? undefined : targetRoute || undefined,
            direction: mode === "exit" ? undefined : (effectiveDirection || undefined),
            targetStopId: mode === "exit" ? undefined : request.targetStopId,
            fromRoute: mode === "board" ? undefined : (mode === "exit" ? targetRoute || undefined : request.fromRoute),
            fromDirection: mode === "board" ? undefined : (mode === "exit" ? (effectiveDirection || undefined) : request.fromDirection),
            fromStopId: mode === "transfer" ? request.fromStopId : undefined,
            stepFree,
            outages,
          })
        : null,
    [schematic, hasGraph, mode, explicitEntranceId, entranceId, effectiveGeo, targetRoute, effectiveDirection, request.targetStopId, request.fromRoute, request.fromDirection, request.fromStopId, stepFree, outages],
  );

  const previewEntranceGeo = entPreview?.entrance?.geo;
  const straightDist = effectiveGeo && previewEntranceGeo ? haversineM(effectiveGeo, previewEntranceGeo) : 0;
  const hasOtpPath = Boolean(request.approachPath && request.approachPath.length >= 2);
  const shouldFetchWalk = Boolean(
    mode === "board" &&
      !hasOtpPath &&
      effectiveGeo &&
      previewEntranceGeo &&
      straightDist >= OUTDOOR_MIN_M &&
      straightDist <= OUTDOOR_MAX_M,
  );
  const walkQuery = useWalkingRoute(
    shouldFetchWalk && effectiveGeo ? { lon: effectiveGeo[0], lat: effectiveGeo[1] } : null,
    shouldFetchWalk && previewEntranceGeo ? { lon: previewEntranceGeo[0], lat: previewEntranceGeo[1] } : null,
  );

  const approachSource: StreetApproachSource = hasOtpPath
    ? "otp"
    : shouldFetchWalk && walkQuery.data?.coordinates && walkQuery.data.coordinates.length >= 2
      ? "osrm"
      : "none";
  const approachCoords = hasOtpPath
    ? request.approachPath
    : approachSource === "osrm"
      ? walkQuery.data?.coordinates
      : undefined;
  const fullWalkDistanceM = hasOtpPath
    ? request.approachDistanceM
    : approachSource === "osrm"
      ? walkQuery.data?.distanceMeters
      : undefined;

  const activeLine = (targetRoute || "").replace(/X$/, "");
  const arrivalTimes = useMemo(() => {
    if (mode === "exit" || !activeLine || !stopIds.length) return [];
    const targetDir = effectiveDirection || platforms.find((node) => node.id === entPreview?.graphResult?.platformNodeId)?.direction;
    const out: number[] = [];
    for (const sid of stopIds) {
      for (const row of stationRows("subway", transitData.subway?.live, sid, nowSec)) {
        if (row.route.replace(/X$/, "") !== activeLine) continue;
        if (targetDir && row.stopDir && row.stopDir !== targetDir) continue;
        for (const call of row.calls) out.push(call.time);
      }
    }
    return out;
  }, [mode, activeLine, stopIds, effectiveDirection, platforms, entPreview?.graphResult?.platformNodeId, transitData.subway?.live, nowSec]);

  const journeyPlan = useMemo(
    () =>
      schematic
        ? buildJourneyPlan({
            schematic,
            legacyRoute: legacyRoutes[0] ?? null,
            mode,
            explicitEntranceId: explicitEntranceId || (entranceId && !effectiveGeo ? entranceId : undefined),
            nearGeo: effectiveGeo,
            targetRoute,
            direction,
            targetStopId: request.targetStopId,
            fromRoute: request.fromRoute,
            fromDirection: request.fromDirection,
            fromStopId: request.fromStopId,
            stepFree,
            outages,
            alerts: alertsData?.alerts ?? [],
            stat: transitData.subway?.stat,
            stopIds,
            approachCoords,
            approachSource,
            fullWalkDistanceM,
            approachLabel: request.approachLabel,
            arrivalTimesSec: arrivalTimes,
            nowSec,
            exploring: cameraMode !== "follow",
          })
        : null,
    [
      schematic,
      legacyRoutes,
      mode,
      explicitEntranceId,
      entranceId,
      effectiveGeo,
      targetRoute,
      direction,
      request.targetStopId,
      request.fromRoute,
      request.fromDirection,
      request.fromStopId,
      stepFree,
      outages,
      alertsData?.alerts,
      transitData.subway?.stat,
      stopIds,
      approachCoords,
      approachSource,
      fullWalkDistanceM,
      request.approachLabel,
      arrivalTimes,
      nowSec,
      cameraMode,
    ],
  );

  const graphResult = journeyPlan?.graphResult ?? null;
  const entranceLabel = journeyPlan?.entranceLabel;
  const activeRoute: NormalizedRoute | null = journeyPlan?.route ?? null;
  const dist = journeyPlan?.streetDistanceM ?? 0;

  useEffect(() => {
    if (!map || !schematic) return;
    const ctrl = mountSchematicOnMap(map, schematic, {
      isCompact,
      initialRoute: activeRoute,
      approachLabel: request.approachLabel,
      labelsEl: labelsRef.current,
      onProgress: (p, done) => {
        setProgress(p);
        if (done) setPlaying(false);
      },
      onCameraModeChange: setCameraMode,
      onNorthChange: setNorthUp,
      onManualChange: setManual,
      onWebglError: () => setFailed(true),
    });
    ctrlRef.current = ctrl;
    setNorthUp(true);
    return () => {
      ctrl.dispose();
      ctrlRef.current = null;
    };
    // Mount once per live map, loaded station, and viewport class; route changes update via ctrl.setRoute
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, schematic, isCompact, request.approachLabel]);

  const activeRouteRef = useRef(activeRoute);
  activeRouteRef.current = activeRoute;
  const routeKey = activeRoute
    ? `${activeRoute.id}|${activeRoute.points.length}|${activeRoute.points[0]?.x.toFixed(1)},${activeRoute.points[0]?.y.toFixed(1)}|${activeRoute.points[activeRoute.points.length - 1]?.x.toFixed(1)},${activeRoute.points[activeRoute.points.length - 1]?.y.toFixed(1)}`
    : "";
  useEffect(() => {
    ctrlRef.current?.setRoute(activeRouteRef.current);
    setProgress(0);
  }, [routeKey]);

  useEffect(() => {
    if (!request.autoPlay || !activeRoute || autoPlayedRef.current || !ctrlRef.current) return;
    if (shouldFetchWalk && walkQuery.fetchStatus === "fetching") return;
    autoPlayedRef.current = true;
    ctrlRef.current.setCameraMode("follow");
    setCameraMode("follow");
    setPlaying(true);
  }, [request.autoPlay, activeRoute, map, shouldFetchWalk, walkQuery.fetchStatus]);

  useEffect(() => {
    ctrlRef.current?.setPlaying(playing);
  }, [playing, map, schematic, isCompact]);

  const setView = (next: SchematicCameraMode) => {
    ctrlRef.current?.setCameraMode(next);
    setCameraMode(next);
    setManual(false);
    if (next !== "follow") {
      setPlaying(false);
      setSheetLevel(0);
    }
  };

  const seek = (value: number) => {
    const clamped = Math.max(0, Math.min(1, value));
    ctrlRef.current?.setProgress(clamped);
    setProgress(clamped);
    setPlaying(false);
  };

  const toggleStepFree = () => {
    const next = !stepFree;
    setStepFree(next);
    if (schematic && hasGraph) {
      const explicit = !next && request.entranceId ? entrances.find((e) => e.id === request.entranceId) : null;
      const near = effectiveGeo ? nearestEntrance(schematic, effectiveGeo, { stepFree: next }) : null;
      const fallback = next
        ? entrances.find((e) => e.accessibility === "elevator" || e.accessibility === "ramp") ?? entrances[0]
        : entrances[0];
      setEntranceId(explicit ? explicit.id : near?.id ?? fallback?.id ?? "");
    }
  };

  const pickLine = (line: string) => {
    setTargetRoute(line);
    setCameraMode("follow");
    setManual(false);
    setPlaying(false);
    setProgress(0);
  };

  const rider = activeRoute ? sampleRouteAt(activeRoute, progress) : null;
  const step = rider?.step ?? 0;
  const steps = activeRoute?.steps ?? [];
  const done = progress >= 1;
  const exploring = cameraMode !== "follow";
  const [translation, setTranslation] = useState<{ lang: typeof appLang; lines: Map<string, string> }>();
  const translated = translation?.lang === appLang ? translation.lines : undefined;
  useEffect(() => {
    setTranslation(undefined);
    if (!activeRoute || appLang === "en") return;
    const controller = new AbortController();
    const { signal } = controller;
    void import("@/lib/i18n/translateLines")
      .then(({ translateLines }) => translateLines(activeRoute.points.map((point) => point.label), appLang, signal))
      .catch(() => new Map<string, string>())
      .then((lines) => { if (!signal.aborted) setTranslation({ lang: appLang, lines }); });
    return () => controller.abort();
  }, [activeRoute, appLang]);
  const localize = (label: string) => translated?.get(label.trim()) ?? label;
  const line = rider && playing && !exploring && voiceOn && (appLang === "en" || translated)
    ? localize(rider.stepLabel)
    : undefined;
  const speechKey = line ? `${activeRoute?.id}|${step}|${appLang}|${line}` : null;
  useEffect(() => {
    if (line) return say(line, appLang, () => undefined, true);
  }, [speechKey, line, appLang]);

  const sortedLevels = useMemo(
    () => [...(schematic?.levels ?? [])].sort((a, b) => b.depth_m - a.depth_m),
    [schematic],
  );
  const routeLevels = useMemo(
    () => new Set((activeRoute?.points ?? []).map((p) => p.level)),
    [activeRoute],
  );

  const lockedByTrip = Boolean(request.targetRoute && !request.showStationPicker);
  const platformDir = journeyPlan?.platformDir;
  const dirLabel = mode === "exit" ? "To street" : mode === "transfer" ? "Transfer" : platformDir === "N" ? "Uptown" : platformDir === "S" ? "Downtown" : "";
  const waitInfo = journeyPlan?.waitInfo ?? null;
  const shortNotice = journeyPlan?.shortNotice ?? null;
  const fullNotice = journeyPlan?.fullNotice ?? null;
  const platformTag = journeyPlan?.platformTag ?? null;

  useEffect(() => {
    ctrlRef.current?.setPlatformNoticeTag(platformTag);
  }, [platformTag, map, schematic, isCompact]);

  const activeFloorTitle = useMemo(() => {
    if (!rider?.level || !schematic) return "";
    const lv = schematic.levels.find((l) => l.id === rider.level);
    if (!lv) return "";
    const n = lv.name ?? "";
    if (/airtrain/i.test(n)) return "AirTrain";
    if (/departures|check-in/i.test(n)) return "Departures";
    if (/security/i.test(n)) return "Security";
    if (/arrivals/i.test(n)) return "Arrivals";
    if (/baggage/i.test(n)) return "Baggage";
    if (/skybridge/i.test(n)) return "Skybridge";
    if (/concourse/i.test(n)) return /gates/i.test(n) ? "Concourse" : "Mezzanine";
    if (Math.abs(lv.depth_m) <= 0.5) return "Street";
    if (/mezzanine/i.test(n)) return "Mezzanine";
    if (/overpass/i.test(n)) return "Overpass";
    if (/fare control/i.test(n)) return "Fare gate";
    if (/transfer/i.test(n)) return "Transfer";
    if (/landing/i.test(n)) return "Landing";
    if (/platform/i.test(n)) return "Platform";
    return n.split(/[·,(]/)[0]?.trim() ?? "";
  }, [rider?.level, schematic]);

  const togglePlayback = () => {
    if (!playing || done) unlockAudio();
    if (done) {
      setCameraMode("follow");
      setManual(false);
      setProgress(0);
      setPlaying(true);
      ctrlRef.current?.replay();
      return;
    }
    setPlaying((p) => !p);
  };

  const announcedDoneRef = useRef<string | null>(null);
  useEffect(() => {
    if (!done) {
      announcedDoneRef.current = null;
      return;
    }
    if (!voiceOn || exploring || !waitInfo || !activeRoute) return;
    const key = `${activeRoute.id}|${waitInfo.shortWait}`;
    if (announcedDoneRef.current === key) return;
    announcedDoneRef.current = key;
    return say(waitInfo.arrivalSpeech, appLang, () => undefined, true);
  }, [done, voiceOn, exploring, waitInfo, activeRoute, appLang]);
  const navBtn = "inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-full px-2.5 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500]";

  const secondaryControls = (
    <div className="space-y-2 text-white">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          {lockedByTrip || mode !== "board" || lineChips.length <= 1 ? (
            <>
              {activeLine ? (
                <span
                  style={{ backgroundColor: ROUTE_COLORS[activeLine] ?? "#475569", color: DARK_TEXT_LINES.has(activeLine) ? "#000" : "#fff" }}
                  className="grid h-7 min-w-7 place-items-center rounded-full px-1.5 text-xs font-bold"
                >
                  {activeLine}
                </span>
              ) : null}
              <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-neutral-100">
                {exploring ? "All floors" : dirLabel || "Route"}
              </span>
            </>
          ) : (
            lineChips.map((l) => {
              const selected = activeLine === l;
              return (
                <button
                  key={l}
                  type="button"
                  aria-label={`${l} train`}
                  aria-pressed={selected}
                  onClick={() => pickLine(l)}
                  style={{ backgroundColor: ROUTE_COLORS[l] ?? "#475569", color: DARK_TEXT_LINES.has(l) ? "#000" : "#fff" }}
                  className={`grid h-7 min-w-7 shrink-0 place-items-center rounded-full px-1.5 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500] ${
                    selected ? "ring-2 ring-[#F7B500] ring-offset-2 ring-offset-[#0B0B0B]" : "opacity-65 hover:opacity-100"
                  }`}
                >
                  {l}
                </button>
              );
            })
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {graphResult ? (
            <span className={`text-[11px] font-semibold tabular-nums text-neutral-300 ${mode === "transfer" ? "max-[420px]:hidden" : ""}`}>
              ~{Math.round(graphResult.distanceM)} m
            </span>
          ) : null}
          {!exploring ? (
            <button
              type="button"
              data-testid="follow-cam-toggle"
              aria-label="Follow camera"
              aria-pressed={!northUp}
              title={northUp ? "Switch to Follow camera" : "Switch to North-up camera"}
              onClick={() => {
                const next = !northUp;
                setNorthUp(next);
                ctrlRef.current?.setNorth(next);
              }}
              className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500] ${
                !northUp
                  ? "border-[#F7B500] bg-[#F7B500] text-[#0B0B0B]"
                  : "border-[#303030] bg-[#1a1a1a] text-neutral-200 hover:bg-[#262626]"
              }`}
            >
              <Compass size={16} aria-hidden />
            </button>
          ) : null}
          {hasGraph ? (
            stationHasElevator ? (
              <button
                type="button"
                aria-label="Step-free route"
                aria-pressed={stepFree}
                onClick={toggleStepFree}
                className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500] ${
                  stepFree
                    ? "border-[#006B3F] bg-[#006B3F] text-white"
                    : "border-[#303030] bg-[#1a1a1a] text-neutral-200 hover:bg-[#262626]"
                }`}
              >
                <Accessibility size={18} aria-hidden />
              </button>
            ) : (
              <span
                data-testid="no-elevator-badge"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 text-[11px] font-semibold text-amber-200"
              >
                No elevator
              </span>
            )
          ) : null}
        </div>
      </div>

      {!exploring && mode === "board" && entranceLabel ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-neutral-300">
          <span data-testid="active-entrance" className="min-w-0 truncate">
            From {entranceLabel}
            {effectiveGeo ? " (nearest)" : ""}
          </span>
          {dist >= 30 && dist <= 3000 ? (
            <span>(~{Math.max(1, Math.round((dist * 1.25) / 80))} min walk)</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  const stepSummaryInner = (
    <>
      <h2 className="truncate text-sm font-bold leading-snug text-white">
        {exploring ? "Drag to orbit · pinch to zoom" : rider ? localize(rider.stepLabel) : schematic?.station ?? ""}
      </h2>
      {!exploring && waitInfo ? (
        <p data-testid="schematic-platform-wait" className="truncate text-[11px] font-semibold text-[#F7B500]">
          {activeFloorTitle ? `${activeFloorTitle} · ` : ""}
          {done ? `Arrived · ${waitInfo.shortWait}` : isCompact ? waitInfo.compactSummary : waitInfo.summary}
        </p>
      ) : (
        <p className="truncate text-[11px] text-neutral-300">
          {exploring
            ? "Simulation paused"
            : done
              ? `${activeFloorTitle ? `${activeFloorTitle} · ` : ""}Arrived`
              : `${activeFloorTitle ? `${activeFloorTitle} · ` : ""}${graphResult?.stepFree ? "Step-free · " : ""}Step ${step + 1} of ${Math.max(1, steps.length - 1)}`}
        </p>
      )}
    </>
  );

  const phoneWalkBadge = !exploring && mode !== "exit" && activeLine ? (
    <span
      data-testid="active-line-badge"
      aria-label={`${activeLine} train${stepFree ? ", step-free" : ""}`}
      style={{ backgroundColor: ROUTE_COLORS[activeLine] ?? "#475569", color: DARK_TEXT_LINES.has(activeLine) ? "#000" : "#fff" }}
      className="relative grid h-7 min-w-7 shrink-0 place-items-center rounded-full px-1.5 text-xs font-extrabold shadow"
    >
      {activeLine}
      {stepFree ? (
        <span
          data-testid="active-stepfree-badge"
          className="absolute -bottom-1 -right-1 grid h-4 w-4 place-items-center rounded-full border border-[#0B0B0B] bg-[#006B3F] text-white"
        >
          <Accessibility size={10} aria-hidden />
        </span>
      ) : null}
    </span>
  ) : !exploring && stepFree ? (
    <span
      data-testid="active-stepfree-badge"
      aria-label="Step-free route"
      className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#006B3F] text-white shadow"
    >
      <Accessibility size={15} aria-hidden />
    </span>
  ) : null;

  const compactWalkBar = (
    <div className="text-white">
      <div className="flex items-center gap-2">
        {!wide ? (
          <button
            type="button"
            onClick={() => setSheetLevel((lv) => (lv === 0 ? 1 : 0))}
            className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500]"
          >
            {phoneWalkBadge}
            <div className="min-w-0 flex-1">{stepSummaryInner}</div>
          </button>
        ) : (
          <div role="status" aria-live="polite" className="min-w-0 flex-1">
            {stepSummaryInner}
          </div>
        )}

        {exploring ? (
          <button
            type="button"
            className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-full bg-[#F7B500] px-3 text-xs font-bold text-[#0B0B0B] hover:brightness-105"
            onClick={() => setView("follow")}
          >
            Back to route
          </button>
        ) : rider ? (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label="Previous step"
              disabled={!step}
              onClick={() => seek(steps[step - 1].progress)}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#303030] bg-[#1a1a1a] text-white hover:bg-[#262626] disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500]"
            >
              <SkipBack size={14} />
            </button>
            <button
              type="button"
              aria-label={done ? "Replay" : playing ? "Pause" : progress ? "Resume" : "Simulate"}
              onClick={togglePlayback}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#F7B500] text-[#0B0B0B] shadow hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500]"
            >
              {done ? <RotateCcw size={15} /> : playing ? <Pause size={15} /> : <Play size={15} />}
            </button>
            <button
              type="button"
              aria-label="Next step"
              disabled={done || !steps[step + 1]}
              onClick={() => seek(steps[step + 1].progress)}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#303030] bg-[#1a1a1a] text-white hover:bg-[#262626] disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500]"
            >
              <SkipForward size={14} />
            </button>
          </div>
        ) : null}
      </div>

      {!exploring && rider ? (
        <input
          type="range"
          min={0}
          max={1000}
          value={Math.round(progress * 1000)}
          aria-label="Preview progress"
          className="mt-1 block h-6 w-full accent-[#F7B500]"
          onChange={(e) => seek(Number(e.target.value) / 1000)}
        />
      ) : null}
    </div>
  );

  const desktopCardContent = (
    <div className="space-y-2.5 text-white">
      {secondaryControls}
      <div className="border-t border-white/10 pt-2.5">{compactWalkBar}</div>
    </div>
  );

  const mobileDrawerDetails = (
    <div className="pull-sheet-body mt-2 space-y-2 border-t border-white/10 pt-2">
      {secondaryControls}
    </div>
  );

  return (
    <>
      <div ref={labelsRef} aria-hidden className="pointer-events-none fixed inset-0 z-20 overflow-hidden" />

      {bannerUp ? (
        <nav
          ref={bannerRef}
          data-map-cover
          data-testid="schematic-banner"
          aria-label="3D station navigation"
          className="task-panel task-top flex items-center gap-1.5 px-2 py-1.5"
        >
          <button type="button" aria-label="Back to map" className={navBtn} onClick={onClose}>
            <ArrowLeft size={16} />
            <span className="max-[374px]:sr-only">Map</span>
          </button>
          {stations && stations.length > 1 && onSelectStation ? (
            <select
              aria-label="Station"
              value={request.schematicId}
              onChange={(e) => onSelectStation(e.target.value)}
              className="h-9 min-w-0 flex-1 truncate rounded-lg bg-transparent px-1 text-center text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-[#F7B500]"
            >
              {stations.map((s) => (
                <option key={s.id} value={s.id} className="bg-[#0B0B0B] text-white">
                  {s.station}{s.hasElevated ? " (Elev.)" : ""}
                </option>
              ))}
            </select>
          ) : (
            <span className="min-w-0 flex-1 truncate text-center text-xs font-bold text-white">
              {schematic?.station ?? (failed ? "Station unavailable" : "Loading station…")}
            </span>
          )}
          <button
            type="button"
            className={exploring
              ? "inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-full bg-[#F7B500] px-2.5 text-xs font-bold text-[#0B0B0B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500]"
              : navBtn}
            disabled={!schematic || failed}
            aria-pressed={exploring}
            onClick={() => setView(exploring ? "follow" : "north")}
          >
            <Layers size={15} />
            {exploring ? "Route" : "Explore"}
          </button>
        </nav>
      ) : null}

      {schematic && !failed && shortNotice ? (
        <div
          className="pointer-events-auto fixed left-3 z-30 max-w-[calc(100vw-88px)] sm:max-w-[420px]"
          style={{
            top: "calc(env(safe-area-inset-top) + var(--topbar-h, 0px) + var(--task-top-h, 58px) + 4px)",
          }}
        >
          <button
            type="button"
            data-testid="schematic-mta-notice"
            data-map-cover
            aria-expanded={noticeExpanded}
            onClick={() => setNoticeExpanded((v) => !v)}
            className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full border border-amber-400/55 bg-[#241a04]/95 px-2.5 py-1 text-[11px] font-bold text-amber-100 shadow-lg backdrop-blur hover:bg-[#332506] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500]"
          >
            <AlertTriangle size={13} className="shrink-0 text-amber-300" aria-hidden />
            <span className="truncate">{shortNotice}</span>
          </button>
          {noticeExpanded && fullNotice ? (
            <div
              data-testid="schematic-mta-notice-detail"
              data-map-cover
              role="status"
              className="mt-1.5 flex items-start gap-2 rounded-xl border border-amber-400/50 bg-[#1a1304]/95 px-2.5 py-2 text-xs leading-snug text-amber-100 shadow-2xl backdrop-blur"
            >
              <span className="min-w-0 flex-1">{fullNotice}</span>
              <button
                type="button"
                aria-label="Close service notice"
                onClick={() => setNoticeExpanded(false)}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold text-amber-200 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500]"
              >
                ×
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {schematic && !failed ? (
        <div
          className="pointer-events-auto fixed right-4 z-30 flex flex-col items-end gap-1.5"
          style={{
            top: "calc(var(--map-chrome-bottom, 128px) + 10px)",
          }}
        >
          {exploring ? (
            <button
              type="button"
              className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-xl border border-[#262626] bg-[#0B0B0B]/95 px-2.5 text-[11px] font-semibold text-white shadow-lg backdrop-blur hover:bg-[#1a1a1a] sm:min-h-9"
              aria-pressed={expanded}
              onClick={() => {
                const next = !expanded;
                ctrlRef.current?.setExpanded(next);
                setExpanded(next);
              }}
            >
              {expanded ? "True depth" : "Spread 2.6×"}
            </button>
          ) : null}

          {manual && !exploring ? (
            <button
              type="button"
              className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-xl bg-[#F7B500] px-2.5 text-[11px] font-bold text-[#0B0B0B] shadow-lg sm:min-h-9"
              onClick={() => setView("follow")}
            >
              Recenter
            </button>
          ) : null}

          {isCompact && !exploring && sheetLevel === 0 ? (
            <StationMiniMap compact schematic={schematic} route={activeRoute} rider={rider} />
          ) : null}

          {exploring && sortedLevels.length > 1 ? (
            <div
              aria-label="Station levels"
              data-map-cover
              style={{
                maxHeight: isCompact
                  ? `max(0px, calc(100dvh - var(--map-chrome-bottom, 128px) - var(--chat-bar-h, 96px) - var(--pull-sheet-h, 240px) - ${exploring ? 78 : manual ? 72 : 34}px))`
                  : "min(44vh, max(0px, calc(100dvh - var(--map-chrome-bottom, 128px) - var(--chat-bar-h, 96px) - 108px)))",
              }}
              className="flex min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain rounded-2xl border border-[#262626] bg-[#0B0B0B]/95 p-1 shadow-lg backdrop-blur"
            >
              {sortedLevels.map((lv) => {
                const active = rider?.level === lv.id;
                const onRoute = routeLevels.has(lv.id);
                return (
                  <button
                    key={lv.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setPlaying(false);
                      setCameraMode("north");
                      ctrlRef.current?.focusLevel(lv.id);
                    }}
                    className={`relative flex h-6 min-w-10 shrink-0 items-center justify-center rounded-lg px-2 text-[11px] font-bold transition sm:h-7 ${
                      active ? "bg-[#F7B500] text-[#0B0B0B]" : "text-neutral-200 hover:bg-white/10"
                    }`}
                  >
                    {lv.id}
                    {onRoute && !active ? (
                      <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#F7B500]" aria-hidden />
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {schematic && !failed ? (
        <div className="corner-mini pointer-events-none fixed z-[15] hidden sm:block">
          <StationMiniMap schematic={schematic} route={activeRoute} rider={rider} />
        </div>
      ) : null}

      {failed ? (
        <div role="status" className="task-panel fixed inset-x-4 top-1/2 z-40 mx-auto max-w-sm -translate-y-1/2 text-center text-sm font-medium text-white shadow">
          Couldn’t load this 3D station blueprint.
        </div>
      ) : schematic ? (
        wide && !leftSlot ? (
          <aside
            data-map-cover
            data-testid="station-schematic-sheet"
            aria-label="Station route controls"
            className="task-panel fixed bottom-3 left-3 z-40 w-80"
          >
            {desktopCardContent}
          </aside>
        ) : (
          <PullSheet
            level={sheetLevel}
            onLevel={setSheetLevel}
            testId="station-schematic-sheet"
            label="Station route controls"
            header={wide ? desktopCardContent : compactWalkBar}
            onClose={onClose}
            ownBack
          >
            {wide ? null : mobileDrawerDetails}
          </PullSheet>
        )
      ) : null}
    </>
  );
}
