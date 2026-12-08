import type { StaticSystem } from "../../../src/features/transit/model";
import { stationOf } from "../../../src/features/transit/model";
import type { SlimAlert } from "./alerts";
import type { Outage } from "../../../src/features/transit/hooks";

/**
 * Extracts a factual mini-graph from `StaticSystem` for a single service alert or outage group (#379).
 * The AI reasoner receives this grounded subgraph instead of guessing NYC geography or station IDs from memory.
 */
export interface SubgraphStation {
  id: string;
  name: string;
  lines: string[];
  otherLines: string[];
  hasElevator: boolean;
}

export interface NoticeSubgraph {
  kind: "alert" | "outage";
  id: string;
  route: string;
  headline: string;
  rawText: string;
  affected: SubgraphStation[];
  nearbyOpen: SubgraphStation[];
  nearbyAccessible: SubgraphStation[];
  validStationIds: Set<string>;
  validLines: Set<string>;
}

const COMPLEX_M = 250;
const ACCESSIBLE_M = 1200;

const metresBetween = (a: [number, number], b: [number, number]) =>
  Math.hypot((a[0] - b[0]) * 84_400, (a[1] - b[1]) * 111_320);

function elevatorIds(sys: StaticSystem): Set<string> {
  const out = new Set<string>();
  for (const f of sys.entrances?.features ?? []) {
    if (!/elevator/i.test(f.properties.kind)) continue;
    for (const id of String(f.properties.id).split(/;\s*/)) if (id.trim()) out.add(id.trim());
  }
  return out;
}

function stationRecord(sys: StaticSystem, lifts: Set<string>) {
  return sys.stations.features.map((f) => ({
    id: String(f.properties.id),
    name: String(f.properties.name),
    lines: String(f.properties.routes ?? "").split(/[\s,]+/).filter(Boolean),
    at: f.geometry.coordinates as [number, number],
    hasElevator: lifts.has(String(f.properties.id)),
  }));
}

function enrich(
  target: ReturnType<typeof stationRecord>[number],
  all: ReturnType<typeof stationRecord>,
  excludeLines: Set<string>,
): SubgraphStation {
  const sameComplex = all.filter((s) => s.id === target.id || metresBetween(s.at, target.at) <= COMPLEX_M);
  const allComplexLines = [...new Set(sameComplex.flatMap((s) => s.lines))];
  const otherLines = allComplexLines.filter((l) => !excludeLines.has(l) && !l.endsWith("X"));
  return {
    id: target.id,
    name: target.name,
    lines: target.lines,
    otherLines,
    hasElevator: target.hasElevator || sameComplex.some((s) => s.hasElevator),
  };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function buildAlertSubgraph(alert: SlimAlert, route: string, sys: StaticSystem): NoticeSubgraph {
  const lifts = elevatorIds(sys);
  const all = stationRecord(sys, lifts);
  const byId = new Map(all.map((s) => [s.id, s]));
  const exclude = new Set([route, ...alert.routes]);

  const affectedIds = new Set<string>();
  for (const raw of alert.stops) {
    const id = stationOf("subway", raw);
    if (byId.has(id)) affectedIds.add(id);
  }
  const haystack = `${alert.text}\n${alert.description}`.toLowerCase();
  for (const s of all) {
    const clean = norm(s.name);
    if (clean.length >= 4 && haystack.includes(clean)) affectedIds.add(s.id);
  }

  const affected = [...affectedIds].map((id) => byId.get(id)!).filter(Boolean).map((s) => enrich(s, all, exclude));

  const seq = Object.keys(sys.stopM[route] ?? {}).sort((a, b) => (sys.stopM[route][a] ?? 0) - (sys.stopM[route][b] ?? 0));
  const openIds = new Set<string>();
  for (const id of affectedIds) {
    const idx = seq.indexOf(id);
    if (idx < 0) continue;
    for (let step = idx - 1; step >= 0; step--) if (!affectedIds.has(seq[step])) { openIds.add(seq[step]); break; }
    for (let step = idx + 1; step < seq.length; step++) if (!affectedIds.has(seq[step])) { openIds.add(seq[step]); break; }
  }
  const nearbyOpen = [...openIds].slice(0, 8).map((id) => enrich(byId.get(id)!, all, exclude));

  const anchor = affected.length ? byId.get(affected[0].id)?.at : undefined;
  const nearbyAccessible = anchor
    ? all
      .filter((s) => !affectedIds.has(s.id) && s.hasElevator && metresBetween(s.at, anchor) <= ACCESSIBLE_M)
      .sort((a, b) => metresBetween(a.at, anchor) - metresBetween(b.at, anchor))
      .slice(0, 6)
      .map((s) => enrich(s, all, exclude))
    : [];

  return {
    kind: "alert",
    id: alert.id,
    route,
    headline: alert.text,
    rawText: [alert.text, alert.description, alert.period].filter(Boolean).join("\n"),
    affected,
    nearbyOpen,
    nearbyAccessible,
    validStationIds: new Set(all.map((s) => s.id)),
    validLines: new Set([...all.flatMap((s) => s.lines), ...Object.keys(sys.stopM)]),
  };
}

export function buildOutageSubgraph(outages: Outage[], sys: StaticSystem): NoticeSubgraph {
  const lifts = elevatorIds(sys);
  const all = stationRecord(sys, lifts);
  const byId = new Map(all.map((s) => [s.id, s]));
  const routes = [...new Set(outages.flatMap((o) => o.routes))];
  const exclude = new Set<string>();

  const affectedIds = new Set<string>();
  for (const o of outages) {
    for (const raw of o.stops) {
      const id = stationOf("subway", raw);
      if (byId.has(id)) affectedIds.add(id);
    }
  }
  if (!affectedIds.size && outages[0]?.station) {
    const key = norm(outages[0].station);
    for (const s of all) if (norm(s.name) === key) affectedIds.add(s.id);
  }
  const affected = [...affectedIds].map((id) => enrich(byId.get(id)!, all, exclude));

  const anchors = [...affectedIds].map((id) => byId.get(id)?.at).filter((p): p is [number, number] => Boolean(p));
  const nearbyAccessible = anchors.length
    ? all
      .filter((s) => !affectedIds.has(s.id) && s.hasElevator)
      .map((s) => ({ s, d: Math.min(...anchors.map((a) => metresBetween(s.at, a))) }))
      .filter((x) => x.d <= ACCESSIBLE_M * 1.5 || x.s.lines.some((l) => routes.includes(l)))
      .sort((a, b) => a.d - b.d)
      .slice(0, 6)
      .map((x) => enrich(x.s, all, exclude))
    : [];

  const headline = `${outages.map((o) => o.station)[0] ?? "Station"} ${outages[0]?.equipment.toLowerCase() ?? "elevator"} outage`;
  const rawText = outages.map((o) => `${o.equipment} (${o.station}, ${o.routes.join("/")}): ${o.serving}. ${o.alternative}`).join("\n\n");

  return {
    kind: "outage",
    id: `outage:${outages.map((o) => o.id).join(",")}`,
    route: routes[0] ?? "",
    headline,
    rawText,
    affected,
    nearbyOpen: [],
    nearbyAccessible,
    validStationIds: new Set(all.map((s) => s.id)),
    validLines: new Set([...all.flatMap((s) => s.lines), ...Object.keys(sys.stopM)]),
  };
}
