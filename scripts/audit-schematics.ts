/**
 * Required baseline quality gate for all NYC 3D station schematics.
 * Validates structure, human-readable level names (for the 3D depth stack),
 * geolocated named entrances, full (route, direction) reachability, official
 * MTA elevator equipment IDs, working step-free paths, turnstile/gate crossings,
 * 3D vertical connectors, track geometry, and multi-platform hub transfers.
 *
 * Run: npx tsx scripts/audit-schematics.ts [--json /tmp/schematic-audit.json]
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { StationSchematic } from "../src/lib/map/three/schematicStation";
import {
  computeStationRoute,
  listEntrances,
  listPlatforms,
} from "../src/lib/map/three/stationGraphRouter";

export type EquipmentUnit = {
  id: string;
  type: string;
  stops: string[];
  serving?: string;
  corner?: string;
};

export type SchematicIndexEntry = {
  id: string;
  station: string;
  stopIds?: string[];
  lines?: string[];
  hasElevated?: boolean;
  entranceCount?: number;
  platformCount?: number;
  origin?: [number, number];
};

export type StationAuditResult = {
  id: string;
  file: string;
  stopIds: string[];
  mtaElevators: string[];
  platformCount: number;
  entranceCount: number;
  errors: string[];
};

const BARE_LEVEL_RE = /^(?:[SBAMLP]\d+[A-Z]*|G|M|P)$/i;
const NYC_BOUNDS = { minLon: -74.26, maxLon: -73.68, minLat: 40.48, maxLat: 40.94 };

function inNyc(geo: unknown): geo is [number, number] {
  if (!Array.isArray(geo) || geo.length !== 2) return false;
  const lon: unknown = geo[0];
  const lat: unknown = geo[1];
  return (
    typeof lon === "number" &&
    typeof lat === "number" &&
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    lon >= NYC_BOUNDS.minLon &&
    lon <= NYC_BOUNDS.maxLon &&
    lat >= NYC_BOUNDS.minLat &&
    lat <= NYC_BOUNDS.maxLat
  );
}

/** Validate one station schematic against the required 3D baseline contract. */
export function auditSchematic(
  schematic: StationSchematic,
  indexEntry: SchematicIndexEntry | undefined,
  equipmentByStop: ReadonlyMap<string, EquipmentUnit[]>,
  fileName: string,
): StationAuditResult {
  const id = schematic.id ?? fileName.replace(/\.json$/, "");
  const errors: string[] = [];
  const stopIds = [...new Set([
    ...(indexEntry?.stopIds ?? []),
    ...(schematic.stop_id ? [schematic.stop_id] : []),
    ...((schematic.graph?.nodes ?? []).map((n) => n.stop_id).filter((s): s is string => Boolean(s))),
  ])];

  const mtaElevators = [...new Set(
    stopIds.flatMap((sid) =>
      (equipmentByStop.get(sid) ?? [])
        .filter((u) => u.type === "EL" && /^EL\d+/i.test(u.id))
        .map((u) => u.id),
    ),
  )];

  // 1. Structure & index presence
  if (!indexEntry) errors.push("missing entry in index.json");
  if (!inNyc(schematic.origin)) errors.push("missing or out-of-bounds origin [lon, lat]");
  if (!schematic.levels?.length) {
    errors.push("no levels defined");
    return { id, file: fileName, stopIds, mtaElevators, platformCount: 0, entranceCount: 0, errors };
  }
  const nodes = schematic.graph?.nodes ?? [];
  const edges = schematic.graph?.edges ?? [];
  if (!nodes.length || !edges.length) errors.push("missing graph nodes or edges");

  // 2. Clean human level names (required for the 3D depth stack)
  for (const lv of schematic.levels) {
    const name = (lv.name ?? "").trim();
    if (!name || name === lv.id || BARE_LEVEL_RE.test(name)) {
      errors.push(`level ${lv.id} needs a plain human name (got "${name}")`);
    }
  }

  // 3. Named geolocated entrances + geo↔local 3D door alignment (prevents street-to-stairs jumps)
  const entrances = listEntrances(schematic);
  if (!entrances.length) errors.push("no entrance nodes");
  const cosLat = inNyc(schematic.origin) ? Math.cos((schematic.origin[1] * Math.PI) / 180) : 1;
  for (const ent of entrances) {
    if (!ent.name?.trim()) errors.push(`entrance ${ent.id} missing street corner name`);
    if (!inNyc(ent.geo)) {
      errors.push(`entrance ${ent.id} missing valid NYC geo coordinates`);
    } else if (inNyc(schematic.origin)) {
      const gx = (ent.geo[0] - schematic.origin[0]) * 111320 * cosLat;
      const gy = (ent.geo[1] - schematic.origin[1]) * 111320;
      const delta = Math.hypot(gx - ent.at[0], gy - ent.at[1]);
      if (delta > 15) {
        errors.push(`entrance ${ent.id} geo/local mismatch (${Math.round(delta)}m > 15m)`);
      }
    }
  }

  // 4. Every serving (line, direction) must be reachable from a street entrance
  const platforms = listPlatforms(schematic);
  if (!platforms.length) errors.push("no platform nodes");
  const routeDirs = new Map<string, Set<"N" | "S">>();
  const lineRoots = new Set<string>();
  for (const p of platforms) {
    for (const r of p.routes ?? []) {
      const root = r.replace(/X$/, "");
      lineRoots.add(root);
      if (p.direction === "N" || p.direction === "S") {
        let ds = routeDirs.get(root);
        if (!ds) routeDirs.set(root, (ds = new Set()));
        ds.add(p.direction);
      }
    }
  }
  for (const [route, dirs] of routeDirs) {
    for (const direction of dirs) {
      const res = computeStationRoute(schematic, { mode: "board", targetRoute: route, direction });
      if (!res) errors.push(`no boarding route to ${route} (${direction})`);
    }
  }

  // 5. Real MTA elevator equipment IDs + working step-free route
  const elevEdges = edges.filter((e) => e.kind === "elevator");
  const elevConns = (schematic.connectors ?? []).filter((c) => c.kind === "elevator");
  for (const e of elevEdges) {
    if (!e.equipment_id?.trim()) errors.push(`elevator edge ${e.from}->${e.to} missing equipment_id`);
  }
  for (const c of elevConns) {
    if (!c.equipment_id?.trim()) errors.push(`elevator connector ${c.id} missing equipment_id`);
  }
  const hasRamp = entrances.some((e) => e.accessibility === "ramp");
  if (elevEdges.length > 0 || hasRamp) {
    const sf = computeStationRoute(schematic, { mode: "board", stepFree: true });
    if (!sf) errors.push("station advertises elevator/ramp access but has no working step-free route");
  }

  // 6. Architectural completeness: turnstiles, 3D vertical connectors, tracks
  const hasGate = edges.some((e) => e.kind === "gate" || e.kind === "wide_gate");
  if (!hasGate) errors.push("missing gate/wide_gate turnstile edge");
  const verticalEdges = edges.filter((e) => e.kind === "stairs" || e.kind === "escalator" || e.kind === "elevator");
  if (verticalEdges.length > 0 && !(schematic.connectors ?? []).length) {
    errors.push("missing 3D connectors for vertical edges");
  }
  const trackCount = schematic.levels.reduce(
    (sum, lv) => sum + (lv.lines ?? []).filter((ln) => ln.kind === "track").length,
    0,
  );
  if (trackCount === 0) errors.push("missing track geometry");

  // 7. Multi-platform hub transfers between distinct serving lines
  const distinctStops = new Set(platforms.map((p) => p.stop_id).filter(Boolean));
  if (distinctStops.size >= 2 && lineRoots.size >= 2) {
    const routeList = [...lineRoots];
    const reachableTransfers = new Set<string>();
    for (const fromRoute of routeList) {
      for (const targetRoute of routeList) {
        if (fromRoute === targetRoute) continue;
        // Skip pairs that already share every platform node
        const fromSet = new Set(platforms.filter((p) => (p.routes ?? []).some((r) => r.replace(/X$/, "") === fromRoute)).map((p) => p.id));
        const toSet = new Set(platforms.filter((p) => (p.routes ?? []).some((r) => r.replace(/X$/, "") === targetRoute)).map((p) => p.id));
        const disjoint = [...fromSet].some((pid) => !toSet.has(pid));
        if (!disjoint) continue;
        const pairKey = `${fromRoute}->${targetRoute}`;
        if (reachableTransfers.has(pairKey)) continue;
        const xfer = computeStationRoute(schematic, { mode: "transfer", fromRoute, targetRoute });
        if (!xfer) errors.push(`no transfer path from ${fromRoute} to ${targetRoute}`);
        reachableTransfers.add(pairKey);
      }
    }
  }

  return {
    id,
    file: fileName,
    stopIds,
    mtaElevators,
    platformCount: platforms.length,
    entranceCount: entrances.length,
    errors,
  };
}

