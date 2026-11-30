/** Storefront signboards and facades at street level. */
import * as THREE from "three";
import { atlasCell, facadeCategory } from "../storefrontCategory";
import { cameraRay } from "../eyePick";
import { BASE_M, BOARD, boardOffset, FACADE_GAP_M, FACADE_H, facadeWidth, FLOOR_M, frontages, MAIN_PLATE_H, MIN_FRONT_M, pickSign, PLATE_H, signWidth, type StorefrontSign, WALL_GAP_M, wallFor } from "../storefrontPick";
import type { CustomLayerInterface } from "maplibre-gl";
import { MercatorCoordinate, type MapLibreMap, REBUILD_M, movedM, sharedRenderer } from "./core";

export const STOREFRONT_LAYER = "city3d-storefront-signs";
export const STOREFRONT_MIN_ZOOM = 17;
const RADIUS_M = 200;
const MAX = 64; // one 1024 x 1024 atlas: 2 x 32 slots of 512 x 32

export const SIGN_COLORS: Record<string, string> = {
  food: "#9a3412", shop: "#1e3a8a", health: "#047857", money: "#3f3f46", service: "#4c1d95", mall: "#111827",
};


// ---- Brand logos for the sign bands (server: OSM brand:wikidata → Wikidata P154, re-hosted in R2) ----

const logos = new Map<string, HTMLImageElement | null>();
/** A loaded logo image, or undefined while it loads (onLoad fires once ready), or null if none. */
function logoFor(s: StorefrontSign, onLoad: () => void): HTMLImageElement | null | undefined {
  const key = `${s.name}@${s.lng.toFixed(5)},${s.lat.toFixed(5)}`;
  if (logos.has(key)) return logos.get(key);
  logos.set(key, null);
  const img = new Image();
  img.onload = () => { logos.set(key, img); onLoad(); };
  img.src = `/api/v1/storefronts/logo?${new URLSearchParams({ name: s.name, lon: s.lng.toFixed(5), lat: s.lat.toFixed(5) })}`;
  return undefined;
}

/** Signs from the loaded tiles, nearest first, deduplicated across tile edges. */
export function nearbyStorefronts(map: MapLibreMap, radius = RADIUS_M, max = MAX): StorefrontSign[] {
  const { lng, lat } = map.getCenter();
  return signsNear(map, lng, lat, radius).slice(0, max);
}

/** Signs a browser test puts on the street (dev and the e2e build only): the e2e network has no city tiles. */
const testSigns = (): StorefrontSign[] =>
  (import.meta.env.DEV || import.meta.env.VITE_E2E) && typeof window !== "undefined" ? ((window as unknown as { __storefronts?: StorefrontSign[] }).__storefronts ?? []) : [];

function signsNear(map: MapLibreMap, lng: number, lat: number, radius: number): Array<StorefrontSign & { d: number }> {
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
  const seen = new Map<string, StorefrontSign & { d: number }>();
  const add = (p: Omit<StorefrontSign, "lng" | "lat">, x: number, y: number) => {
    const d = Math.hypot((x - lng) * kx, (y - lat) * 111_320);
    if (d > radius) return;
    const key = `${x.toFixed(7)},${y.toFixed(7)},${p.name}`;
    if (!seen.has(key)) seen.set(key, { ...p, lng: x, lat: y, d });
  };
  for (const s of testSigns()) add(s, s.lng, s.lat);
  if (map.getSource("city3d")) {
    for (const f of map.querySourceFeatures("city3d", { sourceLayer: "storefronts" })) {
      if (f.geometry.type !== "Point") continue;
      add(f.properties as Omit<StorefrontSign, "lng" | "lat">, f.geometry.coordinates[0], f.geometry.coordinates[1]);
    }
  }
  return new WallFinder(map).placeAll([...seen.values()]).sort((a, b) => a.d - b.d);
}

// ---- Shop fronts set into the walls as drawn ----

