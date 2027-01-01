/**
 * The cel-shaded city around the pilot block (#341, behind the `celCity` flag): flat toon colours, ink
 * outlines, buildings assembled from the model kit (public/models/cel-kit) on their real footprints,
 * and the streets as one surface with crosswalks and kerbs. While the camera is near the block it
 * stands in for the textured city's walls, roofs, shop fronts and props; trains, buses, bus stops,
 * hydrants, street signs and everything else keep drawing as before.
 *
 * Draw calls: the ground is three (plate, roads, markings), all walls and roofs one, each kit piece
 * one (instanced), signs one and every ink line one. Quality tiers: "full" adds sun shadows, "lite"
 * has none, "low" also drops ink and props; Eco mode starts at "low" and a frame-rate governor steps
 * down when the device falls behind. Nothing animates, so nothing redraws while the map is still.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import SunCalc from "suncalc";
import type { CustomLayerInterface } from "maplibre-gl";
import { getAmbient } from "../../ambient";
import { toonGradient } from "./toon";
import { CEL, SHOP } from "../celPalette";
import { DESKTOP_CEL_BUDGET, PROP_PIECES, anchorNear, celBudgetFor, celLocal, inCelCoverage, type CelAnchor, type CelBudget, type Piece, type Pt } from "../celCityPlan";
import type { BaseBuffers, DetailBuffers, InkArrays, MeshArrays, PieceArrays } from "../celBuffers";
import { CITY_Z, ROAD_Z, tileKey, type TileId } from "../celTileIds";
import type { PlanReply, PlanRequest, RawTile, WarmRequest } from "../celWorker";
import { MercatorCoordinate, type MapLibreMap, LEGACY_LIGHT, sharedRenderer } from "./core";
import { CEL_REPLACES, celGhost, celSuppressed, onCelGhost, onCelSuppressed, setCelActive } from "../celActive";
import { CEL_KERB_H, setCelGround } from "../celWalls";
import { buildWalkRibbonGeometry, getWalkRibbonSegments, onWalkRibbon } from "../walkRibbon";
import { hideRoadNames } from "./roadNames";
import { cameraTransform } from "../cameraTransform";
import { CEL_KIT_VERSION } from "../celKitVersion";
import { isCompactViewport } from "../walk";

export const CEL_LAYER = "city3d-cel";
const CEL_KIT_URL = `/models/cel-kit/cel-kit.glb?v=${CEL_KIT_VERSION}`;
const CEL_KIT_CACHE = "cel-kit";
const MIN_ZOOM = 16;
const REBUILD_M = 30;

type CelTier = "full" | "lite" | "low";
const TIERS: CelTier[] = ["full", "lite", "low"];

interface CelStats {
  tier: CelTier;
  active: boolean;
  /** Milliseconds to plan and make the streets and buildings (once per visit), and the detail near the walker. */
  buildMs: number;
  detailMs: number;
  ready?: boolean;
  buildings: number;
  pieces: number;
  ink: number;
  /** performance.now() of the first frame drawn with a built city, and of the last time it went active. */
  firstFrameAt: number;
  activeAt: number;
  steppedDown: number;
  /** The longest the main thread spent turning one worker reply into meshes, in milliseconds. */
  longestApplyMs: number;
  /** The anchor the drawn city is planned round. */
  at?: CelAnchor | null;
  /** How many times the streets and buildings were planned (once per visit, plus when new tiles arrive). */
  baseBuilds: number;
  /** Whether today's buildings and ground are switched off: only once a drawn plan covers the camera. */
  oldHidden: boolean;
}

// ---- Colours: the palette is sRGB, three's lighting works in linear ----

const lin = (hex: number) => new THREE.Color().setHex(hex).convertSRGBToLinear();

// ---- Kit: fetched once after the map is on screen, kept in Cache Storage for the next visit ----

let kitPromise: Promise<Map<string, THREE.BufferGeometry>> | null = null;

async function kitBytes(): Promise<ArrayBuffer> {
  try {
    const cache = await caches.open(CEL_KIT_CACHE);
    const hit = await cache.match(CEL_KIT_URL);
    if (hit) return await hit.arrayBuffer();
    const res = await fetch(CEL_KIT_URL);
    if (!res.ok) throw new Error(`cel kit ${res.status}`);
    for (const old of await cache.keys()) if (!old.url.endsWith(CEL_KIT_URL)) void cache.delete(old);
    void cache.put(CEL_KIT_URL, res.clone()).catch(() => {});
    return await res.arrayBuffer();
  } catch {
    // No Cache Storage (private mode, plain http): the browser's own cache still helps.
    const res = await fetch(CEL_KIT_URL);
    return res.arrayBuffer();
  }
}