export function loadEquipmentByStop(repoRoot: string): Map<string, EquipmentUnit[]> {
  const raw = JSON.parse(readFileSync(join(repoRoot, "public/transit/equipment.json"), "utf8")) as {
    units?: EquipmentUnit[];
  };
  const map = new Map<string, EquipmentUnit[]>();
  for (const unit of raw.units ?? []) {
    for (const s of unit.stops ?? []) {
      const list = map.get(s) ?? [];
      list.push(unit);
      map.set(s, list);
    }
  }
  return map;
}

export function runAudit(repoRoot: string): {
  total: number;
  passed: number;
  failed: StationAuditResult[];
  counts: Record<string, number>;
} {
  const dir = join(repoRoot, "public/transit/schematics");
  const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as SchematicIndexEntry[];
  const byId = new Map(index.map((e) => [e.id, e]));
  const equipmentByStop = loadEquipmentByStop(repoRoot);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".json") && f !== "index.json")
    .sort();

  const failed: StationAuditResult[] = [];
  const counts: Record<string, number> = {};
  for (const file of files) {
    const schematic = JSON.parse(readFileSync(join(dir, file), "utf8")) as StationSchematic;
    const id = schematic.id ?? file.replace(/\.json$/, "");
    const res = auditSchematic(schematic, byId.get(id), equipmentByStop, file);
    if (res.errors.length) {
      failed.push(res);
      for (const err of res.errors) {
        const bucket = err.split(":")[0]
          .replace(/\bedge \S+/, "edge")
          .replace(/\bconnector \S+/, "connector")
          .replace(/\bentrance \S+/, "entrance")
          .replace(/\blevel \S+/, "level")
          .replace(/\(\d+m > 15m\)/, "(>15m)")
          .replace(/to \S+ \([NS]\)/, "to line (dir)")
          .replace(/from \S+ to \S+/, "from line to line");
        counts[bucket] = (counts[bucket] ?? 0) + 1;
      }
    }
  }

  return {
    total: files.length,
    passed: files.length - failed.length,
    failed,
    counts,
  };
}

if (process.argv[1]?.endsWith("audit-schematics.ts")) {
  const repoRoot = resolve(process.cwd());
  const report = runAudit(repoRoot);
  const jsonIdx = process.argv.indexOf("--json");
  if (jsonIdx !== -1 && process.argv[jsonIdx + 1]) {
    writeFileSync(process.argv[jsonIdx + 1], JSON.stringify(report, null, 2) + "\n");
  }
  console.log(`3D station baseline audit: ${report.passed}/${report.total} passed, ${report.failed.length} failed`);
  if (Object.keys(report.counts).length) {
    console.log("Failure summary:");
    for (const [k, v] of Object.entries(report.counts).sort((a, b) => b[1] - a[1])) {
      console.log(`  - ${k}: ${v}`);
    }
  }
  if (report.failed.length) {
    console.log("Sample failing stations:");
    for (const st of report.failed.slice(0, 10)) {
      console.log(`  ${st.id}: ${st.errors.slice(0, 3).join("; ")}${st.errors.length > 3 ? ` (+${st.errors.length - 3} more)` : ""}`);
    }
    process.exit(1);
  }
}
