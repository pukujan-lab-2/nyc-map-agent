/**
 * Pure Three.js renderer controller for the shared 3D station cutaway simulator.
 * Lives under `src/lib/map/three/` so UI components stay free of direct Three.js imports.
 *
 * Defaults to steady North-up 3/4 cutaway view with smooth camera damping,
 * gentle vertical floor separation so stairs/drops are unmistakable, and
 * collision-avoided floating labels (Start, Destination with line bullets,
 * elevators, and platform wings).
 */
import * as THREE from "three";
import {
  advanceWalk,
  buildSchematicScene,
  sampleRouteAt,
  schematicPixelRatio,
  toThree,
  walkCamera,
  type NormalizedRoute,
  type StationSchematic,
} from "./schematicStation";

export type SchematicCameraMode = "follow" | "north" | "free";

export type SchematicCanvasController = {
  setRoute: (route: NormalizedRoute | null) => void;
  setPlaying: (playing: boolean) => void;
  setProgress: (progress: number) => void;
  replay: () => void;
  focusLevel: (levelId: string | null) => void;
  setCameraMode: (mode: SchematicCameraMode) => void;
  setNorth: (north: boolean) => void;
  setExpanded: (expanded: boolean) => void;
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
  S: "#808183", GS: "#808183", FS: "#808183",
};
const DARK_TEXT_LINES = new Set(["N", "Q", "R", "W"]);

function routeFraming(route: NormalizedRoute, spread: number, aspect: number) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of route.points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
    minZ = Math.min(minZ, p.z * spread);
    maxZ = Math.max(maxZ, p.z * spread);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const cz = (minZ + maxZ) / 2;
  const span = Math.max(28, Math.hypot(maxX - minX, maxY - minY, (maxZ - minZ) * 1.4));
  const dist = Math.max(44, Math.min(240, (span * 1.55) / Math.max(0.55, Math.min(1.1, aspect * 1.15))));
  return { center: toThree(cx, cy, cz), dist };
}

