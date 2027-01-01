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

export type P2 = [number, number];
export type P3 = [number, number, number];

export type SchematicFloor = { id: string; kind: string; points: P2[] };
export type SchematicLine = { id: string; kind: string; from: P2; to: P2 };
export type SchematicPoint = { id: string; kind: string; color?: string; text?: string; badge?: string; at: P2 };

export type SchematicLevel = {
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

export type SchematicConnector = {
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

export type SchematicWalk = {
  id: string;
  label: string;
  exit?: [number, number];
  exitName?: string;
  path: P3[];
  cues?: string[];
  photos?: string[];
};

export type SchematicGraphNodeKind = "entrance" | "gate" | "junction" | "landing" | "platform";
export type SchematicGraphNode = {
  id: string;
  kind: SchematicGraphNodeKind;
  level: string;
  at: P2;
  name?: string;
  geo?: [number, number]; // longitude, latitude
  stop_id?: string;
  routes?: string[];
  direction?: "N" | "S";
  toward?: string;
  accessibility?: "stairs" | "escalator" | "elevator" | "ramp";
};
export type SchematicGraphEdgeKind = "walk" | "stairs" | "escalator" | "elevator" | "gate" | "wide_gate";
export type SchematicGraphEdge = {
  from: string;
  to: string;
  kind: SchematicGraphEdgeKind;
  connector_id?: string;
  equipment_id?: string;
  step_free: boolean;
  distance_m?: number;
  bidirectional?: boolean; // defaults to true
  cue?: string;
  reverse_cue?: string;
  sign_text?: string;
};
export type SchematicGraph = {
  nodes: SchematicGraphNode[];
  edges: SchematicGraphEdge[];
};

export function schematicPixelRatio(isCompact: boolean): number {
  return Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, isCompact ? 1.5 : 2);
}

export type StationSchematic = {
  graph?: SchematicGraph;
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
  segment: number;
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

/** Index in `route.points` where the outdoor sidewalk walk meets the station entrance (0 if indoor-only). */
export function streetApproachEndIndex(route: NormalizedRoute): number {
  if (route.points.length < 2 || !route.points[0]?.label.startsWith("Walk from ")) return 0;
  return Math.min(route.points.length - 1, Math.max(1, route.steps[0]?.end ?? 1));
}

export type TrailArrow = {
  kind: "forward" | "turn";
  pos: THREE.Vector3;
  yaw: number;
  inYaw?: number;
  turnDir?: "left" | "right";
};

/** Split a 3D polyline at the rider's current segment into walked (behind) and ahead (remaining) runs. */
export function splitTrailPoints(
  pts: readonly THREE.Vector3[],
  segment: number,
  riderPos: THREE.Vector3,
  progress: number,
): { walked: THREE.Vector3[]; ahead: THREE.Vector3[] } {
  if (pts.length < 2) return { walked: [], ahead: [] };
  if (progress <= 0.0005) return { walked: [], ahead: [...pts] };
  if (progress >= 0.9995) return { walked: [...pts], ahead: [] };

  const seg = Math.max(0, Math.min(pts.length - 2, segment));
  const walked: THREE.Vector3[] = pts.slice(0, seg + 1);
  if (walked[walked.length - 1].distanceTo(riderPos) > 0.05) {
    walked.push(riderPos.clone());
  }
  const ahead: THREE.Vector3[] = [riderPos.clone()];
  for (let i = seg + 1; i < pts.length; i++) {
    if (ahead[ahead.length - 1].distanceTo(pts[i]) > 0.05) {
      ahead.push(pts[i]);
    }
  }
  return {
    walked: walked.length >= 2 ? walked : [],
    ahead: ahead.length >= 2 ? ahead : [],
  };
}

/** Place inline forward chevrons along horizontal runs and bent-turn arrows at sharp corners. */
export function computeTrailArrows(
  pts: readonly THREE.Vector3[],
  opts?: { spacingM?: number; turnMinDeg?: number; minEndClearanceM?: number },
): TrailArrow[] {
  if (pts.length < 2) return [];
  const spacingM = opts?.spacingM ?? 4.5;
  const turnMinRad = ((opts?.turnMinDeg ?? 32) * Math.PI) / 180;
  const clearanceM = opts?.minEndClearanceM ?? 1.6;

  const isHorizontal = (a: THREE.Vector3, b: THREE.Vector3) => {
    const flat = Math.hypot(b.x - a.x, b.z - a.z);
    const dy = Math.abs(b.y - a.y);
    return flat >= 0.25 && dy < 0.35;
  };

  const turns: TrailArrow[] = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    if (!isHorizontal(prev, curr) || !isHorizontal(curr, next)) continue;
    const inLen = Math.hypot(curr.x - prev.x, curr.z - prev.z);
    const outLen = Math.hypot(next.x - curr.x, next.z - curr.z);
    const inX = (curr.x - prev.x) / inLen;
    const inZ = (curr.z - prev.z) / inLen;
    const outX = (next.x - curr.x) / outLen;
    const outZ = (next.z - curr.z) / outLen;
    const dot = Math.max(-1, Math.min(1, inX * outX + inZ * outZ));
    const angle = Math.acos(dot);
    if (angle < turnMinRad) continue;
    // In Three.js XZ (-Z north, +X east), crossY < 0 turns left and crossY > 0 turns right.
    const crossY = inX * outZ - inZ * outX;
    turns.push({
      kind: "turn",
      pos: curr.clone(),
      yaw: Math.atan2(outX, -outZ),
      inYaw: Math.atan2(inX, -inZ),
      turnDir: crossY < 0 ? "left" : "right",
    });
  }

  const out: TrailArrow[] = [...turns];
  const nearTurn = (p: THREE.Vector3) =>
    turns.some((t) => Math.hypot(p.x - t.pos.x, p.z - t.pos.z) < clearanceM + 0.5 && Math.abs(p.y - t.pos.y) < 0.5);

  const startPt = pts[0];
  const endPt = pts[pts.length - 1];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (!isHorizontal(a, b)) continue;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const yaw = Math.atan2(b.x - a.x, -(b.z - a.z));
    if (len < clearanceM * 1.4) continue;
    const steps = Math.max(1, Math.floor(len / spacingM));
    for (let k = 0; k < steps; k++) {
      const dist = len * ((k + 0.5) / steps);
      if (i === 0 && dist < clearanceM) continue;
      if (i === pts.length - 2 && len - dist < clearanceM) continue;
      const t = dist / len;
      const pos = new THREE.Vector3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
      if (pos.distanceTo(startPt) < clearanceM * 0.7 || pos.distanceTo(endPt) < clearanceM * 0.7) continue;
      if (nearTurn(pos)) continue;
      out.push({ kind: "forward", pos, yaw });
    }
  }
  return out;
}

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

