/**
 * Pure Three.js renderer controller for the shared 3D station cutaway simulator.
 * Lives under `src/lib/map/three/` so UI components stay free of direct Three.js imports.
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
  setCameraMode: (mode: SchematicCameraMode) => void;
  setNorth: (north: boolean) => void;
  setExpanded: (expanded: boolean) => void;
  dispose: () => void;
};

export function mountSchematicCanvas(
  canvas: HTMLCanvasElement,
  schematic: StationSchematic,
  opts: {
    isCompact: boolean;
    initialRoute: NormalizedRoute | null;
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

  const st = {
    playing: false,
    manual: false,
    progress: 0,
    spread: 1,
    north: false,
    expanded: true,
    zoom: 1,
    dirty: true,
    cameraMode: (opts.initialRoute ? "follow" : "north") as SchematicCameraMode,
    yaw: 0.25,
    pitch: 0.72,
    dist: opts.isCompact ? 30 : 24,
    target: new THREE.Vector3(...toThree(...built.bounds.center).toArray()),
    route: opts.initialRoute,
  };

  if (st.route) {
    built.setRoute(st.route, st.spread);
    const start = sampleRouteAt(st.route, 0, st.spread);
    st.target.copy(toThree(start.x, start.y, start.z));
    st.yaw = start.heading;
  } else {
    st.dist = Math.max(32, built.bounds.radius * 1.9);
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
    if (st.cameraMode === "free" || st.manual) st.dist = THREE.MathUtils.clamp(st.dist * factor, 10, 900);
    else st.zoom = THREE.MathUtils.clamp(st.zoom * factor, 0.55, 2.4);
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

  let raf = 0;
  let lastTick = performance.now();
  let hudTick = 0;
  let lastView = "";
  const frame = (now: number) => {
    const dt = Math.min(0.25, (now - lastTick) / 1000);
    lastTick = now;
    if (!st.playing && !st.dirty) {
      raf = requestAnimationFrame(frame);
      return;
    }
    st.dirty = false;
    const overview = st.cameraMode !== "follow";
    const spread = overview && st.expanded ? 2.6 : 1;
    if (spread !== st.spread) {
      st.spread = spread;
      built.setSpread(spread);
    }
    if (st.playing && st.route && !overview) {
      st.progress = advanceWalk(st.route, st.progress, dt);
      if (st.progress >= 1) {
        st.playing = false;
        opts.onProgress(1, true);
      }
    }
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
          const pose = walkCamera(st.route, rider);
          st.yaw = st.north ? 0 : pose.yaw;
          st.pitch = st.north ? 1.15 : 0.72;
          st.dist = (pose.distance * st.zoom) / Math.max(0.48, Math.min(1, camera.aspect * 1.1));
        }
        st.target.copy(toThree(rider.x, rider.y, rider.z));
      } else {
        if (st.cameraMode === "north") {
          st.yaw = 0.25;
          st.pitch = 0.78;
          st.dist = (built.bounds.radius * 2.6 * st.zoom) / Math.min(1, camera.aspect * 1.25);
        }
        st.target.copy(toThree(built.bounds.center[0], built.bounds.center[1], built.bounds.center[2] * spread));
      }
    } else {
      if (lastView !== "overview") {
        canvas.dataset.view = "overview";
        lastView = "overview";
      }
      if (st.cameraMode === "north") {
        st.yaw = 0.25;
        st.pitch = 0.78;
        st.dist = (built.bounds.radius * 2.6 * st.zoom) / Math.min(1, camera.aspect * 1.25);
      }
      st.target.copy(toThree(built.bounds.center[0], built.bounds.center[1], built.bounds.center[2] * spread));
    }

    const horiz = st.dist * Math.cos(st.pitch);
    camera.position.set(
      st.target.x - Math.sin(st.yaw) * horiz,
      st.target.y + st.dist * Math.sin(st.pitch),
      st.target.z + Math.cos(st.yaw) * horiz,
    );
    camera.lookAt(st.target);
    renderer.render(scene, camera);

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
      if (route) {
        built.setRoute(route, st.spread);
        st.yaw = sampleRouteAt(route, 0).heading;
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
    setCameraMode(mode) {
      st.cameraMode = mode;
      st.zoom = 1;
      st.manual = false;
      st.dirty = true;
      if (mode === "follow") {
        st.dist = opts.isCompact ? 30 : 24;
        st.pitch = 0.72;
        if (st.route) st.yaw = sampleRouteAt(st.route, st.progress).heading;
      } else {
        st.playing = false;
      }
    },
    setNorth(north) {
      st.north = north;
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
      built.dispose();
      renderer.dispose();
    },
  };
}
