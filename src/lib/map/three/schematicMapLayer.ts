/**
 * Native MapLibre custom 3D layer controller for the 41 NYC 3D station cutaway blueprints.
 * Anchors each `nyc-station-schematic.v2` model directly onto the real MapLibre NYC map
 * using Mercator coordinates and `sharedRenderer(map, gl)` so streets, avenues, parks,
 * labels, live subway tracks, and native map chrome all stay visible around the station.
 */
import * as THREE from "three";
import type { CustomLayerInterface } from "maplibre-gl";
import { setCelSuppressed } from "../celActive";
import { LEGACY_LIGHT, MercatorCoordinate, sharedRenderer, type MapLibreMap } from "./core";
import {
  advanceWalk,
  buildSchematicScene,
  sampleRouteAt,
  walkCamera,
  type NormalizedRoute,
  type SampledRider,
  type StationSchematic,
} from "./schematicStation";

export const SCHEMATIC_STATION_LAYER = "schematic-station-3d";

export type SchematicCameraMode = "follow" | "north" | "free";

export type SchematicMapController = {
  setRoute: (route: NormalizedRoute | null) => void;
  setPlaying: (playing: boolean) => void;
  setProgress: (progress: number) => void;
  replay: () => void;
  focusLevel: (levelId: string | null) => void;
  setCameraMode: (mode: SchematicCameraMode) => void;
  setNorth: (north: boolean) => void;
  setExpanded: (expanded: boolean) => void;
  setPlatformNoticeTag: (tag: string | null) => void;
  dispose: () => void;
};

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