/** A shop's place on a drawn wall: facing, the wall's length, its start (lng, lat) and direction, and where the shop's point falls along it. */
type Wall = { brg: number; w: number; key: string; a: [number, number]; u: [number, number]; t: number };
/** Placed shops by name and point; a miss is retried a few seconds later, once more buildings load. */
const placed = new Map<string, Wall | number>();
const RETRY_MS = 5000;
const edgeKey = (a: [number, number], b: [number, number]) => `${a[0]},${a[1]}|${b[0]},${b[1]}`;

/**
 * Puts each ground-floor shop front on the building wall MapLibre draws (storefrontPick `wallFor`):
 * the same wall within 2 m, or, for a shop the tiles left on a sliver of wall, the nearest real one.
 * The shops on one wall then share it (`frontages`), so each front is as wide as its own frontage.
 * The buildings are read once per call, and only when a shop has not been placed yet.
 */
class WallFinder {
  private raw: number[][][] | null = null;
  constructor(private map: MapLibreMap) {}

  placeAll<T extends StorefrontSign>(signs: T[]): T[] {
    const walls = signs.map((s) => this.wall(s));
    const byWall = new Map<string, number[]>();
    walls.forEach((w, i) => { if (w) byWall.set(w.key, [...(byWall.get(w.key) ?? []), i]); });
    const out = [...signs];
    for (const idx of byWall.values()) {
      const w0 = walls[idx[0]]!;
      const share = frontages(idx.map((i) => walls[i]!.t), w0.w);
      idx.forEach((i, k) => {
        const w = walls[i]!, { width, mid } = share[k];
        const kx = 111_320 * Math.cos((w.a[1] * Math.PI) / 180);
        out[i] = { ...signs[i], brg: w.brg, w: w.w, fw: width, lng: w.a[0] + (w.u[0] * mid) / kx, lat: w.a[1] + (w.u[1] * mid) / 111_320 };
      });
    }
    return out;
  }

  private wall(s: StorefrontSign): Wall | null {
    if (s.fl || s.main) return null;
    const key = `${s.name}@${s.lng.toFixed(7)},${s.lat.toFixed(7)}`;
    let hit = placed.get(key);
    if (hit === undefined || (typeof hit === "number" && performance.now() - hit > RETRY_MS)) {
      hit = this.find(s) ?? performance.now();
      placed.set(key, hit);
    }
    return typeof hit === "number" ? null : hit;
  }

  private find(s: StorefrontSign): Wall | null {
    if (!this.map.getSource("city3d")) return null;
    const kx = 111_320 * Math.cos((s.lat * Math.PI) / 180);
    const local = ([x, y]: number[]): [number, number] => [(x - s.lng) * kx, (y - s.lat) * 111_320];
    if (!this.raw) {
      this.raw = [];
      for (const f of this.map.querySourceFeatures("city3d", { sourceLayer: "buildings" })) {
        const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [];
        for (const poly of polys) this.raw.push(poly[0]);
      }
    }
    const near = this.raw.filter((r) => r.some(([x, y]) => Math.abs((x - s.lng) * kx) < 40 && Math.abs((y - s.lat) * 111_320) < 40));
    if (!near.length) return null;
    const rings = near.map((r) => r.map(local));
    // A tile clips footprints along its own north-south and east-west edges: those are not walls.
    const clipped = new Set<string>();
    near.forEach((r, k) => {
      for (let i = 1; i < r.length; i++) {
        if (Math.abs(r[i][0] - r[i - 1][0]) < 1e-9 || Math.abs(r[i][1] - r[i - 1][1]) < 1e-9) clipped.add(edgeKey(rings[k][i - 1], rings[k][i]));
      }
    });
    const cut = (a: [number, number], b: [number, number]) => clipped.has(edgeKey(a, b));
    const need = facadeWidth(s);
    const w = (s.w ?? 8) < MIN_FRONT_M ? wallFor([0, 0], rings, need, cut, 8) : wallFor([0, 0], rings, need, cut, 2, s.brg);
    if (!w) return null;
    // The same wall reached from another shop's point is the same pair of map coordinates.
    const ra = near[w.ring][w.edge - 1], rb = near[w.ring][w.edge];
    const key = `${ra[0].toFixed(7)},${ra[1].toFixed(7)}|${rb[0].toFixed(7)},${rb[1].toFixed(7)}`;
    return { brg: w.brg, w: w.w, key, a: [s.lng + w.a[0] / kx, s.lat + w.a[1] / 111_320], u: w.u, t: w.t };
  }
}