function loadCelKit(): Promise<Map<string, THREE.BufferGeometry>> {
  kitPromise ??= (async () => {
    await MeshoptDecoder.ready;
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.parseAsync(await kitBytes(), "/models/cel-kit/");
    const out = new Map<string, THREE.BufferGeometry>();
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Quantized kits carry a node transform; bake it, and widen the attributes for the toon shader.
      const g = new THREE.BufferGeometry();
      const src = mesh.geometry;
      for (const name of ["position", "normal", "color"] as const) {
        const a = src.getAttribute(name);
        if (!a) continue;
        const arr = new Float32Array(a.count * a.itemSize);
        for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a.getComponent(i, k);
        g.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
      }
      if (src.index) g.setIndex(Array.from(src.index.array as ArrayLike<number>));
      g.applyMatrix4(mesh.matrixWorld);
      // The kit stores sRGB colours; the shader wants linear.
      const c = g.getAttribute("color");
      if (c) for (let i = 0; i < c.count; i++) {
        const col = new THREE.Color(c.getX(i), c.getY(i), c.getZ(i)).convertSRGBToLinear();
        c.setXYZ(i, col.r, col.g, col.b);
      }
      out.set(mesh.name || o.parent?.name || "", g);
    });
    return out;
  })();
  kitPromise.catch(() => {
    kitPromise = null;
  });
  return kitPromise;
}

// ---- Ink: every outline in one instanced draw, a few pixels wide on screen at any distance ----

function inkMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      resolution: { value: new THREE.Vector2(1, 1) },
      width: { value: 3.4 },
      eye: { value: new THREE.Vector3() },
      color: { value: lin(CEL.ink) },
      alpha: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 instanceStart;
      attribute vec3 instanceEnd;
      uniform vec2 resolution;
      uniform float width;
      uniform vec3 eye;
      void main() {
        // Lift each end a little toward the eye (5 cm and 0.3% of the distance), so a line wins against
        // the surface it lies on but never shows through a wall in front of it.
        vec3 sa = instanceStart + normalize(eye - instanceStart) * (0.05 + 0.003 * distance(eye, instanceStart));
        vec3 sb = instanceEnd + normalize(eye - instanceEnd) * (0.05 + 0.003 * distance(eye, instanceEnd));
        vec4 a = projectionMatrix * modelViewMatrix * vec4(sa, 1.0);
        vec4 b = projectionMatrix * modelViewMatrix * vec4(sb, 1.0);
        // Cut the segment where it passes behind the eye.
        float eps = 1e-5 * max(abs(a.w), abs(b.w)) + 1e-9;
        if (a.w < eps && b.w < eps) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        if (a.w < eps) a = mix(a, b, (eps - a.w) / (b.w - a.w));
        if (b.w < eps) b = mix(b, a, (eps - b.w) / (a.w - b.w));
        vec2 dir = (b.xy / b.w - a.xy / a.w) * resolution;
        float l = length(dir);
        dir = l > 1e-6 ? dir / l : vec2(1.0, 0.0);
        vec3 mid = mix(instanceStart, instanceEnd, position.x);
        float px = width * clamp(40.0 / max(distance(mid, eye), 1.0), 0.4, 1.0);
        vec2 off = vec2(-dir.y, dir.x) * position.y + dir * (position.x * 2.0 - 1.0);
        vec4 p = position.x < 0.5 ? a : b;
        p.xy += off * px / resolution * p.w;
        gl_Position = p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform float alpha;
      void main() { gl_FragColor = vec4(color, alpha); }`,
  });
}

function inkMesh(a: InkArrays, mat: THREE.ShaderMaterial): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute("instanceStart", new THREE.InstancedBufferAttribute(a.start, 3));
  g.setAttribute("instanceEnd", new THREE.InstancedBufferAttribute(a.end, 3));
  g.instanceCount = a.start.length / 3;
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = 20;
  return m;
}

// ---- Signs: shop names painted into one atlas, one instanced draw ----

const SLOTS = 32; // 2 x 16 cells of 512 x 64 in a 1024 x 1024 canvas

function paintSign(g: CanvasRenderingContext2D, i: number, name: string, cat: string, aspect: number) {
  const x = (i % 2) * 512, y = Math.floor(i / 2) * 64;
  const bg = `#${(SHOP[cat] ?? 0x3d3f4a).toString(16).padStart(6, "0")}`;
  g.fillStyle = "#1a1410";
  g.fillRect(x, y, 512, 64);
  g.fillStyle = bg;
  g.fillRect(x + 4, y + 4, 504, 56);
  g.strokeStyle = "#fff1d6";
  g.lineWidth = 3;
  g.strokeRect(x + 9, y + 9, 494, 46);
  // The cell (8:1) is stretched over a plate `aspect`:1; draw the text squeezed by the inverse so it lands at its own shape.
  const sx = 8 / aspect;
  let size = 40;
  do g.font = `800 ${size}px "Arial Rounded MT Bold", "Helvetica Neue", Arial, sans-serif`;
  while (g.measureText(name).width * sx > 470 && (size -= 1) > 10);
  g.save();
  g.translate(x + 256, y + 34);
  g.scale(sx, 1);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.lineWidth = Math.max(3, size / 7);
  g.strokeStyle = "#1a1410";
  g.strokeText(name, 0, 0);
  g.fillStyle = "#ffffff";
  g.fillText(name, 0, 0);
  g.restore();
}

// ---- Device and frame-rate tiers ----

export const isCompactDevice = isCompactViewport;

export function startTierFor(opts: { eco: boolean; cores?: number; memoryGb?: number; compact: boolean }): CelTier {
  if (opts.eco) return "low";
  if (opts.compact || (opts.cores ?? 8) <= 4 || (opts.memoryGb ?? 8) <= 3) return "lite";
  return "full";
}