export function advanceWalk(route: NormalizedRoute, progress: number, seconds: number) {
  // Keep scrub stops at the cue boundaries, but give long corridors more time.
  const count = route.steps.length - 1;
  let cursor = progress * count;
  while (cursor < count && seconds > 0) {
    const step = Math.floor(cursor);
    const { start, end, connector } = route.steps[step];
    let metres = 0;
    for (let i = start; i < end; i++) {
      const a = route.points[i], b = route.points[i + 1];
      metres += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    }
    const duration = connector?.kind === "elevator" ? 5 : connector ? Math.max(3, metres / 1.5) : Math.min(10, Math.max(3, metres / 3));
    const remaining = (step + 1 - cursor) * duration;
    if (seconds < remaining) return (cursor + seconds / duration) / count;
    seconds -= remaining;
    cursor = step + 1;
  }
  return cursor / count;
}

/** Smooth the bearing by distance along the floor. A lift adds no horizontal
 * distance, so scrubbing to any point in the shaft restores the same bearing. */
export function walkCamera(route: NormalizedRoute, rider: SampledRider) {
  let along = 0, remaining = rider.totalM - rider.remainingM;
  const path = route.points.map(({ x, y }) => new THREE.Vector2(x, y));
  for (let i = 1; i < path.length; i++) {
    const flat = path[i].distanceTo(path[i - 1]);
    const length = Math.hypot(flat, route.points[i].z - route.points[i - 1].z);
    if (length) along += flat * THREE.MathUtils.clamp(remaining / length, 0, 1);
    remaining -= length;
  }
  function point(m: number) {
    for (let i = 1; i < path.length; i++) {
      const length = path[i].distanceTo(path[i - 1]);
      if (length && m <= length) return path[i - 1].clone().lerp(path[i], Math.max(0, m / length));
      m -= length;
    }
    return path[path.length - 1].clone();
  }
  const before = point(along - 5), after = point(along + 5);
  const incoming = point(along).sub(before), outgoing = after.clone().sub(point(along));
  const turn = Math.max(0, incoming.length() + outgoing.length() - after.distanceTo(before));
  const vector = after.sub(before);
  // Leave room for the train when the walk starts on the platform.
  const platform = route.points[0].level === "B2" ? 9 * (1 - THREE.MathUtils.smoothstep(along, 0, 12)) : 0;
  return { yaw: vector.lengthSq() > 0.001 ? Math.atan2(vector.x, vector.y) : rider.heading,
    distance: 23 + platform + Math.min(8, turn * 3) };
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
    z: (a.z + (b.z - a.z) * u) * spread, heading, step, segment: i,
    level: a.level, stepLabel: a.label, remainingM: Math.max(0, totalM - before - traveled), totalM,
  };
}

export function schematicBounds(s: StationSchematic): { center: P3; radius: number } {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const include = ([x, y]: P2) => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  };
  for (const lv of s.levels) {
    minZ = Math.min(minZ, lv.depth_m);
    maxZ = Math.max(maxZ, lv.depth_m);
    for (const fl of lv.floors ?? lv.floor_polygons ?? []) fl.points.forEach(include);
  }
  for (const c of s.connectors ?? []) {
    if (c.at) include(c.at);
    if (c.from) include(c.from);
    if (c.to) include(c.to);
  }
  for (const node of s.graph?.nodes ?? []) include(node.at);
  if (!Number.isFinite(minX) || !s.levels.length) return { center: [0, 0, -4], radius: 20 };
  if (maxZ > 0) minZ = Math.min(0, minZ);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const cz = (minZ + maxZ) / 2;
  const radius = Math.max(12, Math.hypot(maxX - minX, maxY - minY) * 0.55,
    Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2);
  return { center: [cx, cy, cz], radius };
}

