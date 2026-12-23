/**
 * Chungmuro-style open architectural 3D station builder for Three.js.
 *
 * Reads a `nyc-station-schematic.v1` blueprint (floor polygons, stair/elevator connectors,
 * platform edges, tracks, and turn-by-turn walks) and raises it into a crisp, sunlit,
 * architectural 3D station with soft shadows, recessed trackbeds, detailed trains, sleek
 * floor-hugging route ribbons, and Google-Maps-style North-up / Follow-heading camera math.
 *
 * Coordinate convention:
 *   Blueprint: x = east (m), y = north (m), z = up (m, 0 = street, negative = underground)
 *   Three.js:  X = east,     Y = up,        Z = -north (so -Z is true North)
 */
import * as THREE from "three";
import { buildFigure, signMesh, turnstile, wallTexture, dispose } from "./dollhouse";

type P2 = [number, number];
type P3 = [number, number, number];

type SchematicFloor = { id: string; kind: string; points: P2[] };
type SchematicLine = { id: string; kind: string; from: P2; to: P2 };
type SchematicPoint = { id: string; kind: string; color?: string; at: P2 };

type SchematicLevel = {
  id: string;
  name: string;
  depth_m: number;
  floors?: SchematicFloor[];
  floor_polygons?: SchematicFloor[];
  lines?: SchematicLine[];
  points?: SchematicPoint[];
  edges?: Array<[number, number, number, number, number]>;
  track?: { at: P3; angle: number };
};

type SchematicConnector = {
  id: string;
  kind: "stairs" | "escalator" | "elevator";
  equipment_id?: string;
  from_level: string;
  to_level: string;
  from?: P2;
  to?: P2;
  at?: P2;
  width_m?: number;
};

type SchematicWalk = {
  id: string;
  label: string;
  exit?: [number, number];
  path: P3[];
  cues?: string[];
};

export type StationSchematic = {
  schema: string;
  id?: string;
  station: string;
  stop_id?: string;
  origin?: [number, number];
  lines?: Array<[string, string] | string>;
  transfers?: Array<[string, string]>;
  toward?: string;
  street?: string;
  levels: SchematicLevel[];
  connectors?: SchematicConnector[];
  walks?: SchematicWalk[];
  routes?: Array<{
    id: string;
    name?: string;
    waypoints: Array<{ level: string; at: P2; label?: string }>;
  }>;
};

export type NormalizedRoute = {
  id: string;
  label: string;
  points: Array<{ x: number; y: number; z: number; level: string; label: string }>;
  steps: Array<{ start: number; end: number; progress: number; connector?: SchematicConnector }>;
};

export type SampledRider = {
  x: number;
  y: number;
  z: number;
  /** Compass heading in radians: 0 = North (+y), +PI/2 = East (+x). */
  heading: number;
  level: string;
  stepLabel: string;
  step: number;
  remainingM: number;
  totalM: number;
};

const ROUTE_COLORS: Record<string, string> = {
  M: "#ff6319",
  R: "#fccc0a",
  N: "#fccc0a",
  Q: "#fccc0a",
  W: "#fccc0a",
  "4": "#00933c",
  "5": "#00933c",
  "6": "#00933c",
  L: "#a7a9ac",
};

/** Blueprint (x east, y north, z up) -> Three.js (X east, Y up, Z south). */
export const toThree = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, z, -y);