export function mountSchematicCanvas(
  canvas: HTMLCanvasElement,
  schematic: StationSchematic,
  opts: {
    isCompact: boolean;
    initialRoute: NormalizedRoute | null;
    labelsEl?: HTMLDivElement | null;
    onProgress: (progress: number, done: boolean) => void;
    onCameraModeChange: (mode: SchematicCameraMode) => void;
    onNorthChange: (north: boolean) => void;
    onManualChange: (manual: boolean) => void;
    onWebglError: () => void;
  },
): SchematicCanvasController | null {
  const context = canvas.getContext("webgl2", { antialias: !opts.isCompact, powerPreference: "high-performance" });
  if (!context) {
    opts.onWebglError();
    return null;
  }

  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.setPixelRatio(schematicPixelRatio(opts.isCompact));
  renderer.setClearColor(0xf5f4ef, 1);
  renderer.shadowMap.enabled = !opts.isCompact;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0xdbe2ea, 1.38));
  const key = new THREE.DirectionalLight(0xfffcf5, 1.18);
  key.position.set(40, 80, 45);
  if (!opts.isCompact) {
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 5;
    key.shadow.camera.far = 260;
    const d = 80;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0005;
  }
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xe0f2fe, 0.3);
  fill.position.set(-45, 35, -35);
  scene.add(fill);

  const camera = new THREE.PerspectiveCamera(44, 1, 0.5, 1400);
  const built = buildSchematicScene(schematic);
  scene.add(built.root);

  const depthOf = new Map(schematic.levels.map((l) => [l.id, l.depth_m]));
  const nodeById = new Map((schematic.graph?.nodes ?? []).map((n) => [n.id, n]));

  // Group platform nodes by stop_id for clean complex wing badges in Explore/overview mode
  const wingBadges = (() => {
    const groups = new Map<string, { routes: Set<string>; xs: number[]; ys: number[]; zs: number[] }>();
    for (const n of schematic.graph?.nodes ?? []) {
      if (n.kind !== "platform") continue;
      const key = n.stop_id || (n.routes ?? []).join("/") || n.level;
      const g = groups.get(key) ?? { routes: new Set(), xs: [], ys: [], zs: [] };
      for (const r of n.routes ?? []) g.routes.add(r.replace(/X$/, ""));
      g.xs.push(n.at[0]);
      g.ys.push(n.at[1]);
      g.zs.push(depthOf.get(n.level) ?? 0);
      groups.set(key, g);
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
  const ensureTag = (key: string, build: () => HTMLDivElement) => {
    let el = tagNodes.get(key);
    if (!el && labelLayer) {
      el = build();
      el.style.position = "absolute";
      el.style.left = "0";
      el.style.top = "0";
      el.style.visibility = "hidden";
      tagNodes.set(key, el);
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
      icon.className = "inline-flex shrink-0 items-center";
      icon.innerHTML = svg;
      el.appendChild(icon);
    }
    const span = document.createElement("span");
    span.textContent = text;
    el.appendChild(span);
    return el;
  };
  const makeIconChip = (bg: string, svg: string, title: string) => {
    const el = document.createElement("div");
    el.className = "grid h-6 w-6 place-items-center rounded-full border border-white/90 text-white shadow-md";
    el.style.background = bg;
    el.title = title;
    el.innerHTML = svg;
    return el;
  };
  const STAIRS_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19h4v-4h4v-4h4V7h4"/></svg>`;
  const ESC_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18h4l8-10h4"/><path d="M13 8h7v7"/></svg>`;
  const ELEV_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="m9 10 3-3 3 3"/><path d="m9 14 3 3 3-3"/></svg>`;
  const GATE_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="5" height="12" rx="1"/><rect x="16" y="6" width="5" height="12" rx="1"/><path d="M8 12h8"/></svg>`;
  const clip = (s: string, max = 32) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
  const findGraphNode = (x: number, y: number, level: string, kind?: string) =>
    (schematic.graph?.nodes ?? []).find(
      (n) => n.level === level && (!kind || n.kind === kind) && Math.hypot(n.at[0] - x, n.at[1] - y) < 1.2,
    );
  const makeLinesPill = (routes: string[], suffix?: string) => {
    const el = document.createElement("div");
    el.className = "flex items-center gap-1 whitespace-nowrap rounded-full border border-white/90 bg-slate-900/95 px-2 py-0.5 text-[11px] font-bold text-white shadow-md";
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

  const st = {
    playing: false,
    manual: false,
    progress: 0,
    spread: 1.75,
    north: true, // Always North-up by default!
    expanded: true,
    zoom: 1,
    dirty: true,
    cameraMode: (opts.initialRoute ? "follow" : "north") as SchematicCameraMode,
    yaw: 0,
    pitch: 0.78,
    dist: opts.isCompact ? 48 : 42,
    target: new THREE.Vector3(...toThree(...built.bounds.center).toArray()),
    desiredYaw: 0,
    desiredPitch: 0.78,
    desiredDist: opts.isCompact ? 48 : 42,
    desiredTarget: new THREE.Vector3(...toThree(...built.bounds.center).toArray()),
    route: opts.initialRoute,
  };

  const snapCamera = () => {
    st.yaw = st.desiredYaw;
    st.pitch = st.desiredPitch;
    st.dist = st.desiredDist;
    st.target.copy(st.desiredTarget);
  };

  if (st.route) {
    built.setSpread(st.spread);
    built.setRoute(st.route, st.spread);
    const frame = routeFraming(st.route, st.spread, (canvas.clientWidth || 1280) / Math.max(1, canvas.clientHeight || 800));
    st.desiredTarget.copy(frame.center);
    st.desiredDist = frame.dist;
    st.desiredYaw = 0;
    st.desiredPitch = 0.78;
    snapCamera();
  } else {
    st.spread = 2.6;
    built.setSpread(st.spread);
    st.desiredTarget.copy(toThree(built.bounds.center[0], built.bounds.center[1], built.bounds.center[2] * st.spread));
    st.desiredDist = Math.max(38, built.bounds.radius * 2.5);
    st.desiredYaw = 0;
    st.desiredPitch = 0.78;
    snapCamera();
    opts.onCameraModeChange("north");
  }

  const resize = () => {
    st.dirty = true;
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener("resize", resize);

  const pointers = new Map<number, THREE.Vector2>();
  const pinchDist = () => {
    const [a, b] = pointers.values();
    return a && b ? a.distanceTo(b) : 0;
  };
  const zoomBy = (factor: number) => {
    st.dirty = true;
    if (st.cameraMode === "free" || st.manual) {
      st.dist = THREE.MathUtils.clamp(st.dist * factor, 10, 900);
      st.desiredDist = st.dist;
    } else {
      st.zoom = THREE.MathUtils.clamp(st.zoom * factor, 0.45, 2.6);
    }
  };
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  const onDown = (e: PointerEvent) => {
    pointers.set(e.pointerId, new THREE.Vector2(e.clientX, e.clientY));
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    const ptr = pointers.get(e.pointerId);
    if (!ptr) return;
    const oldD = pinchDist();
    ptr.set(e.clientX, e.clientY);
    if (pointers.size > 1) {
      const d = pinchDist();
      if (d && oldD) zoomBy(oldD / d);
      return;
    }
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    if (st.north && st.cameraMode === "follow") {
      st.north = false;
      opts.onNorthChange(false);
    }
    if (st.cameraMode === "north") {
      st.cameraMode = "free";
      opts.onCameraModeChange("free");
    }
    if (!st.manual) {
      st.manual = true;
      opts.onManualChange(true);
    }
    st.dirty = true;
    st.yaw += dx * 0.008;
    st.pitch = Math.max(0.22, Math.min(1.42, st.pitch + dy * 0.007));
    st.desiredYaw = st.yaw;
    st.desiredPitch = st.pitch;
  };
  const onUp = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    dragging = pointers.size > 0;
    const [rem] = pointers.values();
    if (rem) {
      lastX = rem.x;
      lastY = rem.y;
    }
    st.dirty = true;
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    zoomBy(Math.exp(e.deltaY * 0.001));
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });

  const renderLabels = (overview: boolean, spread: number) => {
    if (!labelLayer) return;
    const width = labelLayer.clientWidth;
    const height = labelLayer.clientHeight;
    if (!width || !height) return;
    for (const el of tagNodes.values()) el.style.visibility = "hidden";
    const occupied: Array<{ l: number; r: number; t: number; b: number }> = [];

    const place = (key: string, worldPos: THREE.Vector3, build: () => HTMLDivElement, priority = false) => {
      const el = ensureTag(key, build);
      if (!el) return;
      const p = worldPos.clone().project(camera);
      if (Math.abs(p.z) > 1) return;
      const x = (p.x + 1) * (width / 2);
      const y = (1 - p.y) * (height / 2);
      if (x < 0 || x > width || y < 0 || y > height) return;
      const w = el.offsetWidth || 64;
      const h = el.offsetHeight || 22;
      const l = Math.max(8, Math.min(width - w - 8, x - w / 2));
      const maxT = height - (opts.isCompact ? 176 : 24) - h;
      let t = Math.max(66, Math.min(maxT, y - h - 10));
      const overlaps = (top: number) =>
        occupied.some((o) => o.l < l + w + 6 && o.r + 6 > l && o.t < top + h + 4 && o.b + 4 > top);
      if (overlaps(t)) {
        if (!priority) return;
        let placed = false;
        for (const delta of [-30, 30, -60, 60, -90, 90, -120, 120]) {
          const cand = Math.max(66, Math.min(maxT, t + delta));
          if (!overlaps(cand)) {
            t = cand;
            placed = true;
            break;
          }
        }
        if (!placed && !key.startsWith("route-")) return;
      }
      occupied.push({ l, r: l + w, t, b: t + h });
      el.style.transform = `translate(${Math.round(l)}px,${Math.round(t)}px)`;
      el.style.visibility = "visible";
    };

    const activeConnectorIds = new Set<string>();
    if (st.route && st.route.points.length >= 2) {
      const first = st.route.points[0];
      const last = st.route.points[st.route.points.length - 1];
      const startEnt = findGraphNode(first.x, first.y, first.level, "entrance");
      const startPlat = findGraphNode(first.x, first.y, first.level, "platform");
      if (startEnt?.name) {
        const startLabel = `Start · ${clip(startEnt.name, 28)}`;
        place("route-start", toThree(first.x, first.y, first.z * spread + 2.8), () => makePill(startLabel, "#059669"), true);
      } else if (startPlat?.routes?.length) {
        const sl = startPlat.routes.map((r) => r.replace(/X$/, "")).slice(0, 4);
        place("route-start", toThree(first.x, first.y, first.z * spread + 2.8), () => makeLinesPill(sl, "Start"), true);
      } else {
        place("route-start", toThree(first.x, first.y, first.z * spread + 2.8), () => makePill("Start", "#059669"), true);
      }

      const endPlat = findGraphNode(last.x, last.y, last.level, "platform");
      const endEnt = findGraphNode(last.x, last.y, last.level, "entrance");
      const destLines = endPlat?.routes?.map((r) => r.replace(/X$/, "")).slice(0, 4) ?? [];
      const dirTxt = endPlat?.direction === "N" ? "Uptown" : endPlat?.direction === "S" ? "Downtown" : "Train";
      if (destLines.length) {
        place("route-end", toThree(last.x, last.y, last.z * spread + 2.9), () => makeLinesPill(destLines, dirTxt), true);
      } else if (endEnt?.name) {
        const exitLabel = `Exit · ${clip(endEnt.name, 28)}`;
        place("route-end", toThree(last.x, last.y, last.z * spread + 2.9), () => makePill(exitLabel, "#e11d74"), true);
      } else {
        place("route-end", toThree(last.x, last.y, last.z * spread + 2.8), () => makePill("Finish", "#e11d74"), true);
      }

      // Always-visible icon badges for every stair, escalator, and elevator on the active route
      for (const s of st.route.steps) {
        const conn = s.connector;
        if (!conn) continue;
        activeConnectorIds.add(conn.id);
        const p = st.route.points[s.start];
        const p2 = st.route.points[s.end];
        const arrow = p2.z > p.z ? " ↑" : p2.z < p.z ? " ↓" : "";
        const mx = (p.x + p2.x) / 2;
        const my = (p.y + p2.y) / 2;
        const mz = Math.max(p.z, p2.z) * spread + 1.5;
        if (conn.kind === "elevator") {
          const text = `${conn.equipment_id ?? "Elevator"}${arrow}`;
          place(`act-c-${conn.id}`, toThree(mx, my, mz), () => makePill(text, "#006B3F", "#fff", ELEV_SVG), true);
        } else if (conn.kind === "escalator") {
          place(`act-c-${conn.id}`, toThree(mx, my, mz), () => makePill(`Escalator${arrow}`, "#7c3aed", "#fff", ESC_SVG), true);
        } else {
          place(`act-c-${conn.id}`, toThree(mx, my, mz), () => makePill(`Stairs${arrow}`, "#0284c7", "#fff", STAIRS_SVG), true);
        }
      }

      // Always-visible turnstile / wide-gate accessibility icons along the active route
      for (const edge of schematic.graph?.edges ?? []) {
        if (edge.kind !== "gate" && edge.kind !== "wide_gate") continue;
        const na = nodeById.get(edge.from);
        const nb = nodeById.get(edge.to);
        if (!na || !nb) continue;
        const touchesRoute = st.route.points.some((p) => Math.hypot(p.x - na.at[0], p.y - na.at[1]) < 1.2 && p.level === na.level)
          && st.route.points.some((p) => Math.hypot(p.x - nb.at[0], p.y - nb.at[1]) < 1.2 && p.level === nb.level);
        if (!touchesRoute) continue;
        const z = (depthOf.get(na.level) ?? 0) * spread + 1.4;
        const mx = (na.at[0] + nb.at[0]) / 2;
        const my = (na.at[1] + nb.at[1]) / 2;
        const isWide = edge.kind === "wide_gate" || edge.step_free;
        place(
          `act-g-${edge.from}-${edge.to}`,
          toThree(mx, my, z),
          () => makePill(isWide ? "Wide gate ♿" : "Turnstile", isWide ? "#006B3F" : "#0B0B0B", "#fff", GATE_SVG),
          true,
        );
      }
    }

    // Compact icon markers on OTHER station stairs/escalators/elevators so every vertical link is discoverable from anywhere
    for (const c of schematic.connectors ?? []) {
      if (activeConnectorIds.has(c.id)) continue;
      const z1 = (depthOf.get(c.from_level) ?? 0) * spread;
      const z2 = (depthOf.get(c.to_level) ?? 0) * spread;
      const pt = c.at ?? (c.from && c.to ? [(c.from[0] + c.to[0]) / 2, (c.from[1] + c.to[1]) / 2] : null);
      if (!pt) continue;
      const bg = c.kind === "elevator" ? "#059669" : c.kind === "escalator" ? "#7c3aed" : "#0284c7";
      const svg = c.kind === "elevator" ? ELEV_SVG : c.kind === "escalator" ? ESC_SVG : STAIRS_SVG;
      const title = c.kind === "elevator" ? (c.equipment_id ?? "Elevator") : c.kind === "escalator" ? "Escalator" : "Stairs";
      place(`chip-${c.id}`, toThree(pt[0], pt[1], Math.max(z1, z2) + 1.1), () => makeIconChip(bg, svg, title), false);
    }

    if (overview) {
      for (const wing of wingBadges) {
        if (!wing.routes.length) continue;
        place(wing.key, toThree(wing.at[0], wing.at[1], wing.at[2] * spread + 1.5), () => makeLinesPill(wing.routes));
      }
    }
  };

  let raf = 0;
  let lastTick = performance.now();
  let hudTick = 0;
  let lastView = "";
  const frame = (now: number) => {
    const dt = Math.min(0.25, (now - lastTick) / 1000);
    lastTick = now;

    const overview = st.cameraMode !== "follow";
    const spread = overview ? (st.expanded ? 2.6 : 1) : 1.75;
    if (spread !== st.spread) {
      st.spread = spread;
      built.setSpread(spread);
      st.dirty = true;
    }

    if (st.playing && st.route && !overview) {
      st.progress = advanceWalk(st.route, st.progress, dt);
      st.dirty = true;
      if (st.progress >= 1) {
        st.playing = false;
        opts.onProgress(1, true);
      }
    }

    // Keep animating gently while damped camera converges toward target
    const camGap =
      st.target.distanceTo(st.desiredTarget) +
      Math.abs(st.dist - st.desiredDist) +
      Math.abs(st.yaw - st.desiredYaw) +
      Math.abs(st.pitch - st.desiredPitch);

    if (!st.playing && !st.dirty && camGap < 0.05) {
      raf = requestAnimationFrame(frame);
      return;
    }
    st.dirty = false;

    const rider = st.route ? sampleRouteAt(st.route, st.progress, spread) : null;
    if (st.route && rider) {
      built.updateRider(rider, st.progress, spread, overview);
      const viewName = overview ? "overview" : rider.level;
      if (lastView !== viewName) {
        canvas.dataset.view = viewName;
        lastView = viewName;
      }
      if (!overview) {
        if ((!dragging || pointers.size > 1) && !st.manual) {
          if (!st.playing && st.progress === 0) {
            // Before Simulate is pressed, frame the ENTIRE route clearly so you see entrance -> stairs -> platform!
            const rf = routeFraming(st.route, spread, camera.aspect);
            st.desiredTarget.copy(rf.center);
            st.desiredDist = rf.dist * st.zoom;
            st.desiredYaw = st.north ? 0 : walkCamera(st.route, rider).yaw;
            st.desiredPitch = 0.78;
          } else {
            const pose = walkCamera(st.route, rider);
            st.desiredYaw = st.north ? 0 : pose.yaw;
            st.desiredPitch = 0.78;
            const baseDist = opts.isCompact ? 48 : 40;
            st.desiredDist = (Math.max(baseDist, pose.distance * 1.45) * st.zoom) / Math.max(0.55, Math.min(1, camera.aspect * 1.1));
            st.desiredTarget.copy(toThree(rider.x, rider.y, rider.z));
          }
        }
      } else {
        if (st.cameraMode === "north") {
          st.desiredYaw = 0;
          st.desiredPitch = 0.78;
          st.desiredDist = (built.bounds.radius * 2.55 * st.zoom) / Math.min(1, camera.aspect * 1.25);
        }
        st.desiredTarget.copy(toThree(built.bounds.center[0], built.bounds.center[1], built.bounds.center[2] * spread));
      }
    } else {
      if (lastView !== "overview") {
        canvas.dataset.view = "overview";
        lastView = "overview";
      }
      if (st.cameraMode === "north") {
        st.desiredYaw = 0;
        st.desiredPitch = 0.78;
        st.desiredDist = (built.bounds.radius * 2.55 * st.zoom) / Math.min(1, camera.aspect * 1.25);
      }
      st.desiredTarget.copy(toThree(built.bounds.center[0], built.bounds.center[1], built.bounds.center[2] * spread));
    }

    // Smooth exponential camera damping (instant when user is actively dragging)
    const alpha = dragging ? 1 : 1 - Math.exp(-7 * dt);
    st.target.lerp(st.desiredTarget, alpha);
    st.dist = THREE.MathUtils.lerp(st.dist, st.desiredDist, alpha);
    st.pitch = THREE.MathUtils.lerp(st.pitch, st.desiredPitch, alpha);
    const dyaw = ((st.desiredYaw - st.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    st.yaw += dyaw * alpha;

    const horiz = st.dist * Math.cos(st.pitch);
    camera.position.set(
      st.target.x - Math.sin(st.yaw) * horiz,
      st.target.y + st.dist * Math.sin(st.pitch),
      st.target.z + Math.cos(st.yaw) * horiz,
    );
    camera.lookAt(st.target);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
    renderLabels(overview, spread);

    if (!st.playing || now - hudTick > 90) {
      hudTick = now;
      opts.onProgress(st.progress, false);
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    setRoute(route) {
      st.route = route;
      st.progress = 0;
      st.dirty = true;
      // Clear cached route labels so new Start/End/Elevator/Gate names update immediately
      if (labelLayer) {
        for (const [k, el] of tagNodes) {
          if (k.startsWith("route-") || k.startsWith("eq-") || k.startsWith("act-c-") || k.startsWith("act-g-") || k.startsWith("chip-")) {
            el.remove();
            tagNodes.delete(k);
          }
        }
      }
      if (route) {
        built.setRoute(route, st.spread);
        if (st.cameraMode === "follow" && !st.manual) {
          const rf = routeFraming(route, st.spread, camera.aspect);
          st.desiredTarget.copy(rf.center);
          st.desiredDist = rf.dist * st.zoom;
          st.desiredYaw = st.north ? 0 : sampleRouteAt(route, 0).heading;
        }
      }
    },
    setPlaying(playing) {
      st.playing = playing;
      st.dirty = true;
    },
    setProgress(progress) {
      st.progress = Math.max(0, Math.min(1, progress));
      st.playing = false;
      st.dirty = true;
    },
    replay() {
      st.progress = 0;
      st.cameraMode = "follow";
      st.north = true;
      st.manual = false;
      st.zoom = 1;
      st.desiredYaw = 0;
      st.desiredPitch = 0.78;
      if (st.route) {
        const start = sampleRouteAt(st.route, 0, st.spread);
        st.desiredTarget.copy(toThree(start.x, start.y, start.z));
        st.desiredDist = (opts.isCompact ? 48 : 40) / Math.max(0.55, Math.min(1, camera.aspect * 1.1));
      }
      st.playing = true;
      st.dirty = true;
    },
    focusLevel(levelId) {
      if (!levelId) return;
      const lv = schematic.levels.find((l) => l.id === levelId);
      if (!lv) return;
      st.cameraMode = "north";
      st.playing = false;
      st.manual = false;
      st.north = true;
      st.desiredYaw = 0;
      st.desiredPitch = 0.78;
      st.desiredTarget.copy(toThree(built.bounds.center[0], built.bounds.center[1], lv.depth_m * st.spread));
      st.desiredDist = (built.bounds.radius * 2.25 * st.zoom) / Math.min(1, camera.aspect * 1.25);
      st.dirty = true;
    },
    setCameraMode(mode) {
      st.cameraMode = mode;
      st.zoom = 1;
      st.manual = false;
      st.dirty = true;
      if (mode === "follow") {
        st.desiredPitch = 0.78;
        if (st.north) st.desiredYaw = 0;
        else if (st.route) st.desiredYaw = sampleRouteAt(st.route, st.progress).heading;
      } else {
        st.playing = false;
      }
    },
    setNorth(north) {
      st.north = north;
      if (north) st.desiredYaw = 0;
      st.dirty = true;
    },
    setExpanded(expanded) {
      st.expanded = expanded;
      st.dirty = true;
    },
    dispose() {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
      if (labelLayer) labelLayer.replaceChildren();
      tagNodes.clear();
      built.dispose();
      renderer.dispose();
    },
  };
}