/**
 * The shop a street-level tap at screen pixel (x, y) lands on: the sign plate, shop front or directory
 * board its ray passes through, among the signs that are drawn. `maxT` is how far the ray gets before
 * a wall stops it (metres), so a shop is not picked through a building in front of it.
 */
export function storefrontOnRay(map: MapLibreMap, x: number, y: number, maxT = Infinity): StorefrontSign | null {
  const ray = cameraRay(map, x, y);
  return ray ? pickSign(ray, nearbyStorefronts(map), maxT) : null;
}

/** The directory (main) sign nearest a clicked ground point, for the panel. */
export function directoryAt(map: MapLibreMap, lng: number, lat: number): StorefrontSign | null {
  if (map.getZoom() < STOREFRONT_MIN_ZOOM) return null;
  return signsNear(map, lng, lat, 25).find((s) => s.main === 1) ?? null;
}

/**
 * Paints one sign into its 512 x 32 atlas cell. The cell is stretched over a plate `sx` times wider
 * per pixel than it is tall (16 x height / width), so text and logo are drawn `sx` times wider here
 * to come out at their natural shape; a long name shrinks to fit instead of being squeezed.
 */
function drawSlot(g: CanvasRenderingContext2D, i: number, s: StorefrontSign, logo: HTMLImageElement | null | undefined, sx: number) {
  const x = (i % 2) * 512, y = Math.floor(i / 2) * 32;
  g.fillStyle = SIGN_COLORS[s.cat] ?? SIGN_COLORS.service;
  g.fillRect(x, y, 512, 32);
  g.strokeStyle = "rgba(255,255,255,0.55)";
  g.lineWidth = 2;
  g.strokeRect(x + 3, y + 3, 506, 26);
  g.fillStyle = "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const text = s.main ? s.name.toUpperCase() : s.name;
  // A brand logo sits on a white square at the left of the band, the name beside it.
  const tile = logo ? Math.min(26 * sx, 200) : 0;
  const pad = logo ? tile + 8 : 0;
  if (logo) {
    g.fillStyle = "#fff";
    g.fillRect(x + 4, y + 3, tile, 26);
    const k = Math.min((tile - 2) / (logo.width * sx), 24 / logo.height);
    const lw = logo.width * k * sx, lh = logo.height * k;
    g.drawImage(logo, x + 4 + tile / 2 - lw / 2, y + 16 - lh / 2, lw, lh);
    g.fillStyle = "#fff";
  }
  let size = 22;
  do g.font = `600 ${size}px "Helvetica Neue", Arial, sans-serif`;
  while (g.measureText(text).width * sx > 480 - pad && (size -= 1) > 7);
  g.save();
  g.translate(x + 256 + pad / 2, y + 17);
  g.scale(sx, 1);
  g.fillText(text, 0, 0);
  g.restore();
}

