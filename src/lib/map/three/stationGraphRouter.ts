import type {
  NormalizedRoute, P2, SchematicGraphEdge as Edge, SchematicGraphNode as Node, StationSchematic,
} from "./schematicStation";

export type StationRouteMode = "board" | "exit" | "transfer";
export type StationRouteQuery = {
  mode: StationRouteMode;
  entranceId?: string;
  nearGeo?: [number, number];
  targetRoute?: string;
  direction?: "N" | "S";
  targetStopId?: string;
  fromRoute?: string;
  fromDirection?: "N" | "S";
  fromStopId?: string;
  stepFree?: boolean;
  outOfServiceEquipment?: ReadonlySet<string>;
};
export type StationRouteResult = {
  route: NormalizedRoute;
  distanceM: number;
  stepFree: boolean;
  entranceId?: string;
  platformNodeId?: string;
  fromPlatformNodeId?: string;
  equipmentUsed: string[];
};

export function haversineM(a: P2, b: P2): number {
  const rad = Math.PI / 180;
  const h = Math.sin((b[1] - a[1]) * rad / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function listEntrances(s: StationSchematic): Node[] {
  return s.graph?.nodes.filter(n => n.kind === "entrance") ?? [];
}

export function listPlatforms(s: StationSchematic): Node[] {
  return s.graph?.nodes.filter(n => n.kind === "platform") ?? [];
}

function accessible(n: Node) {
  return n.accessibility !== "stairs" && n.accessibility !== "escalator";
}

export function nearestEntrance(s: StationSchematic, geo: P2, opts?: { stepFree?: boolean }): Node | null {
  let nearest: Node | null = null;
  let best = Infinity;
  for (const n of listEntrances(s)) {
    if (!n.geo || (opts?.stepFree && !accessible(n))) continue;
    const distance = haversineM(geo, n.geo);
    if (distance < best) {
      best = distance;
      nearest = n;
    }
  }
  return nearest;
}

type Arc = { from: Node; to: Node; edge: Edge; meters: number; cost: number };
type Path = { arcs: Arc[]; cost: number };

// Station graphs are small. Keep only the best unsettled distance for each node.
function shortest(start: Node, targets: Set<Node>, adjacency: Map<Node, Arc[]>): Path | null {
  const pending = new Map([[start, 0]]);
  const settled = new Set<Node>();
  const previous = new Map<Node, Arc>();
  while (pending.size) {
    let current = start;
    let cost = Infinity;
    for (const [node, value] of pending) {
      if (value < cost) {
        current = node;
        cost = value;
      }
    }
    if (current !== start && targets.has(current)) {
      const arcs: Arc[] = [];
      while (current !== start) {
        const arc = previous.get(current)!;
        arcs.push(arc);
        current = arc.from;
      }
      return { arcs: arcs.reverse(), cost };
    }
    pending.delete(current);
    settled.add(current);
    for (const arc of adjacency.get(current) ?? []) {
      const next = cost + arc.cost;
      if (settled.has(arc.to) || next >= (pending.get(arc.to) ?? Infinity)) continue;
      pending.set(arc.to, next);
      previous.set(arc.to, arc);
    }
  }
  return null;
}

function instruction({ edge, from, to }: Arc, levels: Map<string, StationSchematic["levels"][number]>) {
  const cue = edge.from === from.id ? edge.cue : edge.reverse_cue;
  if (cue) return cue;
  const level = levels.get(to.level)!;
  const destination = to.name || (to.kind === "platform" && to.routes?.length
    ? `the ${to.routes.join("/")} platform` : level.name);
  switch (edge.kind) {
    case "gate": return "Walk through the gate";
    case "wide_gate": return "Walk through the wide gate";
    case "walk":
      if (edge.sign_text && from.id === edge.from) return `Follow signs for ${edge.sign_text}`;
      return to.name || to.kind === "platform" ? `Walk to ${destination}` : "Continue straight";
    default: {
      const dz = level.depth_m - levels.get(from.level)!.depth_m;
      const direction = dz > 0 ? " up" : dz < 0 ? " down" : "";
      const id = edge.equipment_id ? " " + edge.equipment_id : "";
      return `Take ${edge.kind}${id}${direction} to ${destination}`;
    }
  }
}

function arrival(node: Node, query: StationRouteQuery) {
  if (node.kind === "entrance") return node.name ? `Exit at ${node.name}` : "Exit to the street";
  const line = query.targetRoute ?? node.routes?.[0];
  const direction = node.direction === "N" ? "uptown" : node.direction === "S" ? "downtown" : "";
  const toward = node.toward ? ` toward ${node.toward}` : "";
  return ["Board", direction, line, "train"].filter(Boolean).join(" ") + toward;
}

export function computeStationRoute(s: StationSchematic, query: StationRouteQuery): StationRouteResult | null {
  if (!s.graph) return null;
  const levels = new Map(s.levels.map(l => [l.id, l]));
  const nodes = new Map(s.graph.nodes.map(n => [n.id, n]));
  const adjacency = new Map<Node, Arc[]>();
  for (const edge of s.graph.edges) {
    if (query.stepFree && !edge.step_free) continue;
    if (edge.equipment_id && query.outOfServiceEquipment?.has(edge.equipment_id)) continue;
    const a = nodes.get(edge.from), b = nodes.get(edge.to);
    if (!a || !b || !levels.has(a.level) || !levels.has(b.level)) continue;
    const dz = levels.get(b.level)!.depth_m - levels.get(a.level)!.depth_m;
    const dx = b.at[0] - a.at[0], dy = b.at[1] - a.at[1];
    const meters = edge.distance_m ?? Math.hypot(dx, dy, dz);
    const preferred = query.stepFree && (edge.kind === "elevator" || edge.kind === "escalator");
    const elevatorWait = !query.stepFree && edge.kind === "elevator" ? 28 : 0;
    const cost = (edge.distance_m ?? Math.hypot(dx, dy, dz * 2.2)) * (preferred ? 0.95 : 1) + elevatorWait;
    if (!Number.isFinite(cost) || cost < 0) continue;
    const add = (from: Node, to: Node) => {
      const arcs = adjacency.get(from) ?? [];
      arcs.push({ from, to, edge, meters, cost });
      adjacency.set(from, arcs);
    };
    add(a, b);
    if (edge.bidirectional !== false) add(b, a);
  }

  const matching = (line?: string, direction?: string, stop?: string) => listPlatforms(s).filter(n =>
    (!line || n.routes?.includes(line)) && (!direction || n.direction === direction) && (!stop || n.stop_id === stop));
  const platforms = matching(query.targetRoute, query.direction, query.targetStopId);
  const entrances = listEntrances(s).filter(n => !query.stepFree || accessible(n));
  const entrance = query.entranceId !== undefined ? entrances.find(n => n.id === query.entranceId)
    : query.nearGeo ? nearestEntrance(s, query.nearGeo, query) : null;
  if (query.mode !== "transfer" && query.entranceId !== undefined && !entrance) return null;
  const routeKey = (node: Node) =>
    [...(node.routes ?? [])].map((r) => r.replace(/X$/, "")).sort().join(",");
  let starts = query.mode === "transfer" ? matching(query.fromRoute, query.fromDirection, query.fromStopId)
    : query.mode === "exit" ? platforms : entrance ? [entrance] : entrances;
  if (query.mode === "transfer" && !query.fromRoute && query.targetRoute) {
    const targetRoot = query.targetRoute.replace(/X$/, "");
    const otherLineStarts = starts.filter(
      (n) => !(n.routes ?? []).some((r) => r.replace(/X$/, "") === targetRoot),
    );
    if (otherLineStarts.length) starts = otherLineStarts;
  }
  const baseTargets = query.mode === "exit" ? (entrance ? [entrance] : entrances) : platforms;
  const targets = new Set(baseTargets);
  let best: Path | null = null;
  for (const start of starts) {
    let runTargets = targets;
    if (query.mode === "transfer") {
      const candidates = baseTargets.filter((t) => t !== start);
      if (!query.fromRoute) {
        const startKey = routeKey(start);
        const distinct = candidates.filter((t) =>
          (t.stop_id && start.stop_id && t.stop_id !== start.stop_id) ||
          routeKey(t) !== startKey,
        );
        runTargets = new Set(distinct.length ? distinct : candidates);
      } else {
        runTargets = new Set(candidates);
      }
      if (!runTargets.size) continue;
    }
    const path = shortest(start, runTargets, adjacency);
    if (path && (!best || path.cost < best.cost)) best = path;
    if (best && query.mode === "board") break;
  }
  if (!best) return null;

  const { arcs } = best;
  const first = arcs[0].from, last = arcs[arcs.length - 1].to;
  const label = arrival(last, query);
  // Even a zero-length gate has its own cue. Playback indexes steps by equal fractions.
  const points = [...arcs.map(a => a.from), last].map((node, i) => ({
    x: node.at[0], y: node.at[1], z: levels.get(node.level)!.depth_m, level: node.level,
    label: arcs[i] ? instruction(arcs[i], levels) : label,
  }));
  const steps = points.map((_, i) => ({
    start: i, end: Math.min(i + 1, arcs.length), progress: i / arcs.length,
    connector: s.connectors?.find(c => c.id === arcs[i]?.edge.connector_id),
  }));
  return {
    route: { id: [query.mode, first.id, last.id].join("-"), label, points, steps },
    distanceM: arcs.reduce((sum, a) => sum + a.meters, 0),
    stepFree: arcs.every(a => a.edge.step_free) && [first, last].every(n => n.kind !== "entrance" || accessible(n)),
    entranceId: query.mode === "exit" ? last.id : query.mode === "board" ? first.id : undefined,
    platformNodeId: query.mode === "exit" ? first.id : last.id,
    fromPlatformNodeId: query.mode === "transfer" ? first.id : undefined,
    equipmentUsed: [...new Set(arcs.flatMap(a => a.edge.equipment_id ? [a.edge.equipment_id] : []))],
  };
}

export function isRouteBlockedByOutage(s: StationSchematic, query: StationRouteQuery): boolean {
  return !!query.outOfServiceEquipment?.size && !computeStationRoute(s, query) &&
    !!computeStationRoute(s, { ...query, outOfServiceEquipment: undefined });
}