export type BuiltSchematicScene = {
  root: THREE.Group;
  bounds: { center: P3; radius: number };
  setSpread: (spread: number) => void;
  setRoute: (route: NormalizedRoute, spread: number) => void;
  updateRider: (rider: SampledRider, progress: number, spread: number, explore?: boolean, streetApproach?: boolean) => void;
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
    // Miter corners so the incoming ribbon stays full width up to a turn.
    const right = new THREE.Vector3().crossVectors(dir, up);
    if (i > 0 && i + 1 < pts.length) {
      const incoming = p.clone().sub(pts[i - 1]).setY(0).normalize().cross(up);
      const join = incoming.add(right).normalize();
      if (join.dot(right) > 0.5) right.copy(join.multiplyScalar(1 / join.dot(right)));
    }
    right.multiplyScalar(width / 2);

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

// Slice across the slab so piers stay inside angled and concave platforms.
function pierCenters(points: P2[]): P2[] {
  const box = new THREE.Box2().setFromPoints(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const axis = box.max.x - box.min.x >= box.max.y - box.min.y ? 0 : 1;
  const cross = 1 - axis;
  const span = box.max.getComponent(axis) - box.min.getComponent(axis);
  const count = Math.ceil(span / 16);
  const centers: P2[] = [];
  for (let i = 0; i < count; i++) {
    const u = box.min.getComponent(axis) + span * (i + 0.5) / count;
    const hits: number[] = [];
    points.forEach((a, j) => {
      const b = points[(j + 1) % points.length];
      if ((a[axis] > u) === (b[axis] > u)) return;
      hits.push(a[cross] + (b[cross] - a[cross]) * (u - a[axis]) / (b[axis] - a[axis]));
    });
    hits.sort((a, b) => a - b);
    for (let j = 1; j < hits.length; j += 2) {
      const v = (hits[j - 1] + hits[j]) / 2;
      centers.push(axis === 0 ? [u, v] : [v, u]);
    }
  }
  return centers;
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

    // Pairs of silver doors break up the dark windows at each boarding point.
    for (const x of [-3.6, 3.6]) {
      for (const offset of [-0.35, 0.35]) {
        const door = new THREE.Mesh(track(new THREE.BoxGeometry(0.66, 2.15, 2.62)), roofMat);
        door.position.set(x + offset, 1.48, 0);
        car.add(door);
        const lite = new THREE.Mesh(track(new THREE.BoxGeometry(0.47, 0.82, 2.64)), windowMat);
        lite.position.set(x + offset, 1.92, 0);
        car.add(lite);
      }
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
  const stairTreadMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x047857,
      emissiveIntensity: 0.25,
      roughness: 0.35,
      metalness: 0.05,
      transparent: true,
      opacity: 0.78,
    }),
  );
  const stairNosingMat = track(new THREE.MeshStandardMaterial({ color: 0x064e3b, roughness: 0.45 }));
  const stairWallMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x059669,
      emissiveIntensity: 0.18,
      roughness: 0.4,
      transparent: true,
      opacity: 0.6,
    }),
  );
  const stairEdgeMat = track(new THREE.LineBasicMaterial({ color: 0x047857 }));
  const escTreadMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x7c3aed,
      emissive: 0x5b21b6,
      emissiveIntensity: 0.22,
      roughness: 0.4,
      metalness: 0.08,
      transparent: true,
      opacity: 0.78,
    }),
  );
  const escNosingMat = track(new THREE.MeshStandardMaterial({ color: 0x4c1d95, roughness: 0.5 }));
  const escWallMat = track(new THREE.MeshStandardMaterial({ color: 0xa78bfa, roughness: 0.45, transparent: true, opacity: 0.55 }));
  const escEdgeMat = track(new THREE.LineBasicMaterial({ color: 0x6d28d9 }));
  const handrailMat = track(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.6 }));
  const elevMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.25,
      roughness: 0.35,
      metalness: 0.08,
      transparent: true,
      opacity: 0.65,
    }),
  );
  const elevEdgeMat = track(new THREE.LineBasicMaterial({ color: 0x60a5fa }));
  const trim = track(new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.4 }));
  const gateMat = track(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.35 }));
  const gateTopMat = track(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.5 }));
  const trackBedMat = track(new THREE.MeshStandardMaterial({ color: 0x262b35, roughness: 0.95 }));
  const railMat = track(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.7 }));
  const aheadMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xf7b500, // Upcoming path: NYC Map Agent brand yellow
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1,
      depthTest: false,
    }),
  );
  const aheadGlowMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.34,
      depthTest: false,
    }),
  );
  const walkedMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x64748b, // Already-walked path: muted slate gray so upcoming yellow stands out
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.62,
      depthTest: false,
    }),
  );
  const walkedGlowMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x94a3b8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.18,
      depthTest: false,
    }),
  );
  const chevronMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x111827,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1,
      depthTest: false,
    }),
  );
  const turnPadMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x111827,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1,
      depthTest: false,
    }),
  );
  const turnRingMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1,
      depthTest: false,
    }),
  );
  const turnArrowMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1,
      depthTest: false,
    }),
  );

  // Shared arrow geometries (tracked for disposal, never freed during dynamic redraws)
  const makeBentTurnGeo = (sign: 1 | -1) => {
    const sh = new THREE.Shape();
    sh.moveTo(-0.14, -0.58);
    sh.lineTo(0.14, -0.58);
    sh.lineTo(0.14, -0.02);
    sh.lineTo(sign * 0.24, -0.02);
    if (sign > 0) {
      sh.lineTo(0.24, -0.26);
      sh.lineTo(0.68, 0.14);
      sh.lineTo(0.24, 0.54);
      sh.lineTo(0.24, 0.26);
      sh.lineTo(-0.14, 0.26);
    } else {
      sh.lineTo(-0.14, 0.26);
      sh.lineTo(-0.24, 0.26);
      sh.lineTo(-0.24, 0.54);
      sh.lineTo(-0.68, 0.14);
      sh.lineTo(-0.24, -0.26);
      sh.lineTo(-0.24, -0.02);
      sh.lineTo(-0.14, -0.02);
    }
    sh.closePath();
    const g = track(new THREE.ShapeGeometry(sh));
    g.rotateX(-Math.PI / 2);
    return g;
  };
  const forwardChevronShape = new THREE.Shape();
  forwardChevronShape.moveTo(0, 0.44);
  forwardChevronShape.lineTo(0.46, -0.18);
  forwardChevronShape.lineTo(0.28, -0.34);
  forwardChevronShape.lineTo(0, 0.08);
  forwardChevronShape.lineTo(-0.28, -0.34);
  forwardChevronShape.lineTo(-0.46, -0.18);
  forwardChevronShape.closePath();
  const forwardChevronGeo = track(new THREE.ShapeGeometry(forwardChevronShape));
  forwardChevronGeo.rotateX(-Math.PI / 2);

  const turnPadGeo = track(new THREE.CircleGeometry(0.95, 24));
  turnPadGeo.rotateX(-Math.PI / 2);
  const turnRingGeo = track(new THREE.RingGeometry(0.84, 1.0, 24));
  turnRingGeo.rotateX(-Math.PI / 2);
  const turnRightArrowGeo = makeBentTurnGeo(1);
  const turnLeftArrowGeo = makeBentTurnGeo(-1);
  const sharedGeos = new Set<THREE.BufferGeometry>([
    forwardChevronGeo,
    turnPadGeo,
    turnRingGeo,
    turnRightArrowGeo,
    turnLeftArrowGeo,
  ]);

  const piers: Array<{ mesh: THREE.Mesh; depth: number; slabH: number }> = [];
  const levelGroups: Array<{ group: THREE.Group; baseDepth: number }> = [];

  for (const lv of s.levels) {
    const g = new THREE.Group();
    g.name = lv.id;
    g.position.y = lv.depth_m;
    root.add(g);
    levelGroups.push({ group: g, baseDepth: lv.depth_m });

    if (lv.id === "S0" && s.graph) {
      const post = track(new THREE.CapsuleGeometry(0.38, 1.35, 4, 12));
      const emerald = track(new THREE.MeshBasicMaterial({ color: 0x059669 }));
      const slate = track(new THREE.MeshBasicMaterial({ color: 0x526b92 }));
      for (const node of s.graph.nodes) {
        if (node.kind !== "entrance") continue;
        const accessible = node.accessibility === "elevator" || node.accessibility === "ramp";
        const pin = new THREE.Mesh(post, accessible ? emerald : slate);
        pin.name = "entrance-" + node.id;
        pin.position.set(node.at[0], 1.055, -node.at[1]);
        g.add(pin);
      }
    }

    for (const fl of lv.floors ?? lv.floor_polygons ?? []) {
      if (fl.points.length < 3) continue;
      const shape = new THREE.Shape();
      fl.points.forEach(([x, y], i) => {
        if (i === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      });
      shape.closePath();

      const slabH = fl.kind === "platform" ? 0.85 : 0.22;
      if (lv.depth_m > 0) {
        const column = track(new THREE.BoxGeometry(0.85, 1, 0.85));
        for (const [x, y] of pierCenters(fl.points)) {
          const pier = new THREE.Mesh(column, stairTreadMat);
          pier.name = "pier-" + fl.id;
          pier.position.set(x, 0, -y);
          pier.castShadow = true;
          g.add(pier);
          piers.push({ mesh: pier, depth: lv.depth_m, slabH });
        }
      }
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
    // A bed follows its own pair of rails, including oblique tracks.
    for (const { from: [x1, y1], to: [x2, y2] } of trackLines) {
      const bed = new THREE.Mesh(track(new THREE.BoxGeometry(Math.hypot(x2 - x1, y2 - y1), 0.25, 4)), trackBedMat);
      bed.position.set((x1 + x2) / 2, -0.95, -(y1 + y2) / 2);
      bed.rotation.y = Math.atan2(y2 - y1, x2 - x1);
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
      if (ln.kind === "lighting") {
        // The recording shows diagonal light strips. Keep the middle open
        // so the camera can see the path beneath them.
        for (const side of [-1, 1]) {
          const bar = new THREE.Mesh(track(new THREE.BoxGeometry(2.4, 0.08, 0.18)), track(new THREE.MeshBasicMaterial({ color: 0xfffdf3 })));
          bar.position.set((x1 + x2) / 2 + side * (x2 - x1) * 0.42, 2.65, -(y1 + y2) / 2 - side * (y2 - y1) * 0.42);
          bar.rotation.y = ang + side * 0.55;
          g.add(bar);
        }
      } else if (ln.kind === "glass") {
        const pane = new THREE.Mesh(track(new THREE.BoxGeometry(len, 3.5, 0.12)),
          track(new THREE.MeshStandardMaterial({ color: 0x71c4e1, transparent: true, opacity: 0.35 })));
        pane.position.set((x1 + x2) / 2, 1.75, -(y1 + y2) / 2);
        pane.rotation.y = ang;
        g.add(pane);
        const count = Math.ceil(len / 2);
        for (let i = 0; i <= count; i++) {
          const frame = new THREE.Mesh(track(new THREE.BoxGeometry(0.12, 3.6, 0.12)), gateMat);
          frame.position.set(x1 + (x2 - x1) * i / count, 1.8, -y1 - (y2 - y1) * i / count);
          g.add(frame);
        }
        const lintel = new THREE.Mesh(track(new THREE.BoxGeometry(len, 0.2, 0.2)), gateMat);
        lintel.position.copy(pane.position).setY(3.5);
        lintel.rotation.y = ang;
        g.add(lintel);
      } else if (["gallery", "mural", "mosaic", "display"].includes(ln.kind)) {
        const wall = new THREE.Group();
        wall.position.set(x1, 0, -y1);
        wall.rotation.y = ang;
        g.add(wall);
        const panel = (x: number, y: number, width: number, height: number, color: number, z: number) => {
          const piece = new THREE.Mesh(track(new THREE.BoxGeometry(width, height, 0.12)),
            track(new THREE.MeshStandardMaterial({ color })));
          piece.position.set(x, y, z);
          wall.add(piece);
        };
        panel(len / 2, 1.2, len, 2.4, 0xf8f8f5, 0);
        panel(len / 2, 0.15, len, 0.3, 0x303545, 0);
        if (ln.kind === "display") {
          panel(len / 2, 1.25, len, 2.4, 0x8928c8, 0.13);
          panel(len / 2, 1.6, len * 0.72, 0.09, 0xe7cafa, 0.23);
        } else if (ln.kind === "mosaic") {
          const colors = [0x739cc0, 0xe2aa46, 0x418c89, 0x325c94, 0xefdbb4];
          for (let i = 0; i < 32; i++) {
            for (let j = 0; j < 3; j++) {
              panel(len * (i + 0.5) / 32, 1.05 + 0.36 * j, len / 32, 0.35, colors[(i + j * j) % colors.length], 0.13);
            }
          }
        } else if (ln.kind === "gallery") {
          for (let x = 2; x < len; x += 4) {
            panel(x, 1.35, 1.25, 1.85, 0x172033, -0.12);
            panel(x, 1.4, 1.08, 1.5, x % 8 === 2 ? 0x79c8df : 0xf7ac62, -0.2);
          }
        } else {
          for (let i = 0; i < 9; i++) {
            panel(len * (i + 0.5) / 9, 1.25, len / 9, 2.2, [0xdb3219, 0xff6a13, 0xffa019][i % 3], 0.12);
            const height = 0.3 + (i * 7 % 5) * 0.13;
            panel(len * (i + 0.5) / 9, height / 2, len / 9, height, 0x281e32, 0.23);
          }
        }
      } else if (ln.kind === "platform_edge") {
        const strip = new THREE.Mesh(track(new THREE.BoxGeometry(len, 0.03, 0.34)), yellowMat);
        strip.position.set((x1 + x2) / 2, 0.018, -(y1 + y2) / 2);
        strip.rotation.y = ang;
        g.add(strip);
      } else if (ln.kind === "wide_gate") {
        for (const [x, y] of [ln.from, ln.to]) {
          const post = new THREE.Mesh(track(new THREE.BoxGeometry(0.34, 1.18, 0.55)), gateMat);
          post.position.set(x, 0.59, -y);
          post.rotation.y = ang;
          g.add(post);
          const reader = new THREE.Mesh(track(new THREE.BoxGeometry(0.29, 0.12, 0.38)), track(new THREE.MeshBasicMaterial({ color: 0x10e689 })));
          reader.position.set(x, 1.21, -y);
          reader.rotation.y = ang;
          g.add(reader);
        }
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

        const isEsc = c.kind === "escalator";
        const cTread = isEsc ? escTreadMat : stairTreadMat;
        const cNosing = isEsc ? escNosingMat : stairNosingMat;
        const cWall = isEsc ? escWallMat : stairWallMat;
        const cEdge = isEsc ? escEdgeMat : stairEdgeMat;

        // Translucent color-coded stair / escalator carriage so vertical connections pop clearly from floors
        const carriageGeo = new THREE.BoxGeometry(slopeLen, 0.28, w);
        const carriage = new THREE.Mesh(carriageGeo, cTread);
        carriage.position.set((x1 + x2) / 2, (z1 + z2) / 2 - 0.14, -(y1 + y2) / 2);
        carriage.rotation.order = "YXZ";
        carriage.rotation.y = yawAng;
        carriage.rotation.z = pitchAng;
        carriage.castShadow = false;
        carriage.receiveShadow = true;
        connectorGroup.add(carriage);

        const carriageEdges = new THREE.LineSegments(new THREE.EdgesGeometry(carriageGeo), cEdge);
        carriageEdges.position.copy(carriage.position);
        carriageEdges.rotation.copy(carriage.rotation);
        connectorGroup.add(carriageEdges);

        // Crisp step nosing lines along the slope
        const steps = 16;
        for (let i = 1; i < steps; i++) {
          const f = i / steps;
          const sx = x1 + dx * f;
          const sy = y1 + dy * f;
          const sz = z1 + dz * f;
          const nosing = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, w - 0.14), cNosing);
          nosing.position.set(sx, sz + 0.02, -sy);
          nosing.rotation.y = yawAng;
          connectorGroup.add(nosing);
        }

        // Translucent side parapet walls + metallic handrails
        const nx = (-dy / run) * (w / 2 + 0.06);
        const ny = (dx / run) * (w / 2 + 0.06);
        for (const side of [-1, 1]) {
          const wall = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.85, 0.12), cWall);
          wall.position.set((x1 + x2) / 2 + nx * side, (z1 + z2) / 2 + 0.35, -((y1 + y2) / 2 + ny * side));
          wall.rotation.order = "YXZ";
          wall.rotation.y = yawAng;
          wall.rotation.z = pitchAng;
          connectorGroup.add(wall);

          const rail = new THREE.Mesh(new THREE.BoxGeometry(slopeLen + 0.1, 0.07, 0.09), handrailMat);
          rail.position.set((x1 + x2) / 2 + nx * side, (z1 + z2) / 2 + 0.82, -((y1 + y2) / 2 + ny * side));
          rail.rotation.order = "YXZ";
          rail.rotation.y = yawAng;
          rail.rotation.z = pitchAng;
          connectorGroup.add(rail);
        }
      } else if (c.kind === "elevator" && c.at) {
        const zLo = Math.min(z1, z2);
        const zHi = Math.max(z1, z2);
        // The street landing needs a visible cab above the lobby floor.
        const h = Math.max(0.5, zHi - zLo) + (c.from_level === "S0" ? 2.5 : 0);
        const box = new THREE.BoxGeometry(w, h, w);
        const shaft = new THREE.Mesh(box, c.id === "downtown" ? gateTopMat : elevMat);
        shaft.position.set(c.at[0], zLo + h / 2, -c.at[1]);
        connectorGroup.add(shaft);

        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box), elevEdgeMat);
        edges.position.copy(shaft.position);
        connectorGroup.add(edges);
        // Outline each landing without a solid roof over the rider.
        for (const y of [zLo, zHi]) {
          for (const sign of [-1, 1]) {
            const edge = new THREE.Mesh(new THREE.BoxGeometry(w, 0.11, 0.1), trim);
            edge.position.set(shaft.position.x, y, shaft.position.z + sign * w / 2);
            connectorGroup.add(edge);
            const side = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.11, w), trim);
            side.position.set(shaft.position.x + sign * w / 2, y, shaft.position.z);
            connectorGroup.add(side);
          }
        }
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

  // Sleek flat route ribbons: outdoor street approach kept separate so real streets stay visible before entering
  const streetRouteGroup = new THREE.Group();
  streetRouteGroup.renderOrder = 10;
  root.add(streetRouteGroup);

  const routeGroup = new THREE.Group();
  routeGroup.renderOrder = 10;
  root.add(routeGroup);

  const markerScale = 0.92;
  const riderGroup = new THREE.Group();
  riderGroup.renderOrder = 30;

  const halo = new THREE.Mesh(
    track(new THREE.CircleGeometry(1.85 * markerScale, 32)),
    track(new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthTest: false, depthWrite: false })),
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.12;
  halo.renderOrder = 30;
  riderGroup.add(halo);

  const ring = new THREE.Mesh(
    track(new THREE.CircleGeometry(0.95 * markerScale, 32)),
    track(new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true })),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.16;
  ring.renderOrder = 31;
  riderGroup.add(ring);

  const dot = new THREE.Mesh(
    track(new THREE.CircleGeometry(0.70 * markerScale, 32)),
    track(new THREE.MeshBasicMaterial({ color: 0x2563eb, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true })),
  );
  dot.rotation.x = -Math.PI / 2;
  dot.position.y = 0.18;
  dot.renderOrder = 32;
  riderGroup.add(dot);

  // Forward-pointing heading chevron (-Z = local North) so direction of travel is unmistakable
  const chevOutShape = new THREE.Shape();
  chevOutShape.moveTo(0, 0.96 * markerScale);
  chevOutShape.lineTo(-0.62 * markerScale, -0.08 * markerScale);
  chevOutShape.lineTo(0.62 * markerScale, -0.08 * markerScale);
  chevOutShape.closePath();
  const chevOutGeo = track(new THREE.ShapeGeometry(chevOutShape));
  chevOutGeo.rotateX(-Math.PI / 2);
  const chevOut = new THREE.Mesh(
    chevOutGeo,
    track(new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true })),
  );
  chevOut.position.set(0, 0.19, -0.95 * markerScale);
  chevOut.renderOrder = 32;
  riderGroup.add(chevOut);

  const chevShape = new THREE.Shape();
  chevShape.moveTo(0, 0.78 * markerScale);
  chevShape.lineTo(-0.44 * markerScale, 0);
  chevShape.lineTo(0.44 * markerScale, 0);
  chevShape.closePath();
  const chevGeo = track(new THREE.ShapeGeometry(chevShape));
  chevGeo.rotateX(-Math.PI / 2);
  const chev = new THREE.Mesh(
    chevGeo,
    track(new THREE.MeshBasicMaterial({ color: 0x1d4ed8, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true })),
  );
  chev.position.set(0, 0.21, -0.98 * markerScale);
  chev.renderOrder = 33;
  riderGroup.add(chev);

  // Subtle floating white-rimmed blue pin-head so you spot the rider immediately from low side angles too
  const pinRim = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.62 * markerScale, 18, 14)),
    track(new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, depthWrite: false, transparent: true })),
  );
  pinRim.position.y = 1.35 * markerScale;
  pinRim.renderOrder = 33;
  riderGroup.add(pinRim);

  const pin = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.52 * markerScale, 18, 14)),
    track(new THREE.MeshBasicMaterial({ color: 0x2563eb, depthTest: false, depthWrite: false, transparent: true })),
  );
  pin.position.y = 1.35 * markerScale;
  pin.renderOrder = 34;
  riderGroup.add(pin);
  root.add(riderGroup);

  let currentRoute: NormalizedRoute | null = null;
  let lastPathKey = "";
  streetRouteGroup.name = "street-path";
  routeGroup.name = "path";
  connectorGroup.name = "connections";
  trainGroup.name = "train";

  function setRoute(route: NormalizedRoute, spread: number) {
    currentRoute = route;
    lastPathKey = "";
    drawPath(spread);
  }

  function clearGroupGeos(group: THREE.Group) {
    while (group.children.length) {
      const ch = group.children.pop()!;
      const geo = (ch as THREE.Mesh).geometry;
      if (geo && !sharedGeos.has(geo)) geo.dispose();
    }
  }

  function addBeacon(pos: THREE.Vector3, color: number, radius: number, target: THREE.Group = routeGroup) {
    // Clean concentric ground ring + glow disc (no overlapping vertical cylinder colliding with entrance pins)
    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 1.15, 28),
      track(new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.22 })),
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(pos.x, pos.y + 0.13, pos.z);
    glow.renderOrder = 15;
    target.add(glow);

    const outer = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.72, radius * 1.05, 28),
      track(new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.96 })),
    );
    outer.rotation.x = -Math.PI / 2;
    outer.position.set(pos.x, pos.y + 0.16, pos.z);
    outer.renderOrder = 16;
    target.add(outer);
  }

  function addSegmentedRibbon(
    pts: THREE.Vector3[],
    ribbonW: number,
    target: THREE.Group,
    kind: "walked" | "ahead",
  ) {
    if (pts.length < 2) return;
    const coreMat = kind === "walked" ? walkedMat : aheadMat;
    const glowMat = kind === "walked" ? walkedGlowMat : aheadGlowMat;
    const glowOrder = kind === "walked" ? 8 : 10;
    const coreOrder = kind === "walked" ? 9 : 11;
    let run: THREE.Vector3[] = [pts[0]];
    const flushRun = () => {
      if (run.length < 2) return;
      const glow = new THREE.Mesh(makeRouteRibbon(run, ribbonW * 2.05), glowMat);
      glow.renderOrder = glowOrder;
      const core = new THREE.Mesh(makeRouteRibbon(run, ribbonW), coreMat);
      core.renderOrder = coreOrder;
      target.add(glow);
      target.add(core);
    };

    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const flat = Math.hypot(curr.x - prev.x, curr.z - prev.z);
      const dy = Math.abs(curr.y - prev.y);
      if (flat < 0.08 && dy > 0.15) {
        flushRun();
        const shaftGlow = new THREE.Mesh(
          new THREE.CylinderGeometry(ribbonW * 0.72, ribbonW * 0.72, dy, 12),
          glowMat,
        );
        shaftGlow.position.set(prev.x, (prev.y + curr.y) / 2, prev.z);
        shaftGlow.renderOrder = glowOrder;
        const shaftCore = new THREE.Mesh(
          new THREE.CylinderGeometry(ribbonW * 0.34, ribbonW * 0.34, dy, 12),
          coreMat,
        );
        shaftCore.position.set(prev.x, (prev.y + curr.y) / 2, prev.z);
        shaftCore.renderOrder = coreOrder;
        target.add(shaftGlow);
        target.add(shaftCore);
        run = [curr];
      } else {
        run.push(curr);
      }
    }
    flushRun();
  }

  function addDirectionalArrows(pts: THREE.Vector3[], ribbonW: number, target: THREE.Group) {
    if (pts.length < 2) return;
    const chevScale = Math.max(0.72, ribbonW * 1.18);
    const turnScale = Math.max(0.95, ribbonW * 1.65);
    for (const arrow of computeTrailArrows(pts, { spacingM: Math.max(4.5, ribbonW * 9) })) {
      if (arrow.kind === "forward") {
        const mesh = new THREE.Mesh(forwardChevronGeo, chevronMat);
        mesh.position.set(arrow.pos.x, arrow.pos.y + 0.04, arrow.pos.z);
        mesh.rotation.y = -arrow.yaw;
        mesh.scale.setScalar(chevScale);
        mesh.renderOrder = 12;
        target.add(mesh);
      } else {
        const pad = new THREE.Mesh(turnPadGeo, turnPadMat);
        pad.position.set(arrow.pos.x, arrow.pos.y + 0.06, arrow.pos.z);
        pad.scale.setScalar(turnScale);
        pad.renderOrder = 13;
        target.add(pad);

        const ring = new THREE.Mesh(turnRingGeo, turnRingMat);
        ring.position.set(arrow.pos.x, arrow.pos.y + 0.07, arrow.pos.z);
        ring.scale.setScalar(turnScale);
        ring.renderOrder = 14;
        target.add(ring);

        const icon = new THREE.Mesh(
          arrow.turnDir === "left" ? turnLeftArrowGeo : turnRightArrowGeo,
          turnArrowMat,
        );
        icon.position.set(arrow.pos.x, arrow.pos.y + 0.09, arrow.pos.z);
        icon.rotation.y = -(arrow.inYaw ?? arrow.yaw);
        icon.scale.setScalar(turnScale);
        icon.renderOrder = 14;
        target.add(icon);
      }
    }
  }

  function drawSplitPath(
    pts: THREE.Vector3[],
    ribbonW: number,
    target: THREE.Group,
    mode: "walked" | "ahead" | { segment: number; riderPos: THREE.Vector3; progress: number },
  ) {
    if (pts.length < 2) return;
    if (mode === "walked") {
      addSegmentedRibbon(pts, ribbonW, target, "walked");
      return;
    }
    if (mode === "ahead") {
      addSegmentedRibbon(pts, ribbonW, target, "ahead");
      addDirectionalArrows(pts, ribbonW, target);
      return;
    }
    const { walked, ahead } = splitTrailPoints(pts, mode.segment, mode.riderPos, mode.progress);
    if (walked.length >= 2) addSegmentedRibbon(walked, ribbonW, target, "walked");
    if (ahead.length >= 2) {
      addSegmentedRibbon(ahead, ribbonW, target, "ahead");
      addDirectionalArrows(ahead, ribbonW, target);
    }
  }

  function drawPath(spread: number, rider?: SampledRider, progress = 0) {
    const route = currentRoute;
    clearGroupGeos(streetRouteGroup);
    clearGroupGeos(routeGroup);
    if (!route || route.points.length < 2) return;

    const ribbonW = Math.max(0.36, Math.min(0.85, bounds.radius / 48));
    const fullPts = route.points.map((p) => toThree(p.x, p.y, p.z * spread + 0.18));
    const pinR = Math.max(0.85, Math.min(1.5, bounds.radius / 60));
    const streetEndIdx = streetApproachEndIndex(route);
    const riderPos = rider ? toThree(rider.x, rider.y, rider.z + 0.18) : null;

    if (streetEndIdx > 0) {
      const streetPts = fullPts.slice(0, streetEndIdx + 1);
      const indoorPts = fullPts.slice(streetEndIdx);
      if (!rider || !riderPos || progress <= 0.0005) {
        drawSplitPath(streetPts, ribbonW, streetRouteGroup, "ahead");
        drawSplitPath(indoorPts, ribbonW, routeGroup, "ahead");
      } else if (progress >= 0.9995) {
        drawSplitPath(streetPts, ribbonW, streetRouteGroup, "walked");
        drawSplitPath(indoorPts, ribbonW, routeGroup, "walked");
      } else if (rider.segment < streetEndIdx) {
        drawSplitPath(streetPts, ribbonW, streetRouteGroup, { segment: rider.segment, riderPos, progress });
        drawSplitPath(indoorPts, ribbonW, routeGroup, "ahead");
      } else {
        drawSplitPath(streetPts, ribbonW, streetRouteGroup, "walked");
        drawSplitPath(indoorPts, ribbonW, routeGroup, {
          segment: rider.segment - streetEndIdx,
          riderPos,
          progress,
        });
      }
      addBeacon(fullPts[0], 0x1463cc, pinR, streetRouteGroup);
      addBeacon(fullPts[streetEndIdx], 0x006b3f, pinR, streetRouteGroup);
      if (indoorPts.length >= 2) {
        addBeacon(fullPts[fullPts.length - 1], 0xf7b500, pinR, routeGroup);
      }
    } else {
      const mode = !rider || !riderPos || progress <= 0.0005
        ? "ahead"
        : progress >= 0.9995
          ? "walked"
          : { segment: rider.segment, riderPos, progress };
      drawSplitPath(fullPts, ribbonW, routeGroup, mode);
      addBeacon(fullPts[0], 0x006b3f, pinR, routeGroup);
      addBeacon(fullPts[fullPts.length - 1], 0xf7b500, pinR, routeGroup);
    }
  }

  function setSpread(spread: number) {
    for (const item of levelGroups) {
      item.group.position.y = item.baseDepth * spread;
    }
    for (const { mesh, depth, slabH } of piers) {
      const height = Math.max(0, depth * spread - slabH);
      mesh.scale.y = height;
      mesh.position.y = -slabH - height / 2;
    }
    rebuildConnectors(spread);
    lastPathKey = "";
    if (currentRoute) drawPath(spread);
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
        const nextTransparent = source.transparent || amount < 1;
        if (mat.transparent !== nextTransparent) {
          mat.transparent = nextTransparent;
          mat.needsUpdate = true;
        }
        mat.opacity = source.opacity * amount;
        mat.depthWrite = source.depthWrite && amount === 1;
      }
    };
  }
  const fades = levelGroups.map(({ group, baseDepth }) => ({ level: group.name, depth: baseDepth, fade: floorFade(group) }));
  const fadeTrain = floorFade(trainGroup);

  function updateRider(rider: SampledRider, progress: number, spread: number, explore = false, streetApproach = false) {
    if (streetApproach && !explore) {
      // Outdoors on the street: hide all underground slabs, stairs, trains, and interior path so real streets lead to the entrance.
      for (const { fade } of fades) fade(0);
      fadeTrain(0);
      connectorGroup.visible = false;
      routeGroup.visible = false;
      streetRouteGroup.visible = true;
    } else {
      const riderDepth = depthOf.get(rider.level) ?? 0;
      const opacity = (level: string, depth: number) => {
        if (explore) return depth === 0 ? 0.36 : 0.94;
        if (level === rider.level) return 1;
        // Levels strictly ABOVE the rider turn into ultra-light translucent glass so ceilings/viaducts never hide you or stairs.
        if (depth > riderDepth) return 0.12;
        // Levels BELOW stay clearly readable so you always see stairs, mezzanines, and tracks underneath.
        return 0.86;
      };
      for (const { level, depth, fade } of fades) fade(opacity(level, depth));
      fadeTrain(explore ? 1 : 0.55);
      // Keep ALL stairs, escalators, and elevators visible at all times so the station always makes spatial sense.
      for (const mesh of connectorGroup.children) mesh.visible = true;
      connectorGroup.visible = true;
      routeGroup.visible = true;
      streetRouteGroup.visible = explore;
    }
    const followScale = Math.max(1.45, Math.min(2.6, bounds.radius / 30));
    riderGroup.scale.setScalar(explore ? Math.max(1.6, bounds.radius / 18) : followScale);
    riderGroup.position.copy(toThree(rider.x, rider.y, rider.z));
    riderGroup.rotation.y = -rider.heading;
    halo.scale.setScalar(1 + 0.18 * Math.sin(performance.now() * 0.006));

    if (currentRoute) {
      const pathKey = explore
        ? `explore|${spread.toFixed(2)}`
        : `${spread.toFixed(2)}|${rider.segment}|${Math.round(rider.x * 2)},${Math.round(rider.y * 2)},${Math.round(rider.z * 2)}`;
      if (pathKey !== lastPathKey) {
        lastPathKey = pathKey;
        drawPath(spread, explore ? undefined : rider, explore ? 0 : progress);
      }
    }

    const trainBaseZ = trackAnchor.at[2] + (trackLevel?.depth_m ?? 0) * (spread - 1);
    // Start beside the train on an exit walk. On entry it arrives while the rider descends.
    const leaving = currentRoute?.points[0].level === trackLevel?.id;
    const slide = explore ? 0 : leaving ? 22 * progress ** 2
      : s.id === "cortlandt" ? -48 * (1 - THREE.MathUtils.smoothstep(progress, 0.78, 0.98))
      : -2 * (1 - progress) ** 3;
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
      clearGroupGeos(connectorGroup);
      clearGroupGeos(streetRouteGroup);
      clearGroupGeos(routeGroup);
      for (const d of disposables) d.dispose();
    },
  };
}