const ENTRANCE_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v15"/><path d="M3 20h18"/><path d="M12 10v6"/><path d="m9 13 3 3 3-3"/></svg>`;
const STAIRS_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19h4v-4h4v-4h4V7h4"/></svg>`;
const ESC_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18h4l8-10h4"/><path d="M13 8h7v7"/></svg>`;
const ELEV_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="m9 10 3-3 3 3"/><path d="m9 14 3 3 3-3"/></svg>`;
const ACCESS_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="4.5" r="1.8" fill="currentColor" stroke="none"/><path d="M10.5 8.5v5h5l2 4.5"/><path d="M10.5 11h4"/><path d="M14.5 15.5a4.5 4.5 0 1 1-6.2-4.1"/></svg>`;
const ARROW_UP_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m6 11 6-6 6 6"/></svg>`;
const ARROW_DOWN_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m6 13 6 6 6-6"/></svg>`;
const GATE_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="5" height="12" rx="1"/><rect x="16" y="6" width="5" height="12" rx="1"/><path d="M8 12h8"/></svg>`;

function clip(s: string, max = 42): string {
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

function zoomForSpan(spanM: number): number {
  const w = typeof window !== "undefined" ? window.innerWidth : 1280;
  const usable = w >= 640 ? Math.max(320, w - Math.min(410, Math.round(w * 0.44)) - 100) : Math.max(180, w - 96);
  const base = 19.6 + Math.log2(usable / 600) - Math.log2(Math.max(24, spanM) / 28);
  return Math.max(15.4, Math.min(20.0, base));
}

function cameraPadding() {
  const w = typeof window !== "undefined" ? window.innerWidth : 1280;
  if (w >= 640) {
    return {
      left: Math.min(410, Math.round(w * 0.44)) + 20,
      top: 80,
      right: 140,
      bottom: 76,
    };
  }
  const h = typeof window !== "undefined" ? window.innerHeight : 800;
  return { left: 20, top: 78, right: w < 360 ? 84 : 74, bottom: Math.min(220, Math.round(h * 0.30)) };
}

function routeMetrics(route: NormalizedRoute) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of route.points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const span = Math.max(28, Math.hypot(maxX - minX, maxY - minY));
  return { cx, cy, span };
}

export function mountSchematicOnMap(
  map: MapLibreMap,
  schematic: StationSchematic,
  opts: {
    isCompact: boolean;
    initialRoute: NormalizedRoute | null;
    approachLabel?: string;
    labelsEl?: HTMLDivElement | null;
    onProgress: (progress: number, done: boolean) => void;
    onCameraModeChange: (mode: SchematicCameraMode) => void;
    onNorthChange: (north: boolean) => void;
    onManualChange: (manual: boolean) => void;
    onWebglError: () => void;
    /** Passive zoom-in peek: never hijacks camera zoom/pitch/center or changes maxZoom. */
    passive?: boolean;
  },
): SchematicMapController {
  const anchor = schematic.origin ?? [-73.99057, 40.73574];
  const origin = MercatorCoordinate.fromLngLat(anchor, 0);
  const s = origin.meterInMercatorCoordinateUnits();
  const local = new THREE.Matrix4()
    .makeTranslation(origin.x, origin.y, origin.z)
    .scale(new THREE.Vector3(s, -s, s));

  const toLngLat = (x: number, y: number): [number, number] => {
    const ll = new MercatorCoordinate(origin.x + x * s, origin.y - y * s, 0).toLngLat();
    return [ll.lng, ll.lat];
  };

  const scene = new THREE.Scene();
  const built = buildSchematicScene(schematic);
  // Rotate buildSchematicScene's Y-up (X=east, Y=up, Z=-north) into MapLibre local Z-up (x=east, y=north, z=up).
  const holder = new THREE.Group();
  holder.rotation.x = Math.PI / 2;
  holder.add(built.root);
  scene.add(holder);

  const hasUnderground = schematic.levels.some((l) => l.depth_m < 0);
  let veilGeo: THREE.CircleGeometry | null = null;
  let veilMat: THREE.MeshBasicMaterial | null = null;
  let veilTex: THREE.CanvasTexture | null = null;
  let veilMesh: THREE.Mesh | null = null;
  if (hasUnderground) {
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const half = size / 2;
      const grad = ctx.createRadialGradient(half, half, half * 0.12, half, half, half);
      grad.addColorStop(0, "rgba(11,18,32,0.28)");
      grad.addColorStop(0.55, "rgba(11,18,32,0.16)");
      grad.addColorStop(1, "rgba(11,18,32,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
    veilTex = new THREE.CanvasTexture(canvas);
    veilGeo = new THREE.CircleGeometry(Math.max(36, built.bounds.radius * 1.05), 48);
    veilMat = new THREE.MeshBasicMaterial({
      map: veilTex,
      transparent: true,
      depthWrite: false,
    });
    veilMesh = new THREE.Mesh(veilGeo, veilMat);
    veilMesh.position.set(built.bounds.center[0], built.bounds.center[1], -0.15);
    veilMesh.renderOrder = -1;
    scene.add(veilMesh);
  }

  // Z-up lighting scaled for core.ts's legacy color management mode — balanced so slabs keep crisp detail on dark maps.
  const hemi = new THREE.HemisphereLight(0xf1f5f9, 0x475569, 0.58 * LEGACY_LIGHT);
  hemi.position.set(0, 0, 1);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 0.48 * LEGACY_LIGHT);
  key.position.set(45, -45, 90);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xcbd5e1, 0.18 * LEGACY_LIGHT);
  fill.position.set(-45, 45, 50);
  scene.add(fill);

  const camera = new THREE.Camera();
  let renderer: THREE.WebGLRenderer | null = null;
  let disposed = false;

  const prevMaxZoom = map.getMaxZoom();
  if (!opts.passive) map.setMaxZoom(22);

  // Dynamically toggle cutaway mode: keep real buildings and elevated viaducts visible outdoors on the
  // street approach, then hide them (including the city map's opaque "three-vehicles" elevated deck)
  // while viewing or walking inside the 3D station cutaway. Always suppress old corner entrance labels
  // for the entire schematic lifetime so they never stack behind the schematic's green entrance pills.
  const ALWAYS_HIDDEN_SCHEMATIC_LAYERS = ["transit-entrance-label", "transit-entrance-icon"];
  const alwaysHiddenSaved = new Map<string, "visible" | "none">();
  const hideAlwaysHiddenLayers = () => {
    try {
      for (const id of ALWAYS_HIDDEN_SCHEMATIC_LAYERS) {
        if (!map.getLayer(id)) continue;
        if (!alwaysHiddenSaved.has(id)) {
          const prev = (map.getLayoutProperty(id, "visibility") ?? "visible") as "visible" | "none";
          alwaysHiddenSaved.set(id, prev);
        }
        if (map.getLayoutProperty(id, "visibility") !== "none") {
          map.setLayoutProperty(id, "visibility", "none");
        }
      }
    } catch {
      // Ignore if style is mid-transition.
    }
  };
  let hiddenLayers: Array<[string, "visible" | "none"]> | null = null;
  let cutawayActive: boolean | null = null;
  const hideExtraIfMounted = (id: string) => {
    try {
      if (!map.getLayer(id) || hiddenLayers?.some(([k]) => k === id)) return;
      const prev = (map.getLayoutProperty(id, "visibility") ?? "visible") as "visible" | "none";
      if (prev === "none") return;
      (hiddenLayers ??= []).push([id, prev]);
      map.setLayoutProperty(id, "visibility", "none");
    } catch {
      // Ignore if layer is mid-transition.
    }
  };
  const isCutawayHiddenLayer = (l: { id: string; type?: string }): boolean =>
    l.type === "fill-extrusion" ||
    l.id === "three-vehicles" ||
    l.id === "transit-viaduct" ||
    l.id === "transit-pier" ||
    l.id === "transit-entrance" ||
    l.id === "transit-station-label" ||
    l.id === "storefronts-3d" ||
    (l.id.startsWith("city3d-") && !l.id.startsWith("city3d-keep-") && l.id !== "city3d-schools");
  const setCutawayMode = (active: boolean) => {
    hideAlwaysHiddenLayers();
    if (cutawayActive === active) {
      if (active) {
        try {
          for (const l of map.getStyle()?.layers ?? []) {
            if (isCutawayHiddenLayer(l)) hideExtraIfMounted(l.id);
          }
        } catch {
          // Style may not be ready yet during early teardown or reload.
        }
      }
      return;
    }
    cutawayActive = active;
    if (veilMesh) veilMesh.visible = active;
    try {
      const style = map.getStyle();
      if (active) {
        // Suppress the cartoon 3D city first so its own cleanup restores flat ground and
        // street labels before we record and hide fill-extrusion and city3d layers.
        setCelSuppressed(true);
        if (style?.layers && !hiddenLayers) {
          hiddenLayers = [];
          for (const l of style.layers) {
            if (!isCutawayHiddenLayer(l)) continue;
            const prev = (map.getLayoutProperty(l.id, "visibility") ?? "visible") as "visible" | "none";
            hiddenLayers.push([l.id, prev]);
            map.setLayoutProperty(l.id, "visibility", "none");
          }
        }
      } else {
        if (hiddenLayers) {
          for (const [id, prev] of hiddenLayers) {
            if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", prev);
          }
          hiddenLayers = null;
        }
        setCelSuppressed(false);
      }
    } catch {
      if (!active) setCelSuppressed(false);
    }
  };

  const depthOf = new Map(schematic.levels.map((l) => [l.id, l.depth_m]));
  const nodeById = new Map((schematic.graph?.nodes ?? []).map((n) => [n.id, n]));

  const wingBadges = (() => {
    const groups = new Map<string, { routes: Set<string>; xs: number[]; ys: number[]; zs: number[] }>();
    for (const n of schematic.graph?.nodes ?? []) {
      if (n.kind !== "platform") continue;
      const keyName = n.stop_id || (n.routes ?? []).join("/") || n.level;
      const g = groups.get(keyName) ?? { routes: new Set(), xs: [], ys: [], zs: [] };
      for (const r of n.routes ?? []) g.routes.add(r.replace(/X$/, ""));
      g.xs.push(n.at[0]);
      g.ys.push(n.at[1]);
      g.zs.push(depthOf.get(n.level) ?? 0);
      groups.set(keyName, g);
    }
    return [...groups.entries()].map(([id, g]) => ({
      key: `wing-${id}`,
      routes: [...g.routes].slice(0, 4),
      at: [
        g.xs.reduce((a, b) => a + b, 0) / g.xs.length,
        g.ys.reduce((a, b) => a + b, 0) / g.ys.length,
        g.zs.reduce((a, b) => a + b, 0) / g.zs.length,
      ] as [number, number, number],
    }));
  })();

  const labelLayer = opts.labelsEl ?? null;
  const tagNodes = new Map<string, HTMLDivElement>();
  const ensureTag = (keyName: string, build: () => HTMLDivElement) => {
    let el = tagNodes.get(keyName);
    if (!el && labelLayer) {
      el = build();
      el.style.position = "absolute";
      el.style.left = "0";
      el.style.top = "0";
      el.style.visibility = "hidden";
      tagNodes.set(keyName, el);
      labelLayer.appendChild(el);
    }
    return el;
  };
  const makePill = (text: string, bg: string, color = "#fff", svg?: string) => {
    const el = document.createElement("div");
    el.className = "flex items-center gap-1 whitespace-nowrap rounded-full border border-white/85 px-2 py-0.5 text-[11px] font-bold shadow-md";
    el.style.background = bg;
    el.style.color = color;
    if (svg) {
      const icon = document.createElement("span");
      icon.className = "inline-flex shrink-0 items-center gap-0.5";
      icon.innerHTML = svg;
      el.appendChild(icon);
    }
    const span = document.createElement("span");
    span.textContent = text;
    el.appendChild(span);
    return el;
  };
  const makeLinesPill = (routes: string[], suffix?: string, noticeHighlight = false) => {
    const el = document.createElement("div");
    el.className = noticeHighlight
      ? "flex items-center gap-1 whitespace-nowrap rounded-full border-[1.5px] border-[#fbbf24] bg-[#2a1f05]/95 px-2 py-0.5 text-[11px] font-bold text-[#fde68a] shadow-md"
      : "flex items-center gap-1 whitespace-nowrap rounded-full border border-white/90 bg-[#0B0B0B]/95 px-2 py-0.5 text-[11px] font-bold text-white shadow-md";
    for (const r of routes) {
      const b = document.createElement("span");
      b.className = "grid h-4 min-w-4 place-items-center rounded-full px-1 text-[9px] font-bold";
      b.style.background = ROUTE_COLORS[r] ?? "#475569";
      b.style.color = DARK_TEXT_LINES.has(r) ? "#000" : "#fff";
      b.textContent = r;
      el.appendChild(b);
    }
    if (suffix) {
      const txt = document.createElement("span");
      txt.textContent = suffix;
      el.appendChild(txt);
    }
    return el;
  };
  const makeRiderMarker = () => {
    const el = document.createElement("div");
    el.dataset.testid = "schematic-rider-marker";
    el.style.zIndex = "30";
    el.style.pointerEvents = "none";
    const inner = document.createElement("div");
    inner.className = "flex flex-col items-center gap-0.5";
    inner.style.transform = "translate(-50%, calc(-100% + 7px))";
    const pill = document.createElement("div");
    pill.dataset.riderPill = "1";
    pill.className = "whitespace-nowrap rounded-full border border-white/95 bg-[#1d4ed8] px-2 py-0.5 text-[11px] font-bold leading-tight text-white shadow-lg";
    pill.textContent = "You";
    const dot = document.createElement("div");
    dot.className = "h-3.5 w-3.5 rounded-full border-2 border-white bg-[#2563eb]";
    dot.style.boxShadow = "0 0 0 5px rgba(59,130,246,0.38)";
    inner.appendChild(pill);
    inner.appendChild(dot);
    el.appendChild(inner);
    return el;
  };
  const findGraphNode = (x: number, y: number, level: string, kind?: string) =>
    (schematic.graph?.nodes ?? []).find(
      (n) => n.level === level && (!kind || n.kind === kind) && Math.hypot(n.at[0] - x, n.at[1] - y) < 1.2,
    );

  const st = {
    playing: false,
    manual: false,
    progress: 0,
    spread: opts.passive || !opts.initialRoute ? 2.6 : 1.75,
    north: true,
    expanded: true,
    cameraMode: (opts.passive || !opts.initialRoute ? "north" : "follow") as SchematicCameraMode,
    route: opts.initialRoute,
    platformNoticeTag: null as string | null,
  };

  built.setSpread(st.spread);
  if (st.route && !opts.passive) {
    built.setRoute(st.route, st.spread);
  } else {
    opts.onCameraModeChange("north");
  }

  const updateCanvasView = (overview: boolean, level?: string) => {
    const viewName = overview ? "overview" : (level ?? "overview");
    const canvas = map.getCanvas();
    if (canvas && canvas.dataset.schematicView !== viewName) {
      canvas.dataset.schematicView = viewName;
    }
  };

  const frameRoute = (route: NormalizedRoute, animate = true) => {
    const m = routeMetrics(route);
    const target = {
      center: toLngLat(m.cx, m.cy),
      bearing: 0,
      pitch: 58,
      zoom: zoomForSpan(m.span),
      padding: cameraPadding(),
    };
    if (animate) map.easeTo({ ...target, duration: 550 });
    else map.jumpTo(target);
  };

  const frameStation = (spanFactor: number, pitch = 58, animate = true) => {
    const target = {
      center: toLngLat(built.bounds.center[0], built.bounds.center[1]),
      bearing: 0,
      pitch,
      zoom: zoomForSpan(built.bounds.radius * spanFactor),
      padding: cameraPadding(),
    };
    if (animate) map.easeTo({ ...target, duration: 550 });
    else map.jumpTo(target);
  };

  // Frame initial station or route cleanly without blocking on WebGL readiness (never in passive zoom-peek mode).
  if (!opts.passive) {
    if (st.route) frameRoute(st.route, true);
    else frameStation(2.1, 58, true);
  }

  const levelDestination = (levelId: string, z: number): string => {
    const lv = schematic.levels.find((l) => l.id === levelId);
    const name = lv?.name ?? "";
    if (z === 0 || /street/i.test(name)) return "street";
    if (/mezzanine|concourse|passage/i.test(name)) return "mezzanine";
    if (/platform/i.test(name)) return "platform";
    if (/upper/i.test(name)) return "upper level";
    if (/lower/i.test(name)) return "lower level";
    const trimmed = name.trim().toLowerCase();
    return trimmed && trimmed.length <= 18 ? trimmed : "next level";
  };

  const projVec = new THREE.Vector4();
  const renderLabels = (mvp: THREE.Matrix4, overview: boolean, spread: number, rider: SampledRider | null, streetApproach = false) => {
    if (!labelLayer) return;
    const width = labelLayer.clientWidth;
    const height = labelLayer.clientHeight;
    if (!width || !height) return;
    for (const el of tagNodes.values()) el.style.visibility = "hidden";
    const occupied: Array<{ l: number; r: number; t: number; b: number }> = [];

    // Place the live "You" marker FIRST so no station or connector sign can ever cover the rider.
    // On elevators, stairs, or escalators, swap the compact "You" pill for an animated green box.
    // Note: rider.z from sampleRouteAt() is already multiplied by spread.
    if (rider) {
      const youEl = ensureTag("rider-you", makeRiderMarker);
      if (youEl) {
        projVec.set(rider.x, rider.y, rider.z, 1).applyMatrix4(mvp);
        if (projVec.w > 0 && Math.abs(projVec.z / projVec.w) <= 1) {
          const rx = ((projVec.x / projVec.w) + 1) * (width / 2);
          const ry = (1 - (projVec.y / projVec.w)) * (height / 2);
          if (rx >= 0 && rx <= width && ry >= 0 && ry <= height) {
            const pill = youEl.querySelector<HTMLDivElement>("[data-rider-pill]");
            const activeStep = !overview && st.route ? st.route.steps[rider.step] : undefined;
            const activeConn = activeStep?.connector;
            if (pill) {
              if (activeConn && activeStep && st.route) {
                const startPt = st.route.points[activeStep.start];
                const endPt = st.route.points[activeStep.end];
                const goingUp = endPt.z > startPt.z;
                const dirWord = goingUp ? "up" : "down";
                const dest = levelDestination(endPt.level, endPt.z);
                const kindWord = activeConn.kind === "elevator" ? "elevator" : activeConn.kind === "escalator" ? "escalator" : "stairs";
                const badgeKey = `${activeConn.kind}:${dirWord}:${dest}`;
                if (youEl.dataset.badgeKey !== badgeKey) {
                  youEl.dataset.badgeKey = badgeKey;
                  const icons = activeConn.kind === "elevator" ? `${ELEV_SVG}${ACCESS_SVG}` : activeConn.kind === "escalator" ? ESC_SVG : STAIRS_SVG;
                  const arrowCls = goingUp ? "schematic-arrow-up" : "schematic-arrow-down";
                  const arrowSvg = goingUp ? ARROW_UP_SVG : ARROW_DOWN_SVG;
                  pill.dataset.testid = "schematic-vertical-callout";
                  pill.className = "flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/95 bg-[#006B3F] px-2.5 py-1 text-[11px] font-bold leading-tight text-white shadow-lg";
                  pill.innerHTML = `<span class="inline-flex shrink-0 items-center gap-0.5">${icons}</span><span>Taking ${kindWord} ${dirWord} to ${dest}</span><span class="${arrowCls}">${arrowSvg}</span>`;
                }
              } else if (youEl.dataset.badgeKey !== "you") {
                youEl.dataset.badgeKey = "you";
                delete pill.dataset.testid;
                pill.className = "whitespace-nowrap rounded-full border border-white/95 bg-[#1d4ed8] px-2 py-0.5 text-[11px] font-bold leading-tight text-white shadow-lg";
                pill.textContent = "You";
              }
            }
            youEl.style.transform = `translate3d(${rx.toFixed(2)}px,${ry.toFixed(2)}px,0)`;
            youEl.style.visibility = "visible";
            const pillW = pill?.offsetWidth || (activeConn ? 190 : 44);
            const idealLeft = rx - pillW / 2;
            const maxRightEdge = width - (opts.isCompact ? 74 : 8);
            const clampedLeft = Math.max(8, Math.min(maxRightEdge - pillW, idealLeft));
            if (pill) {
              const shiftX = Math.round(clampedLeft - idealLeft);
              pill.style.transform = shiftX ? `translateX(${shiftX}px)` : "";
            }
            const rh = youEl.offsetHeight || 42;
            const pad = 10;
            occupied.push({
              l: clampedLeft - pad,
              r: clampedLeft + pillW + pad,
              t: ry - rh + 7 - pad,
              b: ry + 7 + pad,
            });
          }
        }
      }
    }

    const place = (keyName: string, lx: number, ly: number, lz: number, build: () => HTMLDivElement, priority = false) => {
      const el = ensureTag(keyName, build);
      if (!el) return;
      projVec.set(lx, ly, lz, 1).applyMatrix4(mvp);
      if (projVec.w <= 0) return;
      const ndcX = projVec.x / projVec.w;
      const ndcY = projVec.y / projVec.w;
      const ndcZ = projVec.z / projVec.w;
      if (Math.abs(ndcZ) > 1) return;
      const x = (ndcX + 1) * (width / 2);
      const y = (1 - ndcY) * (height / 2);
      const minL = opts.isCompact ? 8 : Math.min(410, Math.round(width * 0.44)) + 20;
      const maxR = width - (opts.isCompact ? 74 : 76);
      if (x < (opts.isCompact ? 0 : minL - 60) || x > width || y < 0 || y > height) return;
      const w = el.offsetWidth || 64;
      const h = el.offsetHeight || 22;
      // Keep floating 3D labels strictly inside the open map area (clear of left dock on wide screens & right strip).
      const l = Math.max(minL, Math.min(Math.max(minL, maxR - w), x - w / 2));
      const minT = st.platformNoticeTag ? 98 : 68;
      const maxT = height - (opts.isCompact ? 156 : 48) - h;
      let t = Math.max(minT, Math.min(maxT, y - h - 10));
      const overlaps = (top: number) =>
        occupied.some((o) => o.l < l + w + 6 && o.r + 6 > l && o.t < top + h + 4 && o.b + 4 > top);
      if (overlaps(t)) {
        if (!priority) return;
        let placed = false;
        for (const delta of [-30, 30, -60, 60, -90, 90, -120, 120]) {
          const cand = Math.max(minT, Math.min(maxT, t + delta));
          if (!overlaps(cand)) {
            t = cand;
            placed = true;
            break;
          }
        }
        if (!placed && !keyName.startsWith("route-")) return;
      }
      occupied.push({ l, r: l + w, t, b: t + h });
      el.style.transform = `translate3d(${l.toFixed(1)}px,${t.toFixed(1)}px,0)`;
      el.style.visibility = "visible";
    };

    if (st.route && st.route.points.length >= 2) {
      const first = st.route.points[0];
      const last = st.route.points[st.route.points.length - 1];
      const startEnt = findGraphNode(first.x, first.y, first.level, "entrance");
      const startPlat = findGraphNode(first.x, first.y, first.level, "platform");
      if (first.label.startsWith("Walk from ")) {
        if (!streetApproach) {
          place("route-start", first.x, first.y, first.z * spread + 2.8, () => makePill(clip(opts.approachLabel || "Start", 42), "#1463cc"), true);
        }
      } else if (startEnt?.name) {
        const accessible = startEnt.accessibility === "elevator" || startEnt.accessibility === "ramp";
        const startLabel = `${clip(startEnt.name, 42)}${accessible ? " ♿" : ""}`;
        place("route-start", first.x, first.y, first.z * spread + 2.8, () => makePill(startLabel, "#006B3F", "#fff", ENTRANCE_SVG), true);
      } else if (startPlat?.routes?.length) {
        const sl = [...new Set(startPlat.routes.map((r) => r.replace(/X$/, "")))].slice(0, 4);
        place("route-start", first.x, first.y, first.z * spread + 2.8, () => makeLinesPill(sl, "Start"), true);
      } else {
        place("route-start", first.x, first.y, first.z * spread + 2.8, () => makePill("Entrance", "#006B3F", "#fff", ENTRANCE_SVG), true);
      }

      if (streetApproach) {
        const entIdx = st.route.steps[0]?.end ?? 1;
        const entPt = st.route.points[entIdx] ?? st.route.points[1];
        const entNode = findGraphNode(entPt.x, entPt.y, entPt.level, "entrance");
        const accessible = entNode?.accessibility === "elevator" || entNode?.accessibility === "ramp";
        const entLabel = entNode?.name
          ? `${clip(entNode.name, 42)}${accessible ? " ♿" : ""}`
          : "Entrance";
        place("route-ent", entPt.x, entPt.y, entPt.z * spread + 2.8, () => makePill(entLabel, "#006B3F", "#fff", ENTRANCE_SVG), true);
      } else {
        const endPlat = findGraphNode(last.x, last.y, last.level, "platform");
        const endEnt = findGraphNode(last.x, last.y, last.level, "entrance");
        const destLines = [...new Set((endPlat?.routes ?? []).map((r) => r.replace(/X$/, "")))].slice(0, 4);
        const isAirportPlat = Boolean(endPlat?.stop_id && /^(LGA|JFK)-/.test(endPlat.stop_id));
        const dirTxt = isAirportPlat && endPlat?.toward
          ? endPlat.toward
          : endPlat?.direction === "N"
            ? "Uptown"
            : endPlat?.direction === "S"
              ? "Downtown"
              : "Train";
        if (destLines.length) {
          const tagSuffix = st.platformNoticeTag || dirTxt;
          const highlighted = Boolean(st.platformNoticeTag);
          place("route-end", last.x, last.y, last.z * spread + 2.9, () => makeLinesPill(destLines, tagSuffix, highlighted), true);
        } else if (endEnt?.name) {
          const exitLabel = `Exit · ${clip(endEnt.name, 42)}`;
          place("route-end", last.x, last.y, last.z * spread + 2.9, () => makePill(exitLabel, "#e11d74", "#fff", ENTRANCE_SVG), true);
        } else {
          place("route-end", last.x, last.y, last.z * spread + 2.8, () => makePill("Finish", "#e11d74"), true);
        }

        // Show floating badges ONLY for stairs, escalators, and elevators on the rider's active route.
        for (const step of st.route.steps) {
          const conn = step.connector;
          if (!conn) continue;
          const p = st.route.points[step.start];
          const p2 = st.route.points[step.end];
          const arrow = p2.z > p.z ? " ↑" : p2.z < p.z ? " ↓" : "";
          const mx = (p.x + p2.x) / 2;
          const my = (p.y + p2.y) / 2;
          const mz = Math.max(p.z, p2.z) * spread + 1.5;
          if (conn.kind === "elevator") {
            const text = `${conn.equipment_id ?? "Elevator"}${arrow}`;
            place(`act-c-${conn.id}`, mx, my, mz, () => makePill(text, "#2563eb", "#fff", `${ELEV_SVG}${ACCESS_SVG}`), true);
          } else if (conn.kind === "escalator") {
            place(`act-c-${conn.id}`, mx, my, mz, () => makePill(`Escalator${arrow}`, "#7c3aed", "#fff", ESC_SVG), true);
          } else {
            place(`act-c-${conn.id}`, mx, my, mz, () => makePill(`Stairs${arrow}`, "#059669", "#fff", STAIRS_SVG), true);
          }
        }

        for (const edge of schematic.graph?.edges ?? []) {
          if (edge.kind !== "gate" && edge.kind !== "wide_gate") continue;
          const na = nodeById.get(edge.from);
          const nb = nodeById.get(edge.to);
          if (!na || !nb) continue;
          const touchesRoute =
            st.route.points.some((p) => Math.hypot(p.x - na.at[0], p.y - na.at[1]) < 1.2 && p.level === na.level) &&
            st.route.points.some((p) => Math.hypot(p.x - nb.at[0], p.y - nb.at[1]) < 1.2 && p.level === nb.level);
          if (!touchesRoute) continue;
          const z = (depthOf.get(na.level) ?? 0) * spread + 1.4;
          const mx = (na.at[0] + nb.at[0]) / 2;
          const my = (na.at[1] + nb.at[1]) / 2;
          const isWide = edge.kind === "wide_gate" || edge.step_free;
          place(
            `act-g-${edge.from}-${edge.to}`,
            mx,
            my,
            z,
            () => makePill(isWide ? "Wide gate ♿" : "Turnstile", isWide ? "#2563eb" : "#0B0B0B", "#fff", GATE_SVG),
            true,
          );
        }
      }
    }

    if (overview) {
      // In Explore mode, surface main street entrance signs (prioritizing elevator/accessible entrances) without clutter.
      const streetEntrances = (schematic.graph?.nodes ?? [])
        .filter((n) => n.kind === "entrance" && n.name)
        .sort((a, b) => {
          const ae = a.accessibility === "elevator" || a.accessibility === "ramp" ? 0 : 1;
          const be = b.accessibility === "elevator" || b.accessibility === "ramp" ? 0 : 1;
          return ae - be;
        });
      for (const ent of streetEntrances) {
        const accessible = ent.accessibility === "elevator" || ent.accessibility === "ramp";
        const z = (depthOf.get(ent.level) ?? 0) * spread + 2.4;
        const label = `${clip(ent.name ?? "Entrance", 36)}${accessible ? " ♿" : ""}`;
        place(`ent-${ent.id}`, ent.at[0], ent.at[1], z, () => makePill(label, "#006B3F", "#fff", ENTRANCE_SVG), false);
      }
      for (const wing of wingBadges) {
        if (!wing.routes.length) continue;
        place(wing.key, wing.at[0], wing.at[1], wing.at[2] * spread + 1.5, () => makeLinesPill(wing.routes));
      }
    }
  };

  const clearDynamicTags = () => {
    if (!labelLayer) return;
    for (const [k, el] of tagNodes) {
      if (k === "rider-you" || k.startsWith("route-") || k.startsWith("eq-") || k.startsWith("act-c-") || k.startsWith("act-g-") || k.startsWith("ent-")) {
        el.remove();
        tagNodes.delete(k);
      }
    }
  };

  const layer: CustomLayerInterface = {
    id: SCHEMATIC_STATION_LAYER,
    type: "custom",
    renderingMode: "3d",
    onAdd(m, gl) {
      try {
        renderer = sharedRenderer(m, gl);
        updateCanvasView(st.cameraMode !== "follow", st.route?.points[0]?.level);
      } catch {
        opts.onWebglError();
      }
    },
    onRemove() {
      setCutawayMode(false);
      // Never dispose the shared renderer — other custom layers share this GL context.
      renderer = null;
    },
    render(_gl, args) {
      if (!renderer || disposed) return;
      const overview = st.cameraMode !== "follow";
      const spread = overview ? (st.expanded ? 2.6 : 1) : 1.75;
      if (spread !== st.spread) {
        st.spread = spread;
        built.setSpread(spread);
      }
      const rider = st.route ? sampleRouteAt(st.route, st.progress, spread) : null;
      const streetApproach = !overview && Boolean(rider && rider.stepLabel.startsWith("Walk from "));
      setCutawayMode(!streetApproach);
      if (st.route && rider) {
        built.updateRider(rider, st.progress, spread, overview, streetApproach);
        updateCanvasView(overview, rider.level);
      } else {
        updateCanvasView(true);
      }

      const mvp = new THREE.Matrix4()
        .fromArray(args.defaultProjectionData.mainMatrix as unknown as number[])
        .multiply(local);
      camera.projectionMatrix.copy(mvp);

      const prevClipping = renderer.localClippingEnabled;
      renderer.localClippingEnabled = false;
      renderer.resetState();
      renderer.clearDepth();
      renderer.render(scene, camera);
      renderer.resetState();
      renderer.localClippingEnabled = prevClipping;

      renderLabels(mvp, overview, spread, rider, streetApproach);
    },
  };

  const attachLayer = () => {
    if (disposed || map.getLayer(SCHEMATIC_STATION_LAYER)) return;
    try {
      if (!map.getStyle()) return;
      map.addLayer(layer);
      map.triggerRepaint();
    } catch {
      // Wait for styledata/load if MapLibre is still initializing its style.
    }
  };

  const onStyleLoad = () => {
    if (disposed) return;
    hiddenLayers = null;
    cutawayActive = null;
    attachLayer();
  };

  attachLayer();
  map.on("styledata", attachLayer);
  map.once("load", attachLayer);
  map.on("style.load", onStyleLoad);

  const onUserGesture = (e: { originalEvent?: unknown }) => {
    if (!e.originalEvent || disposed) return;
    if (st.cameraMode === "north") {
      st.cameraMode = "free";
      opts.onCameraModeChange("free");
    }
    if (!st.manual) {
      st.manual = true;
      opts.onManualChange(true);
    }
  };
  map.on("dragstart", onUserGesture);
  map.on("rotatestart", onUserGesture);
  map.on("pitchstart", onUserGesture);
  map.on("zoomstart", onUserGesture);

  let raf = 0;
  let lastTick = performance.now();
  let hudTick = 0;
  // Smoothed camera state so pressing Simulate glides cleanly onto the rider instead of snapping.
  let camLng = 0;
  let camLat = 0;
  let camZoom = 19;
  let camBearing = 0;
  let camSeeded = false;
  const seedCamera = () => {
    map.stop();
    const c = map.getCenter();
    camLng = c.lng;
    camLat = c.lat;
    camZoom = map.getZoom();
    camBearing = map.getBearing();
    camSeeded = true;
  };
  const tick = (now: number) => {
    if (disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTick) / 1000));
    lastTick = now;

    if (st.playing && st.route && st.cameraMode === "follow") {
      st.progress = advanceWalk(st.route, st.progress, dt);
      const rider = sampleRouteAt(st.route, st.progress, st.spread);
      if (!st.manual) {
        if (!camSeeded) seedCamera();
        const [targetLng, targetLat] = toLngLat(rider.x, rider.y);
        const targetZoom = 19.2;
        const onConn = Boolean(st.route.steps[rider.step]?.connector);
        const targetBearing = st.north
          ? 0
          : onConn
            ? camBearing
            : (walkCamera(st.route, rider).yaw * 180) / Math.PI;
        const alphaPos = 1 - Math.exp(-3.2 * dt);
        const alphaRot = 1 - Math.exp(-2.0 * dt);
        const alphaZoom = 1 - Math.exp(-2.5 * dt);
        camLng += (targetLng - camLng) * alphaPos;
        camLat += (targetLat - camLat) * alphaPos;
        camZoom += (targetZoom - camZoom) * alphaZoom;
        const dBearing = ((targetBearing - camBearing + 540) % 360) - 180;
        camBearing += dBearing * alphaRot;
        map.jumpTo({
          center: [camLng, camLat],
          bearing: camBearing,
          pitch: 58,
          zoom: camZoom,
          padding: cameraPadding(),
        });
      }
      map.triggerRepaint();
      if (st.progress >= 1) {
        st.playing = false;
        opts.onProgress(1, true);
      } else if (now - hudTick > 90) {
        hudTick = now;
        opts.onProgress(st.progress, false);
      }
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return {
    setRoute(route) {
      st.route = route;
      st.progress = 0;
      clearDynamicTags();
      if (route) {
        built.setRoute(route, st.spread);
        if (st.cameraMode === "follow" && !st.manual) frameRoute(route, true);
      }
      map.triggerRepaint();
    },
    setPlaying(playing) {
      st.playing = playing;
      if (playing) seedCamera();
      lastTick = performance.now();
      map.triggerRepaint();
    },
    setProgress(progress) {
      st.progress = Math.max(0, Math.min(1, progress));
      st.playing = false;
      map.triggerRepaint();
    },
    replay() {
      st.progress = 0;
      st.cameraMode = "follow";
      st.manual = false;
      st.spread = 1.75;
      built.setSpread(st.spread);
      seedCamera();
      lastTick = performance.now();
      st.playing = true;
      map.triggerRepaint();
    },
    focusLevel(levelId) {
      if (!levelId) return;
      const lv = schematic.levels.find((l) => l.id === levelId);
      if (!lv) return;
      st.cameraMode = "north";
      st.playing = false;
      st.manual = false;
      st.north = true;
      opts.onNorthChange(true);
      st.spread = st.expanded ? 2.6 : 1;
      built.setSpread(st.spread);
      frameStation(1.9, 56, true);
      updateCanvasView(true);
      map.triggerRepaint();
    },
    setCameraMode(mode) {
      st.cameraMode = mode;
      st.manual = false;
      if (mode === "follow") {
        st.spread = 1.75;
        built.setSpread(st.spread);
        if (st.route) {
          if (st.progress === 0) frameRoute(st.route, true);
          else {
            const rider = sampleRouteAt(st.route, st.progress, st.spread);
            map.easeTo({
              center: toLngLat(rider.x, rider.y),
              bearing: st.north ? 0 : (rider.heading * 180) / Math.PI,
              pitch: 58,
              zoom: 19.1,
              padding: cameraPadding(),
              duration: 450,
            });
          }
        }
      } else {
        st.playing = false;
        st.spread = st.expanded ? 2.6 : 1;
        built.setSpread(st.spread);
        frameStation(2.1, 58, true);
      }
      updateCanvasView(mode !== "follow", st.route?.points[0]?.level);
      map.triggerRepaint();
    },
    setNorth(north) {
      st.north = north;
      if (!(st.playing && st.cameraMode === "follow")) {
        if (north) map.easeTo({ bearing: 0, duration: 350 });
        else if (st.route) {
          const rider = sampleRouteAt(st.route, st.progress, st.spread);
          map.easeTo({ bearing: (walkCamera(st.route, rider).yaw * 180) / Math.PI, duration: 350 });
        }
        camSeeded = false;
      }
      opts.onNorthChange(north);
      map.triggerRepaint();
    },
    setExpanded(expanded) {
      st.expanded = expanded;
      if (st.cameraMode !== "follow") {
        st.spread = expanded ? 2.6 : 1;
        built.setSpread(st.spread);
      }
      map.triggerRepaint();
    },
    setPlatformNoticeTag(tag) {
      if (st.platformNoticeTag === tag) return;
      st.platformNoticeTag = tag;
      const old = tagNodes.get("route-end");
      if (old) {
        old.remove();
        tagNodes.delete("route-end");
      }
      map.triggerRepaint();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      map.off("styledata", attachLayer);
      map.off("load", attachLayer);
      map.off("style.load", onStyleLoad);
      map.off("dragstart", onUserGesture);
      map.off("rotatestart", onUserGesture);
      map.off("pitchstart", onUserGesture);
      map.off("zoomstart", onUserGesture);
      try {
        if (map.getLayer(SCHEMATIC_STATION_LAYER)) map.removeLayer(SCHEMATIC_STATION_LAYER);
      } catch {
        // Ignore if map was already torn down.
      }
      setCutawayMode(false);
      try {
        for (const [id, prev] of alwaysHiddenSaved) {
          if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", prev);
        }
        alwaysHiddenSaved.clear();
        if (!opts.passive) map.setMaxZoom(prevMaxZoom);
        delete map.getCanvas().dataset.schematicView;
      } catch {
        // Ignore if map was already torn down.
      }
      if (labelLayer) labelLayer.replaceChildren();
      tagNodes.clear();
      built.dispose();
      veilGeo?.dispose();
      veilMat?.dispose();
      veilTex?.dispose();
      hemi.dispose();
      key.dispose();
      fill.dispose();
      map.triggerRepaint();
    },
  };
}