export function createStorefrontLayer(): CustomLayerInterface {
  let map: MapLibreMap;
  let renderer: THREE.WebGLRenderer;
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1024;
  const g = canvas.getContext("2d")!;
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  // Mipmapped and anisotropic: without them a sign down the block shimmered as you walked, its letters
  // sampled a few texels apart. The chain is rebuilt only when the set of signs changes.
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  const uv = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.setAttribute("slot", uv);
  // Polygon offset pulls the sign and the shop front ahead of the wall they lie on in the depth test,
  // so they never shimmer against it when the camera moves; the sign is pulled further than the front.
  const material = new THREE.MeshBasicMaterial({ map: atlas, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  // Each instance samples its own 512 x 32 cell of the atlas.
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 slot;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvMapUv = vec2((slot.x + uv.x) * 0.5, 1.0 - (slot.y + 1.0 - uv.y) / 32.0);");
  };
  const mesh = new THREE.InstancedMesh(geometry, material, MAX);
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  // Ground-floor shop fronts behind the bands: one atlas (5 x 2 categories),
  // one instanced draw, a per-shop tint so a block never looks cloned.
  const facadeTex = new THREE.TextureLoader().load("/textures/storefront-atlas.png", () => map?.triggerRepaint());
  facadeTex.colorSpace = THREE.SRGBColorSpace;
  const cell = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
  const facadeGeo = new THREE.PlaneGeometry(1, 1);
  facadeGeo.setAttribute("cell", cell);
  const facadeMat = new THREE.MeshBasicMaterial({ map: facadeTex, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  facadeMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 cell;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvMapUv = vec2((cell.x + uv.x) / 5.0, 1.0 - (cell.y + 1.0 - uv.y) / 2.0);");
  };
  const facades = new THREE.InstancedMesh(facadeGeo, facadeMat, MAX);
  facades.frustumCulled = false;
  facades.count = 0;
  scene.add(facades);
  let origin = new MercatorCoordinate(0, 0, 0);
  let scale = 1;
  let shown = "";
  let lastCheck = 0;
  let builtAt = { lng: 0, lat: 0 };
  let builtZoom = -1;
  const onData = (e: { sourceId?: string; isSourceLoaded?: boolean }) => {
    if (e.sourceId === "city3d" && e.isSourceLoaded) refresh();
  };

  const refresh = () => {
    const c = map.getCenter();
    builtAt = { lng: c.lng, lat: c.lat };
    builtZoom = map.getZoom();
    if (builtZoom < STOREFRONT_MIN_ZOOM) {
      if (mesh.count || facades.count || shown) {
        mesh.count = 0;
        facades.count = 0;
        shown = "";
      }
      return;
    }
    // A main (mall / many-shop) sign also gets a small "Directory" board beside it.
    const signs = nearbyStorefronts(map).flatMap((s): Array<StorefrontSign & { dx?: number; z?: number }> =>
      s.main ? [s, { ...s, name: "Directory", main: 0, sw: BOARD.w, dx: boardOffset(s), z: BOARD.z }] : [s],
    ).slice(0, MAX);
    // Real size at eye level; from higher up a 0.8 m plate is 2-4 px, so it
    // grows to stay about 14 px tall and readable (#67).
    const mpp = (78_271.517 * Math.cos((c.lat * Math.PI) / 180)) / 2 ** builtZoom;
    const grow = Math.min(6, Math.max(1, (mpp * 14) / PLATE_H));
    const logoOf = (s: StorefrontSign) => (s.main || s.name === "Directory" ? null : logoFor(s, () => { shown = ""; refresh(); }));
    const key = `${grow.toFixed(1)}|` + signs.map((s) => `${s.lng},${s.lat},${logoOf(s) ? 1 : 0}`).join("|");
    if (key === shown) return;
    shown = key;
    origin = MercatorCoordinate.fromLngLat(c, 0);
    scale = origin.meterInMercatorCoordinateUnits();
    const kx = 111_320 * Math.cos((c.lat * Math.PI) / 180);
    g.clearRect(0, 0, canvas.width, canvas.height);
    const m = new THREE.Matrix4();
    let nf = 0;
    signs.forEach((s, i) => {
      const b = (s.brg * Math.PI) / 180;
      const n = new THREE.Vector3(Math.sin(b), Math.cos(b), 0);
      const t = new THREE.Vector3(-Math.cos(b), Math.sin(b), 0);
      const h = (s.main ? MAIN_PLATE_H : PLATE_H) * grow;
      const w = (s.dx ? BOARD.w : signWidth(s)) * Math.min(grow, 2); // the Directory board keeps its own size
      drawSlot(g, i, s, logoOf(s), (16 * h) / w);
      uv.setXY(i, i % 2, Math.floor(i / 2));
      const zc = Math.max(s.z ?? BASE_M + s.fl * FLOOR_M, h / 2 + 0.3);
      const pos = new THREE.Vector3((s.lng - c.lng) * kx, (s.lat - c.lat) * 111_320, zc)
        .addScaledVector(n, WALL_GAP_M * grow)
        .addScaledVector(t, (s.dx ?? 0) * grow);
      m.makeBasis(t.clone().multiplyScalar(w), new THREE.Vector3(0, 0, h), n).setPosition(pos);
      mesh.setMatrixAt(i, m);
      // Ground-floor shop front under a ground-floor band (not the directory board).
      if (!s.fl && !s.dx && s.name !== "Directory" && grow < 1.5) {
        const fw = facadeWidth(s);
        const [cx, cy] = atlasCell(facadeCategory(s.kind, s.cat));
        cell.setXY(nf, cx, cy);
        const fpos = new THREE.Vector3((s.lng - c.lng) * kx, (s.lat - c.lat) * 111_320, FACADE_H / 2).addScaledVector(n, FACADE_GAP_M);
        m.makeBasis(t.clone().multiplyScalar(fw), new THREE.Vector3(0, 0, FACADE_H), n).setPosition(fpos);
        facades.setMatrixAt(nf, m);
        facades.setColorAt(nf, new THREE.Color().setScalar(0.92 + ((i * 7) % 17) / 100)); // ±8%, so a block never looks cloned
        nf++;
      }
    });
    facades.count = nf;
    facades.instanceMatrix.needsUpdate = true;
    if (facades.instanceColor) facades.instanceColor.needsUpdate = true;
    cell.needsUpdate = true;
    mesh.count = signs.length;
    mesh.instanceMatrix.needsUpdate = true;
    uv.needsUpdate = true;
    atlas.needsUpdate = true;
    // refresh runs on moveend/idle, after the last frame: without a repaint the
    // new signs never reached the screen until the next camera move (#67).
    map.triggerRepaint();
  };
  // jumpTo fires moveend every frame. Plates depend on where you stand and the zoom, not the bearing.
  const onMove = () => {
    const z = map.getZoom();
    if (z < STOREFRONT_MIN_ZOOM) {
      if (shown || mesh.count || facades.count) refresh();
      return;
    }
    if (shown && Math.abs(z - builtZoom) < 0.05 && movedM(map.getCenter(), builtAt) < REBUILD_M) return;
    refresh();
  };

  return {
    id: STOREFRONT_LAYER,
    type: "custom",
    renderingMode: "3d",
    onAdd(m, gl) {
      map = m;
      renderer = sharedRenderer(m, gl);
      const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      atlas.anisotropy = aniso;
      facadeTex.anisotropy = aniso;
      map.on("moveend", onMove);
      map.on("idle", refresh);
      map.on("sourcedata", onData);
      refresh();
    },
    onRemove() {
      map.off("moveend", onMove);
      map.off("idle", refresh);
      map.off("sourcedata", onData);
      geometry.dispose();
      material.dispose();
      atlas.dispose();
      facadeGeo.dispose();
      facadeMat.dispose();
      facadeTex.dispose();
    },
    render(_gl, args) {
      // Animated layers (weather, hazards) keep the map from ever going idle,
      // so also re-check the loaded tiles about once a second while drawing.
      const now = performance.now();
      if (now - lastCheck > 1000) {
        lastCheck = now;
        refresh();
      }
      if (!mesh.count && !facades.count) return;
      const l = new THREE.Matrix4().makeTranslation(origin.x, origin.y, origin.z ?? 0).scale(new THREE.Vector3(scale, -scale, scale));
      camera.projectionMatrix = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]).multiply(l);
      renderer.resetState();
      renderer.render(scene, camera);
    },
  };
}

// ---- Hero landmarks (glTF) ----
