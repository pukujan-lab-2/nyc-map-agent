/**
 * Shared interactive 3D station cutaway simulator (used both as the lazy overlay
 * from a station card / planned trip step AND as the full `/station-map` page).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Accessibility, AlertTriangle, ArrowLeft, Compass, Layers, Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import { PullSheet } from "@/components/PullSheet";
import type { SheetLevel } from "@/components/sheetSwipe";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { loadSchematic, type SchematicIndexEntry } from "@/lib/map/schematicRegistry";
import type { StationSchematicOpen } from "@/lib/map/schematicStore";
import { mountSchematicCanvas, type SchematicCameraMode, type SchematicCanvasController } from "@/lib/map/three/schematicCanvas";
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
  type StationRouteMode,
  type StationRouteQuery,
} from "@/lib/map/three/stationGraphRouter";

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
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const isCompact = !useMediaQuery("(min-width: 640px)");

  const [schematic, setSchematic] = useState<StationSchematic | null>(null);
  const [failed, setFailed] = useState(false);

  const [mode, setMode] = useState<StationRouteMode>(request.mode ?? "board");
  const [entranceId, setEntranceId] = useState<string>(request.entranceId ?? "");
  const [targetRoute, setTargetRoute] = useState<string>(request.targetRoute ?? "");
  const [direction, setDirection] = useState<"N" | "S" | "">(request.direction ?? "");
  const [fromRoute, setFromRoute] = useState<string>(request.fromRoute ?? "");
  const [fromDirection, setFromDirection] = useState<"N" | "S" | "">(request.fromDirection ?? "");
  const [stepFree, setStepFree] = useState<boolean>(Boolean(request.stepFree));
  const [legacyRouteIdx, setLegacyRouteIdx] = useState(0);

  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [cameraMode, setCameraMode] = useState<SchematicCameraMode>("follow");
  const [north, setNorth] = useState(true);
  const [expanded, setExpanded] = useState(true);
  const [manual, setManual] = useState(false);
  const [sheetLevel, setSheetLevel] = useState<SheetLevel>(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelsRef = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<SchematicCanvasController | null>(null);

  useEffect(() => {
    setMode(request.mode ?? "board");
    setEntranceId(request.entranceId ?? "");
    setTargetRoute(request.targetRoute ?? "");
    setDirection(request.direction ?? "");
    setFromRoute(request.fromRoute ?? "");
    setFromDirection(request.fromDirection ?? "");
    setStepFree(Boolean(request.stepFree));
    setLegacyRouteIdx(0);
    setPlaying(false);
    setProgress(0);
    setCameraMode("follow");
    setManual(false);
  }, [request.schematicId, request.entranceId, request.mode, request.targetRoute, request.direction]);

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
          const near = request.nearGeo ? nearestEntrance(data, request.nearGeo, { stepFree: request.stepFree }) : null;
          const explicit = request.entranceId && entrances.find((e) => e.id === request.entranceId);
          setEntranceId(explicit ? explicit.id : near?.id ?? entrances[0]?.id ?? "");

          const platforms = listPlatforms(data);
          if (!request.targetRoute && platforms[0]?.routes?.[0]) setTargetRoute(platforms[0].routes[0]);
          if (!request.direction && platforms[0]?.direction) setDirection(platforms[0].direction);
          if (request.mode === "transfer" && !request.fromRoute) {
            const alt = platforms.find((p) => p.routes?.[0] !== request.targetRoute) ?? platforms[0];
            if (alt?.routes?.[0]) setFromRoute(alt.routes[0]);
            if (alt?.direction) setFromDirection(alt.direction);
          }
        }
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [request.schematicId, request.nearGeo, request.entranceId, request.stepFree, request.targetRoute, request.direction, request.mode, request.fromRoute]);

  const outages = useMemo(() => new Set(request.outOfServiceEquipment ?? []), [request.outOfServiceEquipment]);
  const hasGraph = Boolean(schematic?.graph?.nodes?.length && schematic?.graph?.edges?.length);
  const entrances = useMemo(() => (schematic && hasGraph ? listEntrances(schematic) : []), [schematic, hasGraph]);
  const platforms = useMemo(() => (schematic && hasGraph ? listPlatforms(schematic) : []), [schematic, hasGraph]);

  const availableLines = useMemo(() => {
    const set = new Set<string>();
    for (const p of platforms) for (const r of p.routes ?? []) set.add(r);
    return [...set];
  }, [platforms]);

  const legacyRoutes = useMemo(() => (schematic && !hasGraph ? extractRoutes(schematic) : []), [schematic, hasGraph]);

  const routeQuery: StationRouteQuery = useMemo(
    () => ({
      mode,
      entranceId: entranceId || undefined,
      nearGeo: entranceId ? undefined : request.nearGeo,
      targetRoute: mode === "exit" ? undefined : targetRoute || undefined,
      direction: mode === "exit" ? undefined : (direction || undefined),
      targetStopId: mode === "exit" ? undefined : request.targetStopId,
      fromRoute: mode === "board" ? undefined : (mode === "exit" ? targetRoute || undefined : fromRoute || undefined),
      fromDirection: mode === "board" ? undefined : (mode === "exit" ? (direction || undefined) : (fromDirection || undefined)),
      fromStopId: mode === "transfer" ? request.fromStopId : undefined,
      stepFree,
      outOfServiceEquipment: outages.size ? outages : undefined,
    }),
    [mode, entranceId, request.nearGeo, request.targetStopId, request.fromStopId, targetRoute, direction, fromRoute, fromDirection, stepFree, outages],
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
    : (legacyRoutes[legacyRouteIdx] ?? legacyRoutes[0] ?? null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !schematic) return;
    const ctrl = mountSchematicCanvas(canvas, schematic, {
      isCompact,
      initialRoute: activeRoute,
      labelsEl: labelsRef.current,
      onProgress: (p, done) => {
        setProgress(p);
        if (done) setPlaying(false);
      },
      onCameraModeChange: setCameraMode,
      onNorthChange: setNorth,
      onManualChange: setManual,
      onWebglError: () => setFailed(true),
    });
    ctrlRef.current = ctrl;
    return () => {
      ctrl?.dispose();
      ctrlRef.current = null;
    };
    // Mount once per loaded station & viewport class; route changes update via ctrl.setRoute
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schematic, isCompact]);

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

  const rider = activeRoute ? sampleRouteAt(activeRoute, progress) : null;
  const step = rider?.step ?? 0;
  const steps = activeRoute?.steps ?? [];
  const done = progress >= 1;
  const exploring = cameraMode !== "follow";
  const levelName = schematic?.levels.find((l) => l.id === rider?.level)?.name ?? rider?.level ?? "";
  const isElevatedLevel = (schematic?.levels.find((l) => l.id === rider?.level)?.depth_m ?? 0) > 0;
  const darkSheet = !isDesktop;
  const btn = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold hover:bg-slate-100 disabled:opacity-40";
  const sheetBtn = darkSheet
    ? "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-600 bg-slate-800 px-2.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-40"
    : btn + " border border-slate-200";
  const labelCls = darkSheet ? "mb-1 block font-semibold text-slate-300" : "mb-1 block font-semibold text-slate-600";
  const selectCls = darkSheet
    ? "h-10 w-full rounded-xl border border-slate-600 bg-slate-800 px-2.5 text-xs font-medium text-white"
    : "h-10 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900";

  const controlsBody = (
    <div className={`space-y-2.5 text-xs ${darkSheet ? "text-slate-100" : "text-slate-800"}`}>
      {hasGraph ? (
        <>
          <div role="tablist" aria-label="Trip direction" className={`grid grid-cols-3 gap-1 rounded-xl p-1 ${darkSheet ? "bg-slate-800" : "bg-slate-100"}`}>
            {(["board", "exit", "transfer"] as const).map((m) => (
              <button
                key={m}
                role="tab"
                type="button"
                aria-selected={mode === m}
                onClick={() => setMode(m)}
                className={`min-h-8 rounded-lg px-2 font-semibold capitalize ${
                  mode === m
                    ? darkSheet ? "bg-white text-slate-900 shadow-sm" : "bg-white text-slate-900 shadow-sm"
                    : darkSheet ? "text-slate-300" : "text-slate-600"
                }`}
              >
                {m === "board" ? "To train" : m === "exit" ? "To street" : "Transfer"}
              </button>
            ))}
          </div>

          {mode !== "transfer" && entrances.length > 0 ? (
            <label className="block">
              <span className={labelCls}>{mode === "board" ? "Start entrance" : "Street exit"}</span>
              <select
                aria-label={mode === "board" ? "Entrance" : "Exit"}
                value={entranceId}
                onChange={(e) => setEntranceId(e.target.value)}
                className={selectCls}
              >
                {entrances.map((ent) => (
                  <option key={ent.id} value={ent.id}>
                    {ent.name ?? ent.id}{ent.accessibility === "elevator" ? " (Elevator)" : ent.accessibility === "ramp" ? " (Ramp)" : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {mode === "transfer" ? (
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className={labelCls}>From line</span>
                <select
                  aria-label="From line"
                  value={fromRoute}
                  onChange={(e) => setFromRoute(e.target.value)}
                  className={selectCls}
                >
                  {availableLines.map((l) => <option key={l} value={l}>{l} train</option>)}
                </select>
              </label>
              <label className="block">
                <span className={labelCls}>To line</span>
                <select
                  aria-label="To line"
                  value={targetRoute}
                  onChange={(e) => setTargetRoute(e.target.value)}
                  className={selectCls}
                >
                  {availableLines.map((l) => <option key={l} value={l}>{l} train</option>)}
                </select>
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className={labelCls}>Train line</span>
                <select
                  aria-label="Train line"
                  value={targetRoute}
                  onChange={(e) => setTargetRoute(e.target.value)}
                  className={selectCls}
                >
                  {availableLines.map((l) => <option key={l} value={l}>{l} train</option>)}
                </select>
              </label>
              <label className="block">
                <span className={labelCls}>Direction</span>
                <select
                  aria-label="Direction"
                  value={direction}
                  onChange={(e) => setDirection(e.target.value as "N" | "S" | "")}
                  className={selectCls}
                >
                  <option value="">Any direction</option>
                  <option value="N">Uptown / North</option>
                  <option value="S">Downtown / South</option>
                </select>
              </label>
            </div>
          )}

          <button
            type="button"
            aria-pressed={stepFree}
            onClick={() => setStepFree((v) => !v)}
            className={`flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border px-3 font-semibold ${
              stepFree
                ? darkSheet ? "border-emerald-400 bg-emerald-950/70 text-emerald-200" : "border-emerald-600 bg-emerald-50 text-emerald-800"
                : darkSheet ? "border-slate-600 bg-slate-800 text-slate-100" : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            <Accessibility size={15} />
            {stepFree ? "Step-free route active" : "Prefer step-free (elevators)"}
          </button>

          {blockedByOutage ? (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-amber-900">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" />
              <span>An elevator outage blocks this step-free path right now. Turn off step-free to preview stairs, or pick another entrance.</span>
            </div>
          ) : !activeRoute ? (
            <div role="status" className={`rounded-xl border p-2.5 ${darkSheet ? "border-slate-600 bg-slate-800 text-slate-200" : "border-slate-200 bg-slate-50 text-slate-600"}`}>
              No matching route for this combination. Try another direction or entrance.
            </div>
          ) : null}
        </>
      ) : legacyRoutes.length > 1 ? (
        <label className="block">
          <span className={labelCls}>Route</span>
          <select
            aria-label="Route"
            value={legacyRouteIdx}
            onChange={(e) => setLegacyRouteIdx(Number(e.target.value))}
            className={selectCls}
          >
            {legacyRoutes.map((r, i) => <option key={r.id} value={i}>{r.label}</option>)}
          </select>
        </label>
      ) : null}

      <p className={`text-[11px] ${darkSheet ? "text-slate-400" : "text-slate-500"}`}>
        {request.schematicId === "67-av" || request.schematicId === "cortlandt"
          ? "Walk-verified sequence · schematic dimensions"
          : "Drafted from architectural floor plans & MTA pathways · approximate dimensions"}
      </p>
    </div>
  );

  const playbackHead = (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          {availableLines.slice(0, 6).map((l) => (
            <span
              key={l}
              style={{ backgroundColor: ROUTE_COLORS[l] ?? "#475569", color: DARK_TEXT_LINES.has(l) ? "#000" : "#fff" }}
              className="grid h-5 min-w-5 place-items-center rounded-full px-1 text-[10px] font-bold"
            >
              {l}
            </span>
          ))}
          <span className={`truncate text-xs font-semibold ${darkSheet ? "text-slate-200" : "text-slate-600"}`}>
            {exploring ? "All floors" : `${levelName}${isElevatedLevel ? " · Elevated" : ""}`}
          </span>
        </div>
        {graphResult ? (
          <span className={`shrink-0 text-[11px] font-semibold tabular-nums ${darkSheet ? "text-slate-300" : "text-slate-600"}`}>
            ~{Math.round(graphResult.distanceM)} m{graphResult.stepFree ? " · Step-free" : ""}
          </span>
        ) : null}
      </div>

      {rider ? (
        <div role="status" aria-live="polite">
          <h2 className={`text-sm font-bold leading-snug ${darkSheet ? "text-white" : "text-slate-900"}`}>{exploring ? "Drag to orbit · pinch to zoom" : rider.stepLabel}</h2>
          <p className={`text-[11px] ${darkSheet ? "text-slate-300" : "text-slate-600"}`}>
            {exploring ? "Simulation paused" : done ? "Arrived" : `Step ${step + 1} of ${Math.max(1, steps.length - 1)}`}
          </p>
        </div>
      ) : null}

      {exploring ? (
        <button type="button" className={`flex min-h-10 w-full items-center justify-center rounded-xl text-xs font-semibold ${darkSheet ? "bg-white text-slate-900" : "bg-slate-900 text-white"}`} onClick={() => setView("follow")}>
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
            className="block h-6 w-full accent-pink-500"
            onChange={(e) => seek(Number(e.target.value) / 1000)}
          />
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Previous step" disabled={!step} className={sheetBtn} onClick={() => seek(steps[step - 1].progress)}>
              <SkipBack size={16} />
            </button>
            <button
              type="button"
              className={`flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold ${darkSheet ? "bg-white text-slate-900" : "bg-slate-900 text-white"}`}
              onClick={() => {
                if (done) seek(0);
                setPlaying((p) => !p);
              }}
            >
              {done ? <RotateCcw size={15} /> : playing ? <Pause size={15} /> : <Play size={15} />}
              {done ? "Replay" : playing ? "Pause" : progress ? "Resume" : "Simulate"}
            </button>
            <button type="button" disabled={done || !steps[step + 1]} className={sheetBtn} onClick={() => seek(steps[step + 1].progress)}>
              <SkipForward size={16} />
            </button>
          </div>
        </>
      ) : null}
    </div>
  );

  return (
    <main className="fixed inset-0 z-50 overflow-hidden bg-[#f5f4ef] text-slate-900">
      <canvas
        ref={canvasRef}
        aria-label="Schematic station preview"
        className="block h-full w-full touch-none cursor-grab active:cursor-grabbing"
      />
      <div ref={labelsRef} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden" />

      <nav
        data-map-cover
        className="absolute inset-x-2 top-2 mx-auto flex max-w-xl items-center justify-between gap-1 rounded-2xl border border-slate-200 bg-white/95 p-1 shadow-sm backdrop-blur"
      >
        <button type="button" aria-label="Back to map" className={btn} onClick={onClose}>
          <ArrowLeft size={16} />
          Map
        </button>
        {stations && stations.length > 1 && onSelectStation ? (
          <select
            aria-label="Station"
            value={request.schematicId}
            onChange={(e) => onSelectStation(e.target.value)}
            className="h-10 min-w-0 flex-1 truncate bg-transparent text-center text-xs font-bold"
          >
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.station}{s.hasElevated ? " (Elev.)" : ""}
              </option>
            ))}
          </select>
        ) : (
          <span className="min-w-0 flex-1 truncate text-center text-xs font-bold">
            {schematic?.station ?? "Loading station…"}
          </span>
        )}
        <button
          type="button"
          className={btn}
          disabled={!schematic || failed}
          aria-pressed={exploring}
          onClick={() => setView(exploring ? "follow" : "north")}
        >
          <Layers size={16} />
          {exploring ? "Route" : "Explore"}
        </button>
      </nav>

      {schematic && !failed ? (
        <div className="absolute right-2 top-[68px] flex flex-col items-end gap-1.5">
          <button
            type="button"
            className={btn + " border border-slate-200 bg-white/95 shadow-sm"}
            aria-label="North up"
            aria-pressed={exploring ? cameraMode === "north" : north}
            onClick={() => {
              if (exploring) {
                setView("north");
                return;
              }
              const next = !north;
              ctrlRef.current?.setNorth(next);
              setNorth(next);
              setView("follow");
            }}
          >
            <Compass size={16} />
            {(exploring ? cameraMode === "north" : north) ? "North" : "Follow"}
          </button>
          {exploring ? (
            <button
              type="button"
              className={btn + " border border-slate-200 bg-white/95 shadow-sm"}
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
            <button type="button" className={btn + " border border-slate-200 bg-white/95 shadow-sm"} onClick={() => setView("follow")}>
              Recenter
            </button>
          ) : null}
        </div>
      ) : null}

      {failed ? (
        <div role="status" className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white/95 p-4 text-center text-sm font-medium shadow">
          Couldn’t load this 3D station blueprint.
        </div>
      ) : !schematic ? (
        <div role="status" className="absolute inset-x-4 top-1/2 -translate-y-1/2 text-center text-sm font-medium text-slate-700">
          Loading 3D station…
        </div>
      ) : isDesktop ? (
        <aside
          data-map-cover
          aria-label="Station route controls"
          className="absolute bottom-3 left-3 max-h-[75vh] w-80 space-y-3 overflow-y-auto rounded-2xl border border-slate-200 bg-white/95 p-3.5 shadow-lg backdrop-blur"
        >
          {playbackHead}
          <hr className="border-slate-200" />
          {controlsBody}
        </aside>
      ) : (
        <PullSheet
          level={sheetLevel}
          onLevel={setSheetLevel}
          testId="station-schematic-sheet"
          label="Station route controls"
          header={playbackHead}
          onClose={onClose}
          ownBack
        >
          <div className="pull-sheet-body pt-2">{controlsBody}</div>
        </PullSheet>
      )}
    </main>
  );
}
