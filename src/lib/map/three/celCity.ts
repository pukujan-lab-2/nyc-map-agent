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
import { CEL, SHOP } from "../celPalette";
import { CEL_PILOT, CEL_ZONE_M, PROP_PIECES, celLocal, inCelZone, planBase, planDetail, type CelBase, type CelBuildingIn, type CelRoadIn, type CelTreeIn, type P3, type Piece, type Placement, type Pt } from "../celCityPlan";
import { MercatorCoordinate, type MapLibreMap, LEGACY_LIGHT, sharedRenderer } from "./core";
import { STOREFRONT_LAYER, nearbyStorefronts } from "./storefronts";
import { cameraTransform } from "../cameraTransform";
import { CEL_KIT_VERSION } from "../celKitVersion";

export const CEL_LAYER = "city3d-cel";
const CEL_KIT_URL = `/models/cel-kit/cel-kit.glb?v=${CEL_KIT_VERSION}`;
const CEL_KIT_CACHE = "cel-kit";
const MIN_ZOOM = 16;
const REBUILD_M = 30;
const KERB_H = 0.15;
/** The textured city's layers the cartoon city stands in for near the pilot block. */
const OLD_EXTRUSIONS = ["city3d-walls", "city3d-roofs", "city3d-storefront", "city3d-props"] as const;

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
  /** How many times the streets and buildings were planned (once per visit, plus when new tiles arrive). */
  baseBuilds: number;
}

// ---- Colours: the palette is sRGB, three's lighting works in linear ----

const lin = (hex: number) => new THREE.Color().setHex(hex).convertSRGBToLinear();