/** Shortest signed angle difference from `a` to `b` in [-PI, PI]. */
export function angleDiff(a: number, b: number): number {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function extractRoutes(s: StationSchematic): NormalizedRoute[] {
  const levelByDepth = [...s.levels].sort((a, b) => b.depth_m - a.depth_m);
  const depthOf = new Map(s.levels.map((l) => [l.id, l.depth_m]));
  const nearestLevel = (z: number) => {
    let best = levelByDepth[0]?.id ?? "B1";
    let bestD = Infinity;
    for (const lv of levelByDepth) {
      const d = Math.abs(lv.depth_m - z);
      if (d < bestD) {
        bestD = d;
        best = lv.id;
      }
    }
    return best;
  };

  const routes = s.walks?.length ? s.walks.map((w) => ({
    id: w.id,
    label: w.label,
    points: w.path.map(([x, y, z], i) => ({
      x, y, z, level: nearestLevel(z), label: w.cues?.[i] ?? "Follow the path",
    })),
  })) : (s.routes ?? []).map((r) => ({
    id: r.id,
    label: r.name ?? r.id,
    points: r.waypoints.map((wp) => ({
      x: wp.at[0], y: wp.at[1], z: depthOf.get(wp.level) ?? 0,
      level: wp.level, label: wp.label ?? "Follow the path",
    })),
  }));

  return routes.filter((r) => r.points.length > 1).map((route) => {
    // Group each floor walk and each vertical ride into separate preview steps.
    // The display's exploded height must never change the playback timeline.
    const steps: NormalizedRoute["steps"] = [];
    const pts = route.points;
    for (let start = 0; start < pts.length - 1;) {
      let end = start + 1;
      const a = pts[start], b = pts[end];
      let connector: SchematicConnector | undefined;
      if (a.level === b.level) {
        while (pts[end + 1]?.level === a.level) end++;
      } else {
        connector = s.connectors?.find((c) => {
          const from = c.at ?? c.from, to = c.at ?? c.to;
          return c.from_level === a.level && c.to_level === b.level &&
            from?.[0] === a.x && from[1] === a.y && to?.[0] === b.x && to[1] === b.y;
        });
      }
      steps.push({ start, end, connector, progress: 0 });
      start = end;
    }
    steps.push({ start: pts.length - 1, end: pts.length - 1, progress: 1 });
    steps.forEach((step, i) => { step.progress = i / (steps.length - 1); });
    return { ...route, steps };
  });
}

export function sampleRouteAt(route: NormalizedRoute, t: number, spread = 1): SampledRider {
  const { points, steps } = route;
  const cursor = Math.min(1, Math.max(0, t)) * (steps.length - 1);
  const step = Math.floor(cursor);
  const { start, end } = steps[step];
  const distance = (i: number) => {
    const a = points[i], b = points[i + 1];
    return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  };
  let totalM = 0, before = 0, length = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const d = distance(i);
    totalM += d;
    if (i < start) before += d;
    else if (i < end) length += d;
  }
  let i = start;
  // Let the lift accelerate away from a landing and brake at the next one.
  const phase = cursor - step;
  const traveled = length * (steps[step].connector?.kind === "elevator"
    ? THREE.MathUtils.smoothstep(phase, 0, 1) : phase);
  let offset = traveled;
  while (i + 1 < end && offset >= distance(i)) offset -= distance(i++);
  const a = points[i], b = points[i + 1] ?? a;
  const u = i === end ? 0 : offset / (distance(i) || 1);
  // Carry the approach heading through a vertical shaft and onto the final landing.
  let heading = 0;
  for (let j = Math.min(i, points.length - 2); j >= 0; j--) {
    const dx = points[j + 1].x - points[j].x, dy = points[j + 1].y - points[j].y;
    if (Math.hypot(dx, dy) > 0.001) { heading = Math.atan2(dx, dy); break; }
  }
  return {
    x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u,
    z: (a.z + (b.z - a.z) * u) * spread, heading, step,
    level: a.level, stepLabel: a.label, remainingM: Math.max(0, totalM - before - traveled), totalM,
  };
}

function schematicBounds(s: StationSchematic): { center: P3; radius: number } {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const lv of s.levels) {
    minZ = Math.min(minZ, lv.depth_m);
    maxZ = Math.max(maxZ, lv.depth_m);
    for (const fl of lv.floors ?? lv.floor_polygons ?? []) {
      for (const [x, y] of fl.points) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  }
  if (!Number.isFinite(minX)) return { center: [0, 0, -4], radius: 20 };
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const cz = (minZ + maxZ) / 2;
  const radius = Math.max(12, Math.hypot(maxX - minX, maxY - minY) * 0.55);
  return { center: [cx, cy, cz], radius };
}