function startTier(compact: boolean): CelTier {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return startTierFor({ eco: getAmbient().eco, cores: nav.hardwareConcurrency, memoryGb: nav.deviceMemory, compact });
}

/**
 * Watches the gaps between frames while the map is moving and says when the device is not keeping up:
 * after the first frames (which build shaders), a run of 45 frames averaging over 22 ms (under about 45
 * a second). Gaps of half a second or more are a pause or a hidden tab, not the device's pace.
 */
function frameGovernor(slowMs = 22, warmup = 30, samples = 45): (now: number) => boolean {
  let last = 0, seen = 0, sum = 0, n = 0;
  return (now) => {
    const gap = now - last;
    last = now;
    if (++seen <= warmup || gap <= 0 || gap >= 500) return false;
    sum += gap;
    if (++n < samples) return false;
    const slow = sum / n > slowMs;
    sum = n = 0;
    if (slow) seen = 0; // give the lighter tier its own warm-up before judging it
    return slow;
  };
}

/**
 * The cartoon city draws just above the basemap's streets (after its last road, bridge or tunnel
 * layer), so the walk route, transit lines and everything else added later still paint over it.
 */
export function celBeforeId(map: MapLibreMap): string | undefined {
  const order = map.getLayersOrder();
  let last = -1;
  order.forEach((id, i) => {
    // Only the basemap's street lines and areas: its road shields and names are labels near the top.
    const l = map.getLayer(id) as { type?: string; source?: string } | undefined;
    if (/^(road|bridge|tunnel)_/.test(id) && (l?.type === "line" || l?.type === "fill") && l.source === "openmaptiles") last = i;
  });
  return last >= 0 ? order[last + 1] : order.find((id) => id.startsWith("building"));
}

// ---- The layer ----