function toonGradient(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([95, 175, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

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
      width: { value: 2.2 },
      eye: { value: new THREE.Vector3() },
      color: { value: lin(CEL.ink) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 instanceStart;
      attribute vec3 instanceEnd;
      uniform vec2 resolution;
      uniform float width;
      uniform vec3 eye;
      void main() {
        vec4 a = projectionMatrix * modelViewMatrix * vec4(instanceStart, 1.0);
        vec4 b = projectionMatrix * modelViewMatrix * vec4(instanceEnd, 1.0);
        // Cut the segment where it passes behind the eye.
        float eps = 1e-5 * max(abs(a.w), abs(b.w)) + 1e-9;
        if (a.w < eps && b.w < eps) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        if (a.w < eps) a = mix(a, b, (eps - a.w) / (b.w - a.w));
        if (b.w < eps) b = mix(b, a, (eps - b.w) / (a.w - b.w));
        vec2 dir = (b.xy / b.w - a.xy / a.w) * resolution;
        float l = length(dir);
        dir = l > 1e-6 ? dir / l : vec2(1.0, 0.0);
        vec3 mid = mix(instanceStart, instanceEnd, position.x);
        float px = width * clamp(30.0 / max(distance(mid, eye), 1.0), 0.45, 1.0);
        vec2 off = vec2(-dir.y, dir.x) * position.y + dir * (position.x * 2.0 - 1.0);
        vec4 p = position.x < 0.5 ? a : b;
        p.xy += off * px / resolution * p.w;
        p.z -= 0.0008 * p.w;
        gl_Position = p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      void main() { gl_FragColor = vec4(color, 1.0); }`,
  });
}

function inkMesh(segs: Array<[P3, P3]>, mat: THREE.ShaderMaterial): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const a = new Float32Array(segs.length * 3), b = new Float32Array(segs.length * 3);
  segs.forEach(([p, q], i) => {
    a.set(p, i * 3);
    b.set(q, i * 3);
  });
  g.setAttribute("instanceStart", new THREE.InstancedBufferAttribute(a, 3));
  g.setAttribute("instanceEnd", new THREE.InstancedBufferAttribute(b, 3));
  g.instanceCount = segs.length;
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = 20;
  return m;
}

// ---- Geometry from the plan ----

/** Flat polygons (convex or star-shaped from their first point) at height z, one colour each. */
function flatMesh(polys: Array<{ pts: Pt[]; color: number }>, z: number): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], nor: number[] = [];
  for (const { pts, color } of polys) {
    const c = lin(color);
    for (let i = 1; i < pts.length - 1; i++) {
      for (const p of [pts[0], pts[i], pts[i + 1]]) {
        pos.push(p[0], p[1], z);
        nor.push(0, 0, 1);
        col.push(c.r, c.g, c.b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Every building's walls and roof in one geometry, coloured per building. */
function buildingMesh(plan: CelBase): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], nor: number[] = [];
  const tri = (p: number[][], n: number[], c: THREE.Color) => {
    for (const v of p) {
      pos.push(v[0], v[1], v[2]);
      nor.push(n[0], n[1], n[2]);
      col.push(c.r, c.g, c.b);
    }
  };
  for (const b of plan.buildings) {
    const wall = lin(b.wall), roof = lin(b.roof);
    const r = b.ring;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], c = r[(i + 1) % r.length];
      const dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1;
      const n = [dy / l, -dx / l, 0];
      tri([[a[0], a[1], b.base], [c[0], c[1], b.base], [c[0], c[1], b.h]], n, wall);
      tri([[a[0], a[1], b.base], [c[0], c[1], b.h], [a[0], a[1], b.h]], n, wall);
    }
    const contour = r.map(([x, y]) => new THREE.Vector2(x, y));
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      tri([[r[i][0], r[i][1], b.h], [r[j][0], r[j][1], b.h], [r[k][0], r[k][1], b.h]], [0, 0, 1], roof);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Kerb stones: the face toward the road and the top, KERB_H tall and 0.25 m deep. */
function kerbMesh(plan: CelBase): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const c = lin(CEL.curb);
  const quad = (q: number[][], n: number[]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...q[i]);
      nor.push(...n);
      col.push(c.r, c.g, c.b);
    }
  };
  for (const [a, b, n] of plan.kerbs) {
    const a2 = [a[0] + n[0] * 0.25, a[1] + n[1] * 0.25], b2 = [b[0] + n[0] * 0.25, b[1] + n[1] * 0.25];
    quad([[a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], KERB_H], [a[0], a[1], KERB_H]], [-n[0], -n[1], 0]);
    quad([[a[0], a[1], KERB_H], [b[0], b[1], KERB_H], [b2[0], b2[1], KERB_H], [a2[0], a2[1], KERB_H]], [0, 0, 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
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

function startTier(): CelTier {
  if (getAmbient().eco) return "low";
  const nav = navigator as Navigator & { deviceMemory?: number };
  if ((nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 3) return "lite";
  return "full";
}

/**
 * Watches the gaps between frames while the map is moving and says when the device is not keeping up:
 * after the first frames (which build shaders), a run of 45 frames averaging over 22 ms (under about 45
 * a second). Gaps of half a second or more are a pause or a hidden tab, not the device's pace.
 */
function frameGovernor(slowMs = 22): (now: number) => boolean {
  let last = 0, seen = 0, sum = 0, n = 0;
  return (now) => {
    const gap = now - last;
    last = now;
    if (++seen <= 30 || gap <= 0 || gap >= 500) return false;
    sum += gap;
    if (++n < 45) return false;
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
    if (/^(road|bridge|tunnel)_/.test(id)) last = i;
  });
  return last >= 0 ? order[last + 1] : order.find((id) => id.startsWith("building"));
}

/** The tiles around the block in view now. MapLibre lets go of tiles behind the camera, so this changes as you turn. */
function tilesInView(map: MapLibreMap): string[] {
  const managers = (map as unknown as { style?: { tileManagers?: Record<string, { getVisibleCoordinates?: () => Array<{ canonical: { x: number; y: number; z: number } }> }> } }).style?.tileManagers;
  const keys: string[] = [];
  for (const src of ["city3d", "openmaptiles"]) {
    for (const { canonical: t } of managers?.[src]?.getVisibleCoordinates?.() ?? []) {
      const n = 2 ** t.z;
      const lng = (x: number) => (x / n) * 360 - 180;
      const lat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
      const [x0, y1] = celLocal(lng(t.x), lat(t.y)), [x1, y0] = celLocal(lng(t.x + 1), lat(t.y + 1));
      const dx = Math.max(x0, 0, -x1), dy = Math.max(y0, 0, -y1);
      if (Math.hypot(dx, dy) < CEL_ZONE_M + 300) keys.push(`${src}/${t.z}/${t.x}/${t.y}`);
    }
  }
  return keys;
}

// ---- The layer ----

export function createCelCityLayer(): CustomLayerInterface {
  let map: MapLibreMap;
  let renderer: THREE.WebGLRenderer;
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const gradientMap = toonGradient();
  const toon = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap });
  // The ground is seen from above only; double-sided so a polygon's winding never hides it.
  const ground = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap, depthWrite: false, side: THREE.DoubleSide });
  const ink = inkMaterial();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const g2d = canvas.getContext("2d")!;
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  const signMat = new THREE.MeshBasicMaterial({ map: atlas, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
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
  const origin = MercatorCoordinate.fromLngLat(CEL_PILOT, 0);
  const scale = origin.meterInMercatorCoordinateUnits();
  const local = new THREE.Matrix4().makeTranslation(origin.x, origin.y, origin.z ?? 0).scale(new THREE.Vector3(scale, -scale, scale));
  const content = new THREE.Group();
  const baseGroup = new THREE.Group(), detailGroup = new THREE.Group();
  content.add(baseGroup, detailGroup);
  scene.add(content);
  let props: THREE.Object3D[] = [];
  let inks: THREE.Mesh[] = [];
  let base: CelBase | null = null;
  let detailAt: Pt | null = null;
  let building = false;
  let dirtyTiles = false;
  let replan = false, newTileAt = 0, plannedAt = 0;
  let replanTimer: ReturnType<typeof setTimeout> | undefined;
  // Everything read so far, kept across rebuilds: a tile that slipped out of view still has its
  // buildings drawn, and only a tile never seen before is worth planning the city again.
  const seenTiles = new Set<string>();
  const kept = { buildings: new Map<string, CelBuildingIn>(), roads: new Map<string, CelRoadIn>(), trees: new Map<string, CelTreeIn>() };
  let shadowsDirty = true;
  let lastCheck = 0;
  let saved: { signs?: string } = {};
  const governor = frameGovernor();
  const sunDir = new THREE.Vector3(0, 0, 1), eye = new THREE.Vector3();
  let sunAt = -Infinity, sunMoved = true, day = true, pinned = false;
  const stats: CelStats = { tier: "full", active: false, buildMs: 0, detailMs: 0, buildings: 0, pieces: 0, ink: 0, firstFrameAt: 0, activeAt: 0, steppedDown: 0, baseBuilds: 0 };

  const setTier = (t: CelTier) => {
    stats.tier = t;
    sun.castShadow = t === "full";
    for (const o of inks) o.visible = t !== "low";
    for (const p of props) p.visible = t !== "low";
    for (const m of [toon, ground]) m.needsUpdate = true;
    shadowsDirty = true;
    map?.triggerRepaint();
  };

  /** The textured city's walls, roofs, fronts and props step aside while the cartoon city is here. */
  const hideOld = (on: boolean) => {
    for (const id of OLD_EXTRUSIONS) if (map.getLayer(id)) map.setPaintProperty(id, "fill-extrusion-opacity", on ? 0 : 1);
    if (map.getLayer(STOREFRONT_LAYER)) {
      if (on) {
        const v = map.getLayoutProperty(STOREFRONT_LAYER, "visibility") as string | undefined;
        if (v !== "none") saved.signs = v ?? "visible";
        map.setLayoutProperty(STOREFRONT_LAYER, "visibility", "none");
      } else if (saved.signs) {
        map.setLayoutProperty(STOREFRONT_LAYER, "visibility", saved.signs as "visible");
        saved = {};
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

  const near = (p: number[]) => Math.hypot(...celLocal(p[0], p[1])) < CEL_ZONE_M + 400;
  const read = () => {
    for (const f of map.querySourceFeatures("city3d", { sourceLayer: "buildings" })) {
      const p = f.properties as { h?: number; base?: number; facade?: string; store?: number };
      const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [];
      for (const poly of polys) {
        const ring = poly[0] as Pt[];
        if (!ring.length || !near(ring[0])) continue;
        const key = `${ring.length}|${ring[0][0].toFixed(7)},${ring[0][1].toFixed(7)}|${ring[1]?.[0].toFixed(7)}|${p.h}|${p.base ?? 0}`;
        if (!kept.buildings.has(key)) kept.buildings.set(key, { ring, h: Number(p.h ?? 0), base: Number(p.base ?? 0), facade: p.facade, store: p.store });
      }
    }
    if (map.getSource("openmaptiles")) {
      for (const f of map.querySourceFeatures("openmaptiles", { sourceLayer: "transportation" })) {
        const p = f.properties as { class?: string; oneway?: number; ramp?: number; brunnel?: string };
        const lines = f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.type === "MultiLineString" ? f.geometry.coordinates : [];
        for (const line of lines as Pt[][]) {
          if (!line.some(near)) continue;
          const a = line[0], b = line[line.length - 1];
          const key = `${p.class}|${line.length}|${a[0].toFixed(7)},${a[1].toFixed(7)}|${b[0].toFixed(7)},${b[1].toFixed(7)}`;
          if (!kept.roads.has(key)) kept.roads.set(key, { line, cls: p.class ?? "", oneway: Number(p.oneway ?? 0), ramp: Number(p.ramp ?? 0), brunnel: p.brunnel });
        }
      }
    }
    // Trees: the census trunk under each canopy; the tallest canopy around it sets the size.
    const trunks: Pt[] = [], tops: Array<{ c: Pt; top: number }> = [];
    for (const f of map.querySourceFeatures("city3d", { sourceLayer: "props" })) {
      const p = f.properties as { kind?: string; height?: number };
      if (f.geometry.type !== "Polygon" || (p.kind !== "trunk" && p.kind !== "canopy")) continue;
      const r = f.geometry.coordinates[0];
      const c: Pt = [r.reduce((s, q) => s + q[0], 0) / r.length, r.reduce((s, q) => s + q[1], 0) / r.length];
      if (Math.hypot(...celLocal(c[0], c[1])) > CEL_ZONE_M) continue;
      if (p.kind === "trunk") trunks.push(c);
      else tops.push({ c, top: Number(p.height ?? 7) });
    }
    for (const [lng, lat] of trunks) {
      const key = `${lng.toFixed(6)},${lat.toFixed(6)}`;
      if (kept.trees.has(key)) continue;
      const crowns = tops.filter((t) => Math.abs(t.c[0] - lng) < 3e-5 && Math.abs(t.c[1] - lat) < 3e-5);
      kept.trees.set(key, { lng, lat, top: crowns.length ? Math.max(...crowns.map((t) => t.top)) : undefined });
    }
    return { buildings: [...kept.buildings.values()], roads: [...kept.roads.values()], trees: [...kept.trees.values()] };
  };

  /** One instanced draw per kit piece. */
  const addPieces = (group: THREE.Group, kit: Map<string, THREE.BufferGeometry>, pieces: Placement[]) => {
    const byPiece = new Map<Piece, Placement[]>();
    for (const p of pieces) {
      const list = byPiece.get(p.piece);
      if (list) list.push(p);
      else byPiece.set(p.piece, [p]);
    }
    const m4 = new THREE.Matrix4();
    const white = new THREE.Color(1, 1, 1);
    for (const [piece, list] of byPiece) {
      const geo = kit.get(piece);
      if (!geo) continue;
      const mesh = new THREE.InstancedMesh(geo, toon, list.length);
      list.forEach((pl, i) => {
        const t = new THREE.Vector3(pl.t[0] * pl.s[0], pl.t[1] * pl.s[0], 0);
        const up = new THREE.Vector3(0, 0, pl.s[1]);
        const n = new THREE.Vector3(pl.n[0] * pl.s[2], pl.n[1] * pl.s[2], 0);
        m4.makeBasis(t, up, n).setPosition(pl.p[0], pl.p[1], pl.p[2]);
        mesh.setMatrixAt(i, m4);
        mesh.setColorAt(i, pl.tint === undefined ? white : lin(pl.tint));
      });
      mesh.frustumCulled = false;
      mesh.renderOrder = 6;
      mesh.castShadow = piece === "tree" || piece === "water_tower" || piece === "lamp" || piece === "awning";
      mesh.receiveShadow = true;
      group.add(mesh);
      if (PROP_PIECES.has(piece)) props.push(mesh);
    }
  };

  const addInk = (group: THREE.Group, segs: Array<[P3, P3]>) => {
    if (!segs.length) return;
    const m = inkMesh(segs, ink);
    group.add(m);
    inks.push(m);
  };

  /** The streets, every building's walls and roof, lamps, trees and their outlines: once per visit, again when tiles arrive. */
  const buildBase = (kit: Map<string, THREE.BufferGeometry>) => {
    const t0 = performance.now();
    base = planBase(read());
    clear(baseGroup);
    dirtyTiles = false;
    const plate = new THREE.Mesh(flatMesh([{ pts: base.plate, color: CEL.walk }], KERB_H), ground);
    const roads = new THREE.Mesh(flatMesh(base.roads.map((pts) => ({ pts, color: CEL.road })), 0), ground);
    const marks = new THREE.Mesh(flatMesh(base.markings.map((m) => ({ pts: m.pts, color: m.yellow ? CEL.centre : CEL.stripe })), 0), ground);
    [plate, roads, marks].forEach((m, i) => {
      m.renderOrder = i;
      m.receiveShadow = true;
      m.frustumCulled = false;
      baseGroup.add(m);
    });
    const kerbs = new THREE.Mesh(kerbMesh(base), toon);
    const walls = new THREE.Mesh(buildingMesh(base), toon);
    for (const m of [kerbs, walls]) {
      m.renderOrder = 5;
      m.frustumCulled = false;
      m.receiveShadow = true;
      baseGroup.add(m);
    }
    walls.castShadow = true;
    addPieces(baseGroup, kit, base.pieces);
    addInk(baseGroup, base.ink);
    stats.buildMs = performance.now() - t0;
    stats.baseBuilds++;
    stats.buildings = base.buildings.length;
    shadowsDirty = true;
  };

  /** Windows, doors, shop fronts, signs and roof tanks for the buildings near the walker. */
  const buildDetail = (kit: Map<string, THREE.BufferGeometry>, eye: Pt) => {
    if (!base) return;
    const t0 = performance.now();
    const d = planDetail(base, nearbyStorefronts(map, 220, 64), eye);
    clear(detailGroup);
    detailAt = eye;
    addPieces(detailGroup, kit, d.pieces);
    g2d.clearRect(0, 0, 1024, 1024);
    const signs = d.signs.slice(0, SLOTS);
    if (signs.length) {
      const slot = new THREE.InstancedBufferAttribute(new Float32Array(signs.length * 2), 2);
      const sg = new THREE.PlaneGeometry(1, 1);
      sg.setAttribute("slot", slot);
      const sm = new THREE.InstancedMesh(sg, signMat, signs.length);
      const m4 = new THREE.Matrix4();
      signs.forEach((s, i) => {
        paintSign(g2d, i, s.name, s.cat, s.w / s.h);
        slot.setXY(i, i % 2, Math.floor(i / 2));
        // PlaneGeometry faces +Z: its X along the wall, Y up, Z out of the wall.
        m4.makeBasis(new THREE.Vector3(s.t[0] * s.w, s.t[1] * s.w, 0), new THREE.Vector3(0, 0, s.h), new THREE.Vector3(s.n[0], s.n[1], 0)).setPosition(s.p[0], s.p[1], s.p[2]);
        sm.setMatrixAt(i, m4);
      });
      sm.frustumCulled = false;
      sm.renderOrder = 7;
      atlas.needsUpdate = true;
      detailGroup.add(sm);
    }
    addInk(detailGroup, d.ink);
    stats.detailMs = performance.now() - t0;
    stats.pieces = (base.pieces.length) + d.pieces.length;
    stats.ink = base.ink.length + d.ink.length;
    shadowsDirty = true;
  };

  const eyeLocal = (): Pt => {
    const ll = cameraTransform(map)?.getCameraLngLat() ?? map.getCenter();
    return celLocal(ll.lng, ll.lat);
  };

  const build = async () => {
    if (building) return;
    building = true;
    try {
      const kit = await loadCelKit();
      if (!stats.active) return;
      if (!base || replan) {
        buildBase(kit);
        plannedAt = performance.now();
      }
      buildDetail(kit, eyeLocal());
      if (!stats.ready) {
        stats.ready = true;
        performance.mark("cel-city:built", { detail: { baseMs: stats.buildMs, detailMs: stats.detailMs } });
      }
      setTier(stats.tier);
    } catch (err) {
      console.warn("cartoon city failed to build", err);
    } finally {
      building = false;
    }
  };

  const check = () => {
    if (!map) return;
    const c = map.getCenter();
    const want = map.getZoom() >= MIN_ZOOM && inCelZone(c.lng, c.lat);
    if (want !== stats.active) {
      stats.active = want;
      hideOld(want);
      content.visible = want;
      if (want) {
        stats.activeAt = performance.now();
        stats.firstFrameAt = 0;
        if (getAmbient().eco && stats.tier !== "low") setTier("low");
      }
      map.triggerRepaint();
    }
    if (!want) return;
    hideOld(true); // the textured city's own visibility sync may have run since
    for (const t of tilesInView(map)) {
      if (seenTiles.has(t)) continue;
      seenTiles.add(t);
      dirtyTiles = true;
      newTileAt = performance.now();
    }
    const eye = eyeLocal();
    const moved = !detailAt || Math.hypot(eye[0] - detailAt[0], eye[1] - detailAt[1]) > REBUILD_M;
    // Tiles arrive in bursts: plan again once they have stopped coming for a moment, and not too often,
    // because each plan is a long task on a slow phone. The first plan never waits.
    const now = performance.now();
    replan = dirtyTiles && (!base || (now - newTileAt > 1500 && now - plannedAt > 5000));
    if ((moved || replan || !base) && !building) void build().then(() => map.triggerRepaint());
    // A map at rest draws no frames, so come back for a waiting plan.
    else if (dirtyTiles && !replanTimer) replanTimer = setTimeout(() => {
      replanTimer = undefined;
      check();
    }, 1600);
  };

  return {
    id: CEL_LAYER,
    type: "custom",
    renderingMode: "3d",
    onAdd(m, gl) {
      map = m;
      renderer = sharedRenderer(m, gl);
      atlas.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      stats.tier = startTier();
      content.visible = false;
      map.on("moveend", check);
      map.on("idle", check);
      if (import.meta.env.DEV || import.meta.env.VITE_E2E) {
        (window as unknown as { __celCity?: unknown }).__celCity = { stats, setTier, rebuild: () => { base = null; detailAt = null; check(); },
          kept: () => ({ buildings: kept.buildings.size, roads: kept.roads.size, trees: kept.trees.size, tiles: seenTiles.size }),
          // A tier picked by hand (measurements, screenshots) stays: the governor stops judging.
          pinTier: (t: CelTier) => { pinned = true; setTier(t); } };
      }
      check();
    },
    onRemove() {
      map.off("moveend", check);
      map.off("idle", check);
      clearTimeout(replanTimer);
      if (stats.active) hideOld(false);
      clear(baseGroup);
      clear(detailGroup);
      for (const m of [toon, ground, ink, signMat]) m.dispose();
      atlas.dispose();
      gradientMap.dispose();
    },
    render(gl, args) {
      const now = performance.now();
      if (now - lastCheck > 1000) {
        lastCheck = now;
        check();
      }
      if (!stats.active || !base) return;
      if (!pinned && governor(now) && stats.tier !== "low") {
        stats.steppedDown++;
        setTier(TIERS[TIERS.indexOf(stats.tier) + 1]);
      }
      // The sun by the real clock, read once a minute: a sun that moved a little every frame redrew the
      // whole shadow map every frame. Under the horizon a soft fixed light keeps the street readable.
      if (now - sunAt > 60_000) {
        sunAt = now;
        const pos = SunCalc.getPosition(new Date(), CEL_PILOT.lat, CEL_PILOT.lng);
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
      (ink.uniforms.resolution.value as THREE.Vector2).set(gl.drawingBufferWidth, gl.drawingBufferHeight);
      (ink.uniforms.eye.value as THREE.Vector3).copy(eye);

      camera.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]).multiply(local);
      renderer.resetState();
      renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      // The shared renderer's shadow map is ours alone, and redrawn only when the sun or the city moved.
      renderer.shadowMap.enabled = sun.castShadow;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = sun.castShadow && shadowsDirty;
      renderer.render(scene, camera);
      if (sun.castShadow) shadowsDirty = false;
      renderer.shadowMap.autoUpdate = true;
      renderer.shadowMap.enabled = false;
      if (!stats.firstFrameAt) {
        stats.firstFrameAt = now;
        performance.mark("cel-city:first-frame");
      }
    },
  };
}