type BuiltSchematicScene = {
  root: THREE.Group;
  bounds: { center: P3; radius: number };
  setSpread: (spread: number) => void;
  setRoute: (route: NormalizedRoute, spread: number) => void;
  updateRider: (rider: SampledRider, progress: number, spread: number, explore?: boolean) => void;
  dispose: () => void;
};

/** Create a clean flat architectural ribbon mesh following 3D polyline points. */
function makeRouteRibbon(pts: THREE.Vector3[], width: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const dir = new THREE.Vector3();
    if (i < pts.length - 1) dir.subVectors(pts[i + 1], p);
    else dir.subVectors(p, pts[i - 1]);
    dir.y = 0;
    if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
    dir.normalize();
    const right = new THREE.Vector3().crossVectors(dir, up).normalize().multiplyScalar(width / 2);

    positions.push(p.x - right.x, p.y, p.z - right.z);
    positions.push(p.x + right.x, p.y, p.z + right.z);
    if (i > 0) {
      const b = (i - 1) * 2;
      indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Build a sleek Chungmuro-style multi-car NYC subway train with windows, doors, and line stripe. */
function makeSubwayTrain(stripeColor: string, track: <T extends { dispose: () => void }>(x: T) => T): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = track(new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.35, metalness: 0.25 }));
  const roofMat = track(new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.55, metalness: 0.15 }));
  const windowMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.2, metalness: 0.4 }));
  const stripeMat = track(new THREE.MeshStandardMaterial({ color: stripeColor, roughness: 0.4 }));
  const underMat = track(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 }));

  const carLen = 13.5;
  const gap = 0.45;
  for (let c = 0; c < 2; c++) {
    const cx = (c - 0.5) * (carLen + gap);
    const car = new THREE.Group();
    car.position.x = cx;

    const under = new THREE.Mesh(track(new THREE.BoxGeometry(carLen - 0.4, 0.35, 2.2)), underMat);
    under.position.y = 0.2;
    car.add(under);

    const hull = new THREE.Mesh(track(new THREE.BoxGeometry(carLen, 2.35, 2.55)), bodyMat);
    hull.position.y = 1.5;
    hull.castShadow = true;
    hull.receiveShadow = true;
    car.add(hull);

    const roof = new THREE.Mesh(track(new THREE.BoxGeometry(carLen - 0.1, 0.22, 2.35)), roofMat);
    roof.position.y = 2.76;
    car.add(roof);

    // Line-color accent band on both sides
    const stripe = new THREE.Mesh(track(new THREE.BoxGeometry(carLen + 0.04, 0.28, 2.58)), stripeMat);
    stripe.position.y = 1.15;
    car.add(stripe);

    // Recessed dark window bands on both sides
    for (let w = -2; w <= 2; w++) {
      const win = new THREE.Mesh(track(new THREE.BoxGeometry(1.75, 0.72, 2.59)), windowMat);
      win.position.set(w * 2.45, 1.88, 0);
      car.add(win);
    }

    group.add(car);
  }
  return group;
}