export function createCelCityLayer(): CustomLayerInterface {
  let map: MapLibreMap;
  let renderer: THREE.WebGLRenderer;
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const gradientMap = toonGradient();
  const toon = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap });
  // Walls past the kit's windows get a painted grid of windows instead of standing as plain blocks
  // (owner's audit review, #341): 3.2 m bays, 3.3 m floors, none on the ground floor, fading in right
  // where the active budget's kit windows stop so the two never double up.
  const farEye = { value: new THREE.Vector3() };
  const farFade = { value: new THREE.Vector2(DESKTOP_CEL_BUDGET.nearM - 5, DESKTOP_CEL_BUDGET.nearM + 15) };
  const wallMat = toon.clone();
  wallMat.onBeforeCompile = (sh) => {
    sh.uniforms.farEye = farEye;
    sh.uniforms.farFade = farFade;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLocalP;\nvarying vec3 vLocalN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLocalP = position;\nvLocalN = normal;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLocalP;\nvarying vec3 vLocalN;\nuniform vec3 farEye;\nuniform vec2 farFade;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        if (abs(vLocalN.z) < 0.5 && vLocalP.z > 3.6) {
          float fade = smoothstep(farFade.x, farFade.y, distance(vLocalP.xy, farEye.xy));
          vec2 t = normalize(vec2(-vLocalN.y, vLocalN.x));
          float u = fract(dot(vLocalP.xy, t) / 3.2), v = fract(vLocalP.z / 3.3);
          float pane = step(0.28, u) * step(u, 0.72) * step(0.3, v) * step(v, 0.78);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.05, 0.10), pane * fade);
        }`,
      );
  };
  // The ground is seen from above only; double-sided so a polygon's winding never hides it.
  const ground = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap, depthWrite: false, side: THREE.DoubleSide });
  const ink = inkMaterial();
  let canvas: HTMLCanvasElement | null = null;
  let g2d: CanvasRenderingContext2D | null = null;
  let atlas: THREE.CanvasTexture | null = null;
  const signMat = new THREE.MeshBasicMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const ensureAtlas = () => {
    if (atlas && g2d && canvas) return { atlas, g2d, size: canvas.width };
    const size = compact ? 512 : 1024;
    canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    g2d = canvas.getContext("2d")!;
    atlas = new THREE.CanvasTexture(canvas);
    atlas.colorSpace = THREE.SRGBColorSpace;
    atlas.generateMipmaps = !compact;
    atlas.minFilter = compact ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
    atlas.anisotropy = compact ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
    signMat.map = atlas;
    signMat.needsUpdate = true;
    return { atlas, g2d, size };
  };
  signMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 slot;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvMapUv = vec2((slot.x + uv.x) * 0.5, 1.0 - (slot.y + 1.0 - uv.y) / 16.0);");
  };

  const hemi = new THREE.HemisphereLight(lin(0xfff6e6), lin(0x9c8f7a), 0.62 * LEGACY_LIGHT);
  const sun = new THREE.DirectionalLight(lin(0xffffff), 0.7 * LEGACY_LIGHT);
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -140, right: 140, top: 140, bottom: -140, near: 1, far: 600 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  hemi.position.set(0, 0, 1); // the sky is up (+z here), not three's default +y
  scene.add(hemi, sun, sun.target);

  // Everything is drawn in metres around the pilot block, so the frame never moves.
  // The city is drawn in metres round its anchor, a grid point near the camera; the frame moves with it.
  let drawnAt: CelAnchor | null = null, askAt: CelAnchor | null = null;
  const local = new THREE.Matrix4();
  const frameAt = (at: CelAnchor) => {
    const origin = MercatorCoordinate.fromLngLat(at, 0);
    const scale = origin.meterInMercatorCoordinateUnits();
    local.makeTranslation(origin.x, origin.y, origin.z ?? 0).scale(new THREE.Vector3(scale, -scale, scale));
  };
  const content = new THREE.Group();
  const baseGroup = new THREE.Group(), detailGroup = new THREE.Group(), ribbonGroup = new THREE.Group();
  content.add(baseGroup, detailGroup, ribbonGroup);
  scene.add(content);
  const ribbonMat = new THREE.MeshBasicMaterial({ color: 0xf7b500, transparent: true, opacity: 0.82, depthTest: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const chevronMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthTest: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  let stopRibbonSub: (() => void) | null = null;
  let offSuppress: (() => void) | null = null;
  let offGhost: (() => void) | null = null;
  const syncGhost = () => {
    const g = celGhost();
    for (const m of [toon, wallMat]) { m.transparent = g; m.opacity = g ? 0.28 : 1; m.depthWrite = !g; m.needsUpdate = true; }
    ink.transparent = g;
    ink.depthWrite = !g;
    ink.uniforms.alpha.value = g ? 0.2 : 1;
    map?.triggerRepaint();
  };
  const rebuildRibbon = () => {
    clear(ribbonGroup);
    if (!drawnAt) return;
    const z = CEL_KERB_H + 0.08;
    for (const seg of getWalkRibbonSegments()) {
      const g = buildWalkRibbonGeometry(seg, drawnAt, z);
      if (g.ribbonPositions.length) {
        const rg = new THREE.BufferGeometry();
        rg.setAttribute("position", new THREE.BufferAttribute(g.ribbonPositions, 3));
        const rm = new THREE.Mesh(rg, ribbonMat);
        rm.renderOrder = 22;
        rm.frustumCulled = false;
        ribbonGroup.add(rm);
      }
      if (g.chevronPositions.length) {
        const cg = new THREE.BufferGeometry();
        cg.setAttribute("position", new THREE.BufferAttribute(g.chevronPositions, 3));
        const cm = new THREE.Mesh(cg, chevronMat);
        cm.renderOrder = 23;
        cm.frustumCulled = false;
        ribbonGroup.add(cm);
      }
    }
  };
  let props: THREE.Object3D[] = [];
  let inks: THREE.Mesh[] = [];
  let haveBase = false;
  let detailAt: { lng: number; lat: number } | null = null;
  // The worker plans; this thread only turns its arrays into meshes. One request at a time.
  let worker: Worker | null = null;
  let inFlight = false, again = false, nextId = 1, appliedAt = 0;
  let lastRoadUrl: string | undefined;
  /** Tiles already handed to the worker, so each is copied over once. */
  const sentTiles = new Set<string>();
  let shadowsDirty = true;
  let lastCheck = 0;
  const saved: Record<string, string> = {};
  let governor = frameGovernor();
  const sunDir = new THREE.Vector3(0, 0, 1), eye = new THREE.Vector3();
  let sunAt = -Infinity, sunMoved = true, day = true, pinned = false;
  let compact = false;
  let budget: CelBudget = DESKTOP_CEL_BUDGET;
  let warmHandle: { kind: "idle" | "timeout"; id: number } | null = null;
  let kit: Map<string, THREE.BufferGeometry> | null = null;
  let pendingBasePieces: Partial<Record<Piece, PieceArrays>> | null = null;
  let pendingDetail: DetailBuffers | null = null;
  let removed = false;
  const stats: CelStats = { tier: "full", active: false, buildMs: 0, detailMs: 0, buildings: 0, pieces: 0, ink: 0, firstFrameAt: 0, activeAt: 0, steppedDown: 0, baseBuilds: 0, longestApplyMs: 0, oldHidden: false };

  const setTier = (t: CelTier) => {
    stats.tier = t;
    sun.castShadow = t === "full";
    for (const o of inks) o.visible = t !== "low";
    for (const p of props) p.visible = t !== "low";
    for (const m of [toon, ground, wallMat]) m.needsUpdate = true;
    shadowsDirty = true;
    map?.triggerRepaint();
  };

  /**
   * Today's layers the cartoon city replaces are switched off while it draws, and back on when it stops
   * (if the textured city itself is on; the walls layer's own visibility before we touched it says so).
   */
  const hideOld = (on: boolean) => {
    stats.oldHidden = on;
    hideRoadNames(on);
    setCelActive(on);
    // The basemap's own 3D buildings too, whatever the style calls them.
    const extruded = (map.getStyle().layers ?? []).filter((l) => l.type === "fill-extrusion" && "source-layer" in l && l["source-layer"] === "building").map((l) => l.id);
    for (const id of [...Object.keys(CEL_REPLACES), ...extruded]) {
      if (!map.getLayer(id)) continue;
      const v = map.getLayoutProperty(id, "visibility") as string | undefined;
      if (on) {
        if (v !== "none") {
          saved[id] = "visible";
          map.setLayoutProperty(id, "visibility", "none");
        }
      } else if (saved[id]) {
        map.setLayoutProperty(id, "visibility", "visible");
        delete saved[id];
      }
    }
  };

  /**
   * Today's basemap ground, background, labels, and zero-opacity skyline are hidden by visibility while
   * the cartoon city covers the camera — avoiding expensive per-segment filters and overdraw on phones.
   */
  const groundSaved: Record<string, "visible"> = {};
  let groundHidden = false;
  const COVERED_BASEMAP_RE = /^(road|bridge|tunnel|landuse|landcover|park|water|waterway|building|poi|place|housenumber|aeroway|boundary_)/;
  const KEEP_OVERLAY_RE = /^(transit-|you-|walk-|station-|city3d-cel|three-|notice-)/;
  const hideOldGround = (at: CelAnchor | null) => {
    const on = Boolean(at);
    if (!on && !groundHidden) return;
    groundHidden = on;
    const ids = (map.getStyle().layers ?? [])
      .filter((l) => {
        if (l.id === "city3d-skyline") return true;
        if (KEEP_OVERLAY_RE.test(l.id)) return false;
        const src = "source" in l ? l.source : undefined;
        if (src !== "openmaptiles" || !COVERED_BASEMAP_RE.test(l.id)) return false;
        return l.type === "line" || l.type === "fill" || l.type === "fill-extrusion" || l.type === "symbol";
      })
      .map((l) => l.id);
    for (const id of ids) {
      if (!map.getLayer(id)) continue;
      if (on) {
        const v = map.getLayoutProperty(id, "visibility") as string | undefined;
        if (v !== "none") {
          groundSaved[id] = "visible";
          map.setLayoutProperty(id, "visibility", "none");
        }
      } else if (groundSaved[id]) {
        map.setLayoutProperty(id, "visibility", "visible");
        delete groundSaved[id];
      }
    }
  };

  const clear = (group: THREE.Group) => {
    for (const o of [...group.children]) {
      group.remove(o);
      const m = o as THREE.Mesh & { isInstancedMesh?: boolean };
      // Kit geometry is shared between builds; only what was made for this build is freed.
      if (m.isInstancedMesh) (m as unknown as THREE.InstancedMesh).dispose();
      else m.geometry?.dispose();
      props = props.filter((p) => p !== o);
      inks = inks.filter((p) => p !== o);
    }
  };

  const meshOf = (a: MeshArrays, mat: THREE.Material, order: number) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(a.position, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(a.normal, 3));
    g.setAttribute("color", new THREE.BufferAttribute(a.color, 3));
    const m = new THREE.Mesh(g, mat);
    m.renderOrder = order;
    m.frustumCulled = false;
    m.receiveShadow = true;
    return m;
  };

  /** One instanced draw per kit piece, straight from the worker's matrices. */
  const addPieces = (group: THREE.Group, pieces: Partial<Record<Piece, PieceArrays>>) => {
    for (const [piece, a] of Object.entries(pieces) as Array<[Piece, PieceArrays]>) {
      // On compact phones, wallMat paints procedural windows on every wall so thousands of 3D window meshes are skipped.
      if (compact && (piece === "window" || piece === "window_wide")) continue;
      const geo = kit?.get(piece);
      if (!geo || !a.colors.length) continue;
      const n = a.colors.length / 3;
      const mesh = new THREE.InstancedMesh(geo, toon, n);
      mesh.instanceMatrix = new THREE.InstancedBufferAttribute(a.matrices, 16);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(a.colors, 3);
      mesh.frustumCulled = false;
      mesh.renderOrder = 6;
      mesh.castShadow = piece === "tree" || piece === "water_tower" || piece === "lamp" || piece === "awning";
      mesh.receiveShadow = true;
      group.add(mesh);
      if (PROP_PIECES.has(piece)) props.push(mesh);
    }
  };

  const addInk = (group: THREE.Group, a: InkArrays) => {
    if (!a.start.length) return;
    const m = inkMesh(a, ink);
    group.add(m);
    inks.push(m);
  };

  /** The streets, every building's walls and roof, lamps, trees and their outlines, as the worker made them. */
  const applyBase = (b: BaseBuffers) => {
    clear(baseGroup);
    // Ground in painting order, none writing depth: sidewalk plate, lawns, roads, then markings.
    [b.plate, b.green, b.roads, b.markings].forEach((a, i) => baseGroup.add(meshOf(a, ground, i)));
    baseGroup.add(meshOf(b.kerbs, toon, 5));
    const walls = meshOf(b.walls, wallMat, 5);
    walls.castShadow = true;
    baseGroup.add(walls);
    if (kit) {
      addPieces(baseGroup, b.pieces);
      pendingBasePieces = null;
    } else {
      pendingBasePieces = b.pieces;
    }
    addInk(baseGroup, b.ink);
    haveBase = true;
    stats.baseBuilds++;
  };

  /** Windows, doors, shop fronts, signs and roof tanks near the walker. */
  const applyDetail = (d: DetailBuffers) => {
    clear(detailGroup);
    if (kit) {
      addPieces(detailGroup, d.pieces);
      pendingDetail = null;
    } else {
      pendingDetail = d;
    }
    // One painted cell per name, shared by every sign that shows it (a street's name is on many corners,
    // each blade has two faces); signs past the atlas's cells are left out, farthest first.
    const cellOf = new Map<string, number>();
    const signs = d.signs.filter((s) => {
      const key = `${s.cat}|${s.name}|${Math.round((s.w / s.h) * 4)}`;
      if (cellOf.has(key)) return true;
      if (cellOf.size >= SLOTS) return false;
      cellOf.set(key, cellOf.size);
      return true;
    });
    if (signs.length) {
      const target = ensureAtlas();
      target.g2d.clearRect(0, 0, target.size, target.size);
      const scale = target.size / 1024;
      if (scale !== 1) {
        target.g2d.save();
        target.g2d.scale(scale, scale);
      }
      const slot = new THREE.InstancedBufferAttribute(new Float32Array(signs.length * 2), 2);
      const sg = new THREE.PlaneGeometry(1, 1);
      sg.setAttribute("slot", slot);
      const sm = new THREE.InstancedMesh(sg, signMat, signs.length);
      const m4 = new THREE.Matrix4();
      const painted = new Set<number>();
      signs.forEach((s, i) => {
        const cell = cellOf.get(`${s.cat}|${s.name}|${Math.round((s.w / s.h) * 4)}`)!;
        if (!painted.has(cell)) {
          paintSign(target.g2d, cell, s.name, s.cat, s.w / s.h);
          painted.add(cell);
        }
        slot.setXY(i, cell % 2, Math.floor(cell / 2));
        // PlaneGeometry faces +Z: its X along the wall, Y up, Z out of the wall.
        m4.makeBasis(new THREE.Vector3(s.t[0] * s.w, s.t[1] * s.w, 0), new THREE.Vector3(0, 0, s.h), new THREE.Vector3(s.n[0], s.n[1], 0)).setPosition(s.p[0], s.p[1], s.p[2]);
        sm.setMatrixAt(i, m4);
      });
      if (scale !== 1) target.g2d.restore();
      sm.frustumCulled = false;
      sm.renderOrder = 7;
      target.atlas.needsUpdate = true;
      detailGroup.add(sm);
    }
    addInk(detailGroup, d.ink);
  };

  const flushPendingKit = () => {
    if (!kit || removed) return;
    let added = false;
    if (pendingBasePieces) {
      addPieces(baseGroup, pendingBasePieces);
      pendingBasePieces = null;
      added = true;
    }
    if (pendingDetail) {
      addPieces(detailGroup, pendingDetail.pieces);
      pendingDetail = null;
      added = true;
    }
    if (added) {
      setTier(stats.tier);
      map?.triggerRepaint();
    }
  };

  const onReply = (e: MessageEvent<PlanReply>) => {
    const r = e.data;
    if (r.type !== "plan" || removed) return;
    if (r.pending || !r.detail) {
      // Still fetching tiles for this anchor: the worker sends the plan by itself once they are in.
      inFlight = false;
      if (again) {
        again = false;
        request();
      }
      return;
    }
    const t0 = performance.now();
    const same = !!drawnAt && drawnAt.lng === r.at.lng && drawnAt.lat === r.at.lat;
    if (r.base) {
      applyBase(r.base);
      drawnAt = r.at;
      stats.at = r.at;
      frameAt(r.at);
      hideOldGround(r.at);
      rebuildRibbon();
      if (r.walls) setCelGround({ at: r.at, rings: r.walls.rings, segs: r.walls.segs });
      if (stats.active) hideOld(covers());
    }
    // Detail planned round an anchor no longer drawn would land in the wrong place.
    if (r.base || same) applyDetail(r.detail);
    stats.longestApplyMs = Math.max(stats.longestApplyMs, performance.now() - t0);
    appliedAt = performance.now();
    if (r.base) stats.buildMs = r.stats.baseMs;
    stats.detailMs = r.stats.detailMs;
    Object.assign(stats, { buildings: r.stats.buildings, pieces: r.stats.pieces, ink: r.stats.ink });
    if (!stats.ready && haveBase) {
      stats.ready = true;
      performance.mark("cel-city:built", { detail: { baseMs: stats.buildMs } });
    }
    setTier(stats.tier);
    inFlight = false;
    if (again) {
      again = false;
      request();
    }
    map.triggerRepaint();
  };

  /** MapLibre's loaded tiles of one source at one zoom (MapLibre keeps each tile's raw bytes). */
  const loaded = (src: string, z: number) => {
    const tm = (map as unknown as { style?: { tileManagers?: Record<string, { getIds(): string[]; getTileByID(id: string): { tileID: { canonical: TileId }; latestRawTileData?: ArrayBuffer } | undefined }> } }).style?.tileManagers?.[src];
    const out: Array<{ key: string; c: TileId; bytes: ArrayBuffer }> = [];
    for (const id of tm?.getIds() ?? []) {
      const tile = tm?.getTileByID(id);
      const c = tile?.tileID.canonical;
      if (c && c.z === z && tile?.latestRawTileData) out.push({ key: `${src}/${tileKey(c)}`, c, bytes: tile.latestRawTileData });
    }
    return out;
  };
  const hasNewTiles = (src: string, z: number) => loaded(src, z).some((t) => !sentTiles.has(t.key));
  /** Copies of the tiles MapLibre holds that the worker has not had yet; it ignores any outside the block. */
  const newTiles = (src: string, z: number): RawTile[] => {
    const out: RawTile[] = [];
    for (const t of loaded(src, z)) {
      if (sentTiles.has(t.key)) continue;
      sentTiles.add(t.key);
      // A copy the worker can own; MapLibre may hold the bytes as a view into a bigger buffer.
      const raw = t.bytes as ArrayBuffer | ArrayBufferView;
      const bytes = ArrayBuffer.isView(raw) ? new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength).slice().buffer : raw.slice(0);
      out.push({ ...t.c, bytes });
    }
    return out;
  };

  const eyeLngLat = () => cameraTransform(map)?.getCameraLngLat() ?? map.getCenter();
  const eyeLocal = (at: CelAnchor | null = drawnAt): Pt => {
    const ll = eyeLngLat();
    return at ? celLocal(ll.lng, ll.lat, at) : [0, 0];
  };
  const metresTo = (a: { lng: number; lat: number }) => Math.hypot(...celLocal(eyeLngLat().lng, eyeLngLat().lat, a));
  /** Whether the drawn plan reaches the camera with room to spare, so the cartoon city fills the view. */
  const covers = () => !!drawnAt && metresTo(drawnAt) < budget.zoneM - (compact ? 40 : 60);

  const getCityUrl = () => (map.getSource("city3d") as { url?: string } | undefined)?.url?.replace(/^pmtiles:\/\//, "");
  const getRoadUrl = () => {
    const src = map.getSource("openmaptiles") as { tiles?: string[] } | undefined;
    if (src?.tiles?.[0]) return src.tiles[0];
    const spec = map.getStyle()?.sources?.openmaptiles as { tiles?: string[] } | undefined;
    return spec?.tiles?.[0];
  };

  const ensureWorker = () => {
    if (worker) return worker;
    worker = new Worker(new URL("../celWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = onReply;
    const cityUrl = getCityUrl();
    if (cityUrl) {
      const warm: WarmRequest = { type: "warm", cityUrl };
      worker.postMessage(warm);
    }
    return worker;
  };

  const ensureKit = async () => {
    if (kit) return kit;
    kit = await loadCelKit();
    if (!removed && stats.active) flushPendingKit();
    return kit;
  };

  const cancelWarm = () => {
    if (!warmHandle) return;
    if (warmHandle.kind === "idle" && typeof cancelIdleCallback === "function") cancelIdleCallback(warmHandle.id);
    else clearTimeout(warmHandle.id);
    warmHandle = null;
  };

  const request = () => {
    if (!worker) return;
    if (inFlight) {
      again = true;
      return;
    }
    const city = newTiles("city3d", CITY_Z), roads = newTiles("openmaptiles", ROAD_Z);
    const cityUrl = getCityUrl();
    const roadUrl = getRoadUrl();
    lastRoadUrl = roadUrl;
    const ll = eyeLngLat();
    // Plan round a new grid point once the walker has wandered far enough from the last one.
    if (!askAt || metresTo(askAt) > budget.reanchorM) askAt = anchorNear(ll.lng, ll.lat);
    detailAt = { lng: ll.lng, lat: ll.lat };
    inFlight = true;
    const msg: PlanRequest = { type: "plan", id: nextId++, at: askAt, eye: eyeLocal(askAt), compact, cityUrl, roadUrl, city, roads };
    worker.postMessage(msg, [...city, ...roads].map((t) => t.bytes));
  };

  const start = () => {
    ensureWorker();
    if (stats.active && !haveBase && !inFlight) request();
    if (!kit) {
      void ensureKit().catch((err) => {
        console.warn("cartoon city kit failed to load", err);
      });
    }
  };

  const check = () => {
    if (!map) return;
    const c = map.getCenter();
    const want = !celSuppressed() && map.getZoom() >= MIN_ZOOM && inCelCoverage(c.lng, c.lat);
    if (want !== stats.active) {
      stats.active = want;
      // Today's buildings and ground stay until cartoon content is drawn here: switched off any sooner,
      // a first visit showed an empty grey street while the plan was still on its way (#341, Elmhurst Av).
      hideOld(want && covers());
      if (!want) {
        hideOldGround(null);
        setCelGround(null);
      }
      else if (drawnAt) hideOldGround(drawnAt);
      content.visible = want;
      if (want) {
        stats.activeAt = performance.now();
        stats.firstFrameAt = 0;
        if (getAmbient().eco && stats.tier !== "low") setTier("low");
        void start();
      }
      map.triggerRepaint();
    }
    if (!want || !worker) return;
    if (!kit) void start();
    hideOld(covers()); // the textured city's own visibility sync may have run since
    if (drawnAt) hideOldGround(drawnAt);
    if (map.isMoving()) return;
    const rebuildM = compact ? 45 : REBUILD_M;
    const moved = !detailAt || metresTo(detailAt) > rebuildM || (!!askAt && metresTo(askAt) > budget.reanchorM);
    const roadReadyNow = Boolean(!lastRoadUrl && getRoadUrl());
    // New tiles around the block go to the worker, which plans again by itself.
    if (moved || roadReadyNow || hasNewTiles("city3d", CITY_Z) || hasNewTiles("openmaptiles", ROAD_Z)) request();
  };

  return {
    id: CEL_LAYER,
    type: "custom",
    renderingMode: "3d",
    onAdd(m, gl) {
      map = m;
      renderer = sharedRenderer(m, gl);
      compact = isCompactDevice();
      budget = celBudgetFor(compact);
      if (compact) governor = frameGovernor(20, 8, 12);
      if (compact) farFade.value.set(0, 1);
      else farFade.value.set(budget.nearM - 5, budget.nearM + 15);
      stats.tier = startTier(compact);
      content.visible = false;
      map.on("moveend", check);
      map.on("idle", check);
      stopRibbonSub = onWalkRibbon(() => { rebuildRibbon(); map?.triggerRepaint(); });
      offSuppress = onCelSuppressed(() => check());
      offGhost = onCelGhost(syncGhost);
      syncGhost();
      if (import.meta.env.DEV || import.meta.env.VITE_E2E) {
        (window as unknown as { __celCity?: unknown }).__celCity = { stats, setTier,
          // A tier picked by hand (measurements, screenshots) stays: the governor stops judging.
          pinTier: (t: CelTier) => { pinned = true; setTier(t); } };
      }
      check();
      // Quietly pre-warm the worker, kit GLB, and PMTiles header once the map is idle inside NYC.
      const runWarm = () => {
        warmHandle = null;
        if (!map) return;
        const c = map.getCenter();
        if (!inCelCoverage(c.lng, c.lat)) return;
        ensureWorker();
        void ensureKit().catch(() => {});
      };
      if (typeof requestIdleCallback === "function") {
        warmHandle = { kind: "idle", id: requestIdleCallback(runWarm, { timeout: 2500 }) };
      } else {
        warmHandle = { kind: "timeout", id: window.setTimeout(runWarm, 1200) };
      }
    },
    onRemove() {
      removed = true;
      pendingBasePieces = null;
      pendingDetail = null;
      cancelWarm();
      map.off("moveend", check);
      map.off("idle", check);
      stopRibbonSub?.();
      stopRibbonSub = null;
      offSuppress?.();
      offSuppress = null;
      offGhost?.();
      offGhost = null;
      worker?.terminate();
      worker = null;
      if (stats.active) {
        hideOld(false);
        hideOldGround(null);
      }
      clear(baseGroup);
      clear(detailGroup);
      clear(ribbonGroup);
      for (const m of [toon, ground, wallMat, ink, signMat, ribbonMat, chevronMat]) m.dispose();
      atlas?.dispose();
      gradientMap.dispose();
    },
    render(gl, args) {
      const now = performance.now();
      if (!map.isMoving() && now - lastCheck > 1000) {
        lastCheck = now;
        check();
      }
      if (!stats.active || !haveBase || !drawnAt) return;
      // Frames while tiles load or a new plan is being uploaded say nothing about the device.
      const busy = now - appliedAt < 2000 || !map.areTilesLoaded();
      if (!pinned && !busy && governor(now) && stats.tier !== "low") {
        stats.steppedDown++;
        setTier(TIERS[TIERS.indexOf(stats.tier) + 1]);
      }
      // The sun by the real clock, read once a minute: a sun that moved a little every frame redrew the
      // whole shadow map every frame. Under the horizon a soft fixed light keeps the street readable.
      if (now - sunAt > 60_000) {
        sunAt = now;
        const pos = SunCalc.getPosition(new Date(), drawnAt?.lat ?? 40.7, drawnAt?.lng ?? -73.95);
        const alt = Math.max(pos.altitude, 0.35);
        day = pos.altitude > 0;
        sunDir.set(-Math.sin(pos.azimuth) * Math.cos(alt), -Math.cos(pos.azimuth) * Math.cos(alt), Math.sin(alt)).normalize();
        sun.intensity = (day ? 0.7 : 0.3) * LEGACY_LIGHT;
        hemi.intensity = (day ? 0.62 : 0.4) * LEGACY_LIGHT;
        sunMoved = true;
      }
      const cam = cameraTransform(map);
      const [ex, ey] = eyeLocal();
      eye.set(ex, ey, cam?.getCameraAltitude() ?? 0);
      if (sun.castShadow) {
        // The shadow map covers 280 m round the walker and follows in 40 m steps.
        const fx = Math.round(ex / 40) * 40, fy = Math.round(ey / 40) * 40;
        if (sunMoved || sun.target.position.x !== fx || sun.target.position.y !== fy) {
          sunMoved = false;
          sun.target.position.set(fx, fy, 0);
          sun.position.copy(sun.target.position).addScaledVector(sunDir, 300);
          sun.target.updateMatrixWorld();
          sun.updateMatrixWorld();
          shadowsDirty = true;
        }
      }
      (ink.uniforms.resolution.value as THREE.Vector2).set(gl.drawingBufferWidth, gl.drawingBufferHeight);
      (ink.uniforms.eye.value as THREE.Vector3).copy(eye);
      farEye.value.copy(eye);

      camera.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]).multiply(local);
      renderer.resetState();
      renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      // The shared renderer's shadow map is ours alone, and redrawn only when the sun or the city moved.
      const cs = sun.castShadow;
      if (cs) {
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFShadowMap;
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = shadowsDirty;
      }
      renderer.render(scene, camera);
      if (cs) {
        shadowsDirty = false;
        renderer.shadowMap.autoUpdate = true;
        renderer.shadowMap.enabled = false;
      }
      if (!stats.firstFrameAt) {
        stats.firstFrameAt = now;
        performance.mark("cel-city:first-frame");
      }
    },
  };
}
