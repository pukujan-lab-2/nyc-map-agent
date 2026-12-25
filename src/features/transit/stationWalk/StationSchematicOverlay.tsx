/**
 * Shared interactive 3D station cutaway simulator rendered natively inside the live
 * MapLibre NYC map (using `mountSchematicOnMap`), keeping only the essentials:
 * active train line chips (or trip line), one accessibility (♿) toggle that auto-routes
 * through the nearest elevator entrance, the current step, and playback controls.
 */
import "@/components/task-screens.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Accessibility, AlertTriangle, ArrowLeft, Layers, Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { PullSheet } from "@/components/PullSheet";
import type { SheetLevel } from "@/components/sheetSwipe";
import { useSharedLocation } from "@/lib/geo/sharedLocation";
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
import {
  computeStationRoute,
  isRouteBlockedByOutage,
  listEntrances,
  listPlatforms,
  nearestEntrance,
  type StationRouteQuery,
} from "@/lib/map/three/stationGraphRouter";
import { StationMiniMap } from "./StationMiniMap";

const ROUTE_COLORS: Record<string, string> = {
  "1": "#ee352e", "2": "#ee352e", "3": "#ee352e",
  "4": "#00933c", "5": "#00933c", "6": "#00933c", "6X": "#00933c",
  "7": "#b933ad", "7X": "#b933ad",
  A: "#0039a6", C: "#0039a6", E: "#0039a6",
  B: "#ff6319", D: "#ff6319", F: "#ff6319", FX: "#ff6319", M: "#ff6319",
  G: "#6cbe45", J: "#996633", Z: "#996633", L: "#a7a9ac",
  N: "#fccc0a", Q: "#fccc0a", R: "#fccc0a", W: "#fccc0a",
  S: "#808183", GS: "#808183", FS: "#808183",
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

  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [cameraMode, setCameraMode] = useState<SchematicCameraMode>("follow");
  const [expanded, setExpanded] = useState(true);
  const [manual, setManual] = useState(false);
  const [sheetLevel, setSheetLevel] = useState<SheetLevel>(0);

  const labelsRef = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<SchematicMapController | null>(null);

  // User location fallback when no planned trip coordinates or explicit entrance were supplied.
  const shared = useSharedLocation();
  const userGeo = useMemo<[number, number] | undefined>(
    () => (shared.status === "on" && shared.coords ? [shared.coords.lon, shared.coords.lat] : undefined),
    [shared.status, shared.coords],
  );
  const effectiveGeo = request.nearGeo ?? userGeo;

  useEffect(() => {
    setEntranceId(request.entranceId ?? "");
    setTargetRoute(request.targetRoute ?? "");
    setDirection(request.direction ?? "");
    setStepFree(Boolean(request.stepFree));
    setPlaying(false);
    setProgress(0);
    setCameraMode("follow");
    setManual(false);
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
          const entrances = listEntrances(data);
          const near = effectiveGeo ? nearestEntrance(data, effectiveGeo, { stepFree: request.stepFree }) : null;
          const explicit = request.entranceId && entrances.find((e) => e.id === request.entranceId);
          setEntranceId(explicit ? explicit.id : near?.id ?? entrances[0]?.id ?? "");

          const platforms = listPlatforms(data);
          if (!request.targetRoute && platforms[0]?.routes?.[0]) setTargetRoute(platforms[0].routes[0]);
          if (!request.direction && platforms[0]?.direction) setDirection(platforms[0].direction);
        }
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [request.schematicId, request.entranceId, request.stepFree, request.targetRoute, request.direction, effectiveGeo]);

  const outages = useMemo(() => new Set(request.outOfServiceEquipment ?? []), [request.outOfServiceEquipment]);
  const hasGraph = Boolean(schematic?.graph?.nodes?.length && schematic?.graph?.edges?.length);
  const entrances = useMemo(() => (schematic && hasGraph ? listEntrances(schematic) : []), [schematic, hasGraph]);
  const platforms = useMemo(() => (schematic && hasGraph ? listPlatforms(schematic) : []), [schematic, hasGraph]);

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

  const routeQuery: StationRouteQuery = useMemo(
    () => ({
      mode,
      entranceId: entranceId || undefined,
      nearGeo: entranceId ? undefined : effectiveGeo,
      targetRoute: mode === "exit" ? undefined : targetRoute || undefined,
      direction: mode === "exit" ? undefined : (direction || undefined),
      targetStopId: mode === "exit" ? undefined : request.targetStopId,
      fromRoute: mode === "board" ? undefined : (mode === "exit" ? targetRoute || undefined : request.fromRoute),
      fromDirection: mode === "board" ? undefined : (mode === "exit" ? (direction || undefined) : request.fromDirection),
      fromStopId: mode === "transfer" ? request.fromStopId : undefined,
      stepFree,
      outOfServiceEquipment: outages.size ? outages : undefined,
    }),
    [mode, entranceId, effectiveGeo, request.targetStopId, request.fromStopId, request.fromRoute, request.fromDirection, targetRoute, direction, stepFree, outages],
  );

  const graphResult = useMemo(
    () => (schematic && hasGraph ? computeStationRoute(schematic, routeQuery) : null),
    [schematic, hasGraph, routeQuery],
  );

  const blockedByOutage = useMemo(
    () => (schematic && hasGraph && !graphResult ? isRouteBlockedByOutage(schematic, routeQuery) : false),
    [schematic, hasGraph, graphResult, routeQuery],
  );

  const activeRoute: NormalizedRoute | null = hasGraph
    ? (graphResult?.route ?? null)
    : (legacyRoutes[0] ?? null);

  useEffect(() => {
    if (!map || !schematic) return;
    const ctrl = mountSchematicOnMap(map, schematic, {
      isCompact,
      initialRoute: activeRoute,
      labelsEl: labelsRef.current,
      onProgress: (p, done) => {
        setProgress(p);
        if (done) setPlaying(false);
      },
      onCameraModeChange: setCameraMode,
      onNorthChange: () => {},
      onManualChange: setManual,
      onWebglError: () => setFailed(true),
    });
    ctrlRef.current = ctrl;
    return () => {
      ctrl.dispose();
      ctrlRef.current = null;
    };
    // Mount once per live map, loaded station, and viewport class; route changes update via ctrl.setRoute
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, schematic, isCompact]);

  useEffect(() => {
    ctrlRef.current?.setRoute(activeRoute);
    setProgress(0);
  }, [activeRoute]);

  useEffect(() => {
    ctrlRef.current?.setPlaying(playing);
  }, [playing]);

  const setView = (next: SchematicCameraMode) => {
    ctrlRef.current?.setCameraMode(next);
    setCameraMode(next);
    setManual(false);
    if (next !== "follow") setPlaying(false);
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
    // Clear any stair-only entrance so routing auto-selects the nearest elevator entrance.
    if (next && schematic && hasGraph) {
      const near = effectiveGeo
        ? nearestEntrance(schematic, effectiveGeo, { stepFree: true })
        : entrances.find((e) => e.accessibility === "elevator" || e.accessibility === "ramp") ?? null;
      setEntranceId(near?.id ?? "");
    } else if (!next && request.entranceId) {
      setEntranceId(request.entranceId);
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
  const sortedLevels = useMemo(
    () => [...(schematic?.levels ?? [])].sort((a, b) => b.depth_m - a.depth_m),
    [schematic],
  );
  const routeLevels = useMemo(
    () => new Set((activeRoute?.points ?? []).map((p) => p.level)),
    [activeRoute],
  );

  const lockedByTrip = Boolean(request.targetRoute && !request.showStationPicker);
  const activeLine = (targetRoute || "").replace(/X$/, "");
  const dirLabel = mode === "exit" ? "To street" : mode === "transfer" ? "Transfer" : direction === "N" ? "Uptown" : direction === "S" ? "Downtown" : "";
  const activeEntranceName = entrances.find((e) => e.id === entranceId)?.name;

  const navBtn = "inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-full px-2.5 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500]";
  const ctrlBtn = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-[#262626] bg-[#1a1a1a] px-2.5 text-xs font-semibold text-white hover:bg-[#262626] disabled:opacity-40";

  const cardContent = (
    <div className="space-y-2.5 text-white">
      {/* Row 1: active line / compact 1-tap line picker + single accessibility toggle */}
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
              <span className="truncate text-xs font-semibold text-neutral-100">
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
            <span className="text-[11px] font-semibold tabular-nums text-neutral-300">
              ~{Math.round(graphResult.distanceM)} m
            </span>
          ) : null}
          {hasGraph ? (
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
          ) : null}
        </div>
      </div>

      {/* Row 2: current step or outage notice */}
      {blockedByOutage ? (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-400/50 bg-amber-500/15 p-2.5 text-xs text-amber-100">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span>An elevator outage blocks this step-free path. Tap the accessibility button to preview stairs.</span>
        </div>
      ) : rider ? (
        <div role="status" aria-live="polite">
          <h2 className="text-sm font-bold leading-snug text-white">
            {exploring ? "Drag to orbit · pinch to zoom" : rider.stepLabel}
          </h2>
          <p className="truncate text-[11px] text-neutral-300">
            {exploring
              ? "Simulation paused"
              : done
                ? "Arrived"
                : `${graphResult?.stepFree ? "Step-free · " : ""}Step ${step + 1} of ${Math.max(1, steps.length - 1)}${activeEntranceName && mode === "board" ? ` · ${activeEntranceName}` : ""}`}
          </p>
        </div>
      ) : null}

      {/* Row 3: single playback bar */}
      {exploring ? (
        <button
          type="button"
          className="flex min-h-10 w-full items-center justify-center rounded-xl bg-[#F7B500] text-xs font-bold text-[#0B0B0B] hover:brightness-105"
          onClick={() => setView("follow")}
        >
          Back to route
        </button>
      ) : rider ? (
        <>
          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(progress * 1000)}
            aria-label="Preview progress"
            className="block h-6 w-full accent-[#F7B500]"
            onChange={(e) => seek(Number(e.target.value) / 1000)}
          />
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Previous step" disabled={!step} className={ctrlBtn} onClick={() => seek(steps[step - 1].progress)}>
              <SkipBack size={16} />
            </button>
            <button
              type="button"
              className="flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#F7B500] px-3 text-xs font-bold text-[#0B0B0B] hover:brightness-105"
              onClick={() => {
                if (done) {
                  setCameraMode("follow");
                  setManual(false);
                  setProgress(0);
                  setPlaying(true);
                  ctrlRef.current?.replay();
                  return;
                }
                setPlaying((p) => !p);
              }}
            >
              {done ? <RotateCcw size={15} /> : playing ? <Pause size={15} /> : <Play size={15} />}
              {done ? "Replay" : playing ? "Pause" : progress ? "Resume" : "Simulate"}
            </button>
            <button type="button" aria-label="Next step" disabled={done || !steps[step + 1]} className={ctrlBtn} onClick={() => seek(steps[step + 1].progress)}>
              <SkipForward size={16} />
            </button>
          </div>
        </>
      ) : null}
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

      {schematic && !failed ? (
        <div
          className="pointer-events-auto fixed right-4 z-30 flex flex-col items-end gap-1.5"
          style={{
            top: "calc(var(--map-chrome-bottom, 128px) + 10px)",
            maxHeight: "max(0px, calc(100dvh - var(--map-chrome-bottom, 128px) - var(--chat-bar-h, 96px) - var(--pull-sheet-h, 200px) - 22px))",
          }}
        >
          {exploring ? (
            <button
              type="button"
              className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-xl border border-[#262626] bg-[#0B0B0B]/95 px-2.5 text-[11px] font-semibold text-white shadow-lg backdrop-blur hover:bg-[#1a1a1a]"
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
              className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-xl bg-[#F7B500] px-2.5 text-[11px] font-bold text-[#0B0B0B] shadow-lg"
              onClick={() => setView("follow")}
            >
              Recenter
            </button>
          ) : null}

          {sortedLevels.length > 1 ? (
            <div
              aria-label="Station levels"
              data-map-cover
              className="flex min-h-0 flex-col gap-1 overflow-y-auto rounded-2xl border border-[#262626] bg-[#0B0B0B]/95 p-1 shadow-lg backdrop-blur sm:max-h-[44vh]"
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
        <div className="corner-mini pointer-events-none fixed z-30">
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
            {cardContent}
          </aside>
        ) : (
          <PullSheet
            level={sheetLevel}
            onLevel={setSheetLevel}
            testId="station-schematic-sheet"
            label="Station route controls"
            header={cardContent}
            onClose={onClose}
            ownBack
          />
        )
      ) : null}
    </>
  );
}