export function buildSchematicScene(s: StationSchematic): BuiltSchematicScene {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  const bounds = schematicBounds(s);
  const depthOf = new Map(s.levels.map((l) => [l.id, l.depth_m]));

  // Crisp Chungmuro architectural materials
  const floorMat = (kind: string) =>
    track(
      new THREE.MeshStandardMaterial({
        color:
          kind === "street"
            ? 0xf3f2ed
            : kind === "platform"
              ? 0xe4e6ea
              : kind === "passage"
                ? 0xeaecef
                : 0xedeff2,
        roughness: 0.9,
        metalness: 0.02,

      }),
    );

  const edgeLineMat = track(new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.7 }));
  const yellowMat = track(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.5 }));
  const stairTreadMat = track(new THREE.MeshStandardMaterial({ color: 0xdbe0e6, roughness: 0.75 }));
  const stairNosingMat = track(new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.6 }));
  const stairWallMat = track(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.85 }));
  const handrailMat = track(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.35, metalness: 0.6 }));
  const elevMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      roughness: 0.35,
      metalness: 0.08,
      transparent: true,
      opacity: 0.52,
    }),
  );
  const elevEdgeMat = track(new THREE.LineBasicMaterial({ color: 0x15803d }));
  const gateMat = track(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.35 }));
  const gateTopMat = track(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.5 }));
  const trackBedMat = track(new THREE.MeshStandardMaterial({ color: 0x262b35, roughness: 0.95 }));
  const railMat = track(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.7 }));
  const pinkMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x1361c9,
      side: THREE.DoubleSide,
      depthTest: false,
    }),
  );
  const pinkGlowMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x73b6ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.35,
      depthTest: false,
    }),
  );

  // Illustrative fittings follow the Union Square blueprint in local metres.
  // Use the same Z-up signs and fare equipment as the station walkthrough.
  function dressFloor(floor: THREE.Group) {
    const fittings = new THREE.Group();
    fittings.rotation.x = -Math.PI / 2;
    floor.add(fittings);
    const box = (x: number, y: number, z: number, w: number, d: number, h: number, color: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), new THREE.MeshStandardMaterial({ color }));
      mesh.position.set(x, y, z);
      fittings.add(mesh);
      return mesh;
    };
    function board(x: number, y: number, angle: number, text: string, lines = false) {
      const bullets: Array<[string, string]> = [..."NQRW"].map((line) => [line, "#fccc0a"]);
      const sign = signMesh([{ text }, lines ? { bullets, text: "Uptown" } : null], [], false, false);
      sign.position.set(x, y, 2.15);
      sign.rotation.z = angle;
      fittings.add(sign);
    }
    if (floor.name === "B2") {
      for (let y = 0; y <= 60; y += 6) {
        box(0.8, y, 1.6, 0.42, 0.42, 3.2, 0x176060);
        box(0.8, y, 0.2, 0.6, 0.6, 0.4, 0x374151);
        for (const side of [-1, 1]) board(0.8, y + side * 0.24, side === 1 ? Math.PI : 0, "14 St–Union Sq", true);
      }
    } else if (floor.name === "B1") {
      for (const y of [-5, 4]) {
        const wall = box(-25, y, 1.5, 30, 0.2, 3, 0xffffff);
        wall.material.map = wallTexture();
        wall.material.map.repeat.set(50, 1);
        for (const x of [-34, -24, -14]) board(x, y + (y > 0 ? -0.12 : 0.12), y > 0 ? 0 : Math.PI, "14 St–Union Sq", true);
      }
      for (const y of [-3, -1.5, 1.5, 3]) {
        const gate = turnstile().group;
        gate.rotation.z = Math.PI / 2;
        gate.position.set(-32, y, 0);
        fittings.add(gate);
      }
      for (let y = 4; y <= 26; y += 5) {
        for (const x of [-6, -1]) box(x, y, 1.5, 0.35, 0.35, 3, 0x176060);
      }
      board(-1, 19, 0, "Elevator EL219", true);
      board(-35, 2, -Math.PI / 2, "Exit · EL217");
    } else if (floor.name === "S0") {
      board(-38, 2.3, Math.PI / 2, "14 St–Union Sq", true);
      for (const x of [-39.2, -36.8]) {
        for (const y of [-0.2, 2.2]) box(x, y, 1.25, 0.12, 0.12, 2.5, 0x28585a);
        box(x, 1, 2.5, 0.15, 2.6, 0.18, 0x28585a);
      }
    }
    // The floor fade below clones materials. Retain the originals for disposal.
    fittings.traverse((obj) => {
      if (obj instanceof THREE.Mesh) track(obj.material as THREE.Material);
    });
    disposables.push({ dispose: () => dispose(fittings) });
  }

  const levelGroups: Array<{ group: THREE.Group; baseDepth: number }> = [];

  for (const lv of s.levels) {
    const g = new THREE.Group();
    g.name = lv.id;
    g.position.y = lv.depth_m;
    root.add(g);
    levelGroups.push({ group: g, baseDepth: lv.depth_m });
    if (s.id === "union-sq" && typeof document !== "undefined") dressFloor(g);

    for (const fl of lv.floors ?? lv.floor_polygons ?? []) {
      if (fl.points.length < 3) continue;
      const shape = new THREE.Shape();
      fl.points.forEach(([x, y], i) => {
        if (i === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      });
      shape.closePath();

      const slabH = fl.kind === "platform" ? 0.85 : 0.22;
      const geo = track(new THREE.ExtrudeGeometry(shape, { depth: slabH, bevelEnabled: false }));
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, -slabH, 0);

      const mesh = new THREE.Mesh(geo, floorMat(fl.kind));
      mesh.receiveShadow = true;
      mesh.castShadow = fl.kind !== "street";
      g.add(mesh);

      const edges = new THREE.LineSegments(track(new THREE.EdgesGeometry(geo, 28)), edgeLineMat);
      g.add(edges);
    }

    // Recessed dark trackbed trench when tracks are present on this level
    const trackLines = (lv.lines ?? []).filter((l) => l.kind === "track");
    if (trackLines.length > 0) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const tl of trackLines) {
        minX = Math.min(minX, tl.from[0], tl.to[0]);
        maxX = Math.max(maxX, tl.from[0], tl.to[0]);
        minY = Math.min(minY, tl.from[1], tl.to[1]);
        maxY = Math.max(maxY, tl.from[1], tl.to[1]);
      }
      const bedW = maxX - minX;
      const bedD = maxY - minY + 3.2;
      const bed = new THREE.Mesh(track(new THREE.BoxGeometry(bedW, 0.25, bedD)), trackBedMat);
      bed.position.set((minX + maxX) / 2, -0.95, -((minY + maxY) / 2));
      bed.receiveShadow = true;
      g.add(bed);
    }

    // Platform yellow safety strips
    for (const e of lv.edges ?? []) {
      const [x1, y1, x2, y2] = e;
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 0.1) continue;
      const strip = new THREE.Mesh(track(new THREE.BoxGeometry(len, 0.03, 0.34)), yellowMat);
      strip.position.set((x1 + x2) / 2, 0.018, -(y1 + y2) / 2);
      strip.rotation.y = Math.atan2(y2 - y1, x2 - x1);
      g.add(strip);
    }

    for (const ln of lv.lines ?? []) {
      const [x1, y1] = ln.from, [x2, y2] = ln.to;
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 0.05) continue;
      const ang = Math.atan2(y2 - y1, x2 - x1);
      if (ln.kind === "platform_edge") {
        const strip = new THREE.Mesh(track(new THREE.BoxGeometry(len, 0.03, 0.34)), yellowMat);
        strip.position.set((x1 + x2) / 2, 0.018, -(y1 + y2) / 2);
        strip.rotation.y = ang;
        g.add(strip);
      } else if (ln.kind === "fare_gates") {
        const count = Math.max(4, Math.round(len / 0.65));
        for (let i = 0; i < count; i++) {
          const u = (i + 0.5) / count;
          const gx = x1 + (x2 - x1) * u;
          const gy = y1 + (y2 - y1) * u;
          const gate = new THREE.Mesh(track(new THREE.BoxGeometry(0.95, 0.92, 0.22)), gateMat);
          gate.position.set(gx, 0.46, -gy);
          gate.rotation.y = ang + Math.PI / 2;
          gate.castShadow = true;
          g.add(gate);

          const cap = new THREE.Mesh(track(new THREE.BoxGeometry(0.97, 0.07, 0.24)), gateTopMat);
          cap.position.set(gx, 0.95, -gy);
          cap.rotation.y = ang + Math.PI / 2;
          g.add(cap);
        }
      } else if (ln.kind === "track") {
        for (const off of [-0.55, 0.55]) {
          const nx = (-(y2 - y1) / len) * off;
          const ny = ((x2 - x1) / len) * off;
          const rail = new THREE.Mesh(track(new THREE.BoxGeometry(len, 0.07, 0.07)), railMat);
          rail.position.set((x1 + x2) / 2 + nx, -0.78, -((y1 + y2) / 2 + ny));
          rail.rotation.y = ang;
          g.add(rail);
        }
      }
    }

    // Proportioned NYC columns with base plates & wooden benches
    for (const pt of lv.points ?? []) {
      if (pt.kind === "column") {
        const colMat = track(new THREE.MeshStandardMaterial({ color: pt.color || "#1d4ed8", roughness: 0.45, metalness: 0.2 }));
        const col = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 2.2, 0.28)), colMat);
        col.position.set(pt.at[0], 1.1, -pt.at[1]);
        col.castShadow = true;
        g.add(col);
        const base = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.1, 0.42)), gateMat);
        base.position.set(pt.at[0], 0.05, -pt.at[1]);
        g.add(base);
      } else if (pt.kind === "bench") {
        const benchMat = track(new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.75 }));
        const bench = new THREE.Mesh(track(new THREE.BoxGeometry(2.6, 0.48, 0.6)), benchMat);
        bench.position.set(pt.at[0], 0.24, -pt.at[1]);
        bench.castShadow = true;
        g.add(bench);
      }
    }
  }

  // Architectural staircases & green elevator shafts
  const connectorGroup = new THREE.Group();
  root.add(connectorGroup);

  function rebuildConnectors(spread: number) {
    while (connectorGroup.children.length) {
      const ch = connectorGroup.children.pop()!;
      if ((ch as THREE.Mesh).geometry) (ch as THREE.Mesh).geometry.dispose();
    }
    for (const c of s.connectors ?? []) {
      const firstMesh = connectorGroup.children.length;
      const z1 = (depthOf.get(c.from_level) ?? 0) * spread;
      const z2 = (depthOf.get(c.to_level) ?? 0) * spread;
      const w = c.width_m ?? 2.2;

      if ((c.kind === "stairs" || c.kind === "escalator") && c.from && c.to) {
        const [x1, y1] = c.from, [x2, y2] = c.to;
        const dx = x2 - x1, dy = y2 - y1;
        const run = Math.hypot(dx, dy) || 1;
        const dz = z2 - z1;
        const slopeLen = Math.hypot(run, dz);
        const yawAng = Math.atan2(dy, dx);
        const pitchAng = Math.atan2(dz, run);

        // Smooth sloped architectural stair carriage
        const carriage = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.26, w), stairTreadMat);
        carriage.position.set((x1 + x2) / 2, (z1 + z2) / 2 - 0.14, -(y1 + y2) / 2);
        carriage.rotation.order = "YXZ";
        carriage.rotation.y = yawAng;
        carriage.rotation.z = pitchAng;
        carriage.castShadow = true;
        carriage.receiveShadow = true;
        connectorGroup.add(carriage);

        // Crisp step nosing lines along the slope
        const steps = 16;
        for (let i = 1; i < steps; i++) {
          const f = i / steps;
          const sx = x1 + dx * f;
          const sy = y1 + dy * f;
          const sz = z1 + dz * f;
          const nosing = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, w - 0.16), stairNosingMat);
          nosing.position.set(sx, sz + 0.01, -sy);
          nosing.rotation.y = yawAng;
          connectorGroup.add(nosing);
        }

        // Sleek architectural side parapet walls + metallic handrails
        const nx = (-dy / run) * (w / 2 + 0.06);
        const ny = (dx / run) * (w / 2 + 0.06);
        for (const side of [-1, 1]) {
          const wall = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.85, 0.12), stairWallMat);
          wall.position.set((x1 + x2) / 2 + nx * side, (z1 + z2) / 2 + 0.35, -((y1 + y2) / 2 + ny * side));
          wall.rotation.order = "YXZ";
          wall.rotation.y = yawAng;
          wall.rotation.z = pitchAng;
          wall.castShadow = true;
          connectorGroup.add(wall);

          const rail = new THREE.Mesh(new THREE.BoxGeometry(slopeLen + 0.1, 0.06, 0.08), handrailMat);
          rail.position.set((x1 + x2) / 2 + nx * side, (z1 + z2) / 2 + 0.82, -((y1 + y2) / 2 + ny * side));
          rail.rotation.order = "YXZ";
          rail.rotation.y = yawAng;
          rail.rotation.z = pitchAng;
          connectorGroup.add(rail);
        }
      } else if (c.kind === "elevator" && c.at) {
        const zLo = Math.min(z1, z2);
        const zHi = Math.max(z1, z2);
        const h = Math.max(0.5, zHi - zLo);
        const box = new THREE.BoxGeometry(w, h, w);
        const shaft = new THREE.Mesh(box, elevMat);
        shaft.position.set(c.at[0], zLo + h / 2, -c.at[1]);
        connectorGroup.add(shaft);

        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box), elevEdgeMat);
        edges.position.copy(shaft.position);
        connectorGroup.add(edges);
      }
      for (const mesh of connectorGroup.children.slice(firstMesh)) mesh.name = c.id;
    }
  }

  // Sleek animated subway train
  const trackLevel = s.levels.find((l) => l.track) ?? s.levels[s.levels.length - 1];
  const primaryLine = s.lines?.[0];
  const primaryColor = Array.isArray(primaryLine)
    ? primaryLine[1]
    : ROUTE_COLORS[primaryLine ?? "M"] ?? "#ff6319";

  const trainGroup = makeSubwayTrain(primaryColor, track);
  root.add(trainGroup);
  const trackAnchor = trackLevel?.track ?? { at: [10, 3.9, (trackLevel?.depth_m ?? -3.68) - 0.8] as P3, angle: 0 };

  // Keep the route on the active floor.
  const routeGroup = new THREE.Group();
  routeGroup.renderOrder = 10;
  root.add(routeGroup);

  // The existing station figure is Z-up. This scene uses Three's Y-up coordinates.
  const riderGroup = new THREE.Group();
  const { group: figure, stride } = buildFigure();
  figure.rotation.x = -Math.PI / 2;
  figure.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    track(part.geometry);
    track(part.material as THREE.Material);

  });
  riderGroup.add(figure);
  const ring = new THREE.Mesh(
    track(new THREE.RingGeometry(0.62, 0.74, 36)),
    track(new THREE.MeshBasicMaterial({ color: 0x2267db, side: THREE.DoubleSide, transparent: true })),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.16;
  ring.renderOrder = 20;
  riderGroup.add(ring);
  riderGroup.name = "rider";
  root.add(riderGroup);

  let currentRoute: NormalizedRoute | null = null;
  let visibleStep = -1;
  routeGroup.name = "path";
  connectorGroup.name = "connections";
  trainGroup.name = "train";

  function setRoute(route: NormalizedRoute, spread: number) {
    currentRoute = route;
    drawPath(-1, spread);
  }

  function drawPath(step: number, spread: number) {
    visibleStep = step;
    const route = currentRoute!;
    const part = route.steps[step];
    const points = part ? route.points.slice(part.start, part.end + 1) : route.points;
    while (routeGroup.children.length) {
      const ch = routeGroup.children.pop()!;
      if ((ch as THREE.Mesh).geometry) (ch as THREE.Mesh).geometry.dispose();
    }
    if (points.length < 2 || part?.connector?.kind === "elevator") return;
    const pts = points.map((p) => toThree(p.x, p.y, p.z * spread + 0.12));
    const ribbonW = Math.max(0.28, Math.min(0.75, bounds.radius / 55));
    const glow = new THREE.Mesh(makeRouteRibbon(pts, ribbonW * 2.1), pinkGlowMat);
    glow.renderOrder = 10;
    const core = new THREE.Mesh(makeRouteRibbon(pts, ribbonW), pinkMat);
    core.renderOrder = 11;
    routeGroup.add(glow);
    routeGroup.add(core);
  }

  function setSpread(spread: number) {
    for (const item of levelGroups) {
      item.group.position.y = item.baseDepth * spread;
    }
    rebuildConnectors(spread);
    if (currentRoute) drawPath(visibleStep, spread);
  }

  // Each floor needs its own opacity, even where the original scene shares materials.
  // Only the floors fade. Keep the shaft and rider visible throughout the ride.
  function floorFade(group: THREE.Group) {
    const copies = new Map<THREE.Material, THREE.Material>();
    const copy = (source: THREE.Material) => {
      let mat = copies.get(source);
      if (!mat) {
        mat = track(source.clone());
        copies.set(source, mat);
      }
      return mat;
    };
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        const material = obj.material as THREE.Material | THREE.Material[];
        obj.material = Array.isArray(material) ? material.map(copy) : copy(material);
      }
    });
    let previous = 1;
    return (amount: number) => {
      group.visible = amount > 0;
      if (previous === amount) return;
      previous = amount;
      for (const [source, mat] of copies) {
        mat.opacity = source.opacity * amount;
        mat.transparent = source.transparent || amount < 1;
        mat.depthWrite = source.depthWrite && amount === 1;
      }
    };
  }
  const fades = levelGroups.map(({ group }) => ({ level: group.name, fade: floorFade(group) }));
  const fadeTrain = floorFade(trainGroup);

  function updateRider(rider: SampledRider, progress: number, spread: number, explore = false) {
    const step = explore ? -1 : rider.step;
    if (currentRoute && visibleStep !== step) drawPath(step, spread);
    const steps = currentRoute?.steps;
    const part = steps?.[step];
    const landing = part?.connector?.kind === "elevator" ? currentRoute?.points[part.end].level : undefined;
    const phase = progress * ((steps?.length ?? 1) - 1) - step;
    // Fade the upper slab early on descent and late on ascent so the
    // camera sees the shaft instead of looking through a solid ceiling.
    const down = part && currentRoute && currentRoute.points[part.start].z > currentRoute.points[part.end].z;
    const blend = landing ? THREE.MathUtils.smoothstep(phase, down ? 0 : 0.42, down ? 0.58 : 1) : 0;
    const opacity = (level?: string) => explore ? 1 : level === rider.level ? 1 - blend : level === landing ? blend : 0;
    for (const { level, fade } of fades) fade(opacity(level));
    fadeTrain(opacity(trackLevel?.id));
    const connector = steps?.[step]?.connector ?? steps?.[step + 1]?.connector;
    for (const mesh of connectorGroup.children) mesh.visible = explore || mesh.name === connector?.id;
    riderGroup.rotation.y = -rider.heading;
    stride(rider.totalM - rider.remainingM, !landing && progress < 1);
    riderGroup.position.copy(toThree(rider.x, rider.y, rider.z));

    const trainBaseZ = trackAnchor.at[2] * spread;
    const slide = (1 - Math.pow(1 - Math.min(1, progress * 1.35), 3)) * 22 - 22;
    const tx = trackAnchor.at[0] + Math.cos(trackAnchor.angle) * slide;
    const ty = trackAnchor.at[1] + Math.sin(trackAnchor.angle) * slide;
    trainGroup.position.copy(toThree(tx, ty, trainBaseZ));
    trainGroup.rotation.y = trackAnchor.angle;
  }

  setSpread(1);

  return {
    root,
    bounds,
    setSpread,
    setRoute,
    updateRider,
    dispose() {
      while (connectorGroup.children.length) {
        const ch = connectorGroup.children.pop()!;
        if ((ch as THREE.Mesh).geometry) (ch as THREE.Mesh).geometry.dispose();
      }
      while (routeGroup.children.length) {
        const ch = routeGroup.children.pop()!;
        if ((ch as THREE.Mesh).geometry) (ch as THREE.Mesh).geometry.dispose();
      }
      for (const d of disposables) d.dispose();
    },
  };
}
