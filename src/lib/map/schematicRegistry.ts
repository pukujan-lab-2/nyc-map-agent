/**
 * Lazy on-demand loader and lookup registry for 3D station cutaway blueprints.
 * Fetches only the tiny index manifest and the single station JSON a rider opens,
 * keeping initial bundle size near zero even with 40+ stations.
 */
import type { StationSchematic } from "./three/schematicStation";

export type SchematicIndexEntry = {
  id: string;
  station: string;
  stopIds: string[];
  lines: string[];
  hasElevated: boolean;
  entranceCount: number;
  platformCount: number;
  schema: string;
  status: "walk-verified" | "plan-drafted";
  origin?: [number, number];
};

const INDEX_URL = "/transit/schematics/index.json";

let indexPromise: Promise<SchematicIndexEntry[]> | null = null;
let cachedIndex: SchematicIndexEntry[] | null = null;
const schematicCache = new Map<string, Promise<StationSchematic>>();

export function loadSchematicIndex(): Promise<SchematicIndexEntry[]> {
  if (cachedIndex) return Promise.resolve(cachedIndex);
  if (!indexPromise) {
    indexPromise = fetch(INDEX_URL)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<SchematicIndexEntry[]>;
      })
      .then((rows) => {
        const list = Array.isArray(rows) ? rows : [];
        cachedIndex = list;
        return list;
      })
      .catch(() => {
        indexPromise = null;
        return [];
      });
  }
  return indexPromise;
}

export function getCachedSchematicIndex(): SchematicIndexEntry[] | null {
  return cachedIndex;
}

const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function matchSchematicEntry(
  entries: readonly SchematicIndexEntry[],
  stopId?: string | null,
  stationName?: string | null,
): SchematicIndexEntry | null {
  if (stopId) {
    const clean = stopId.replace(/[NS]$/, "").trim();
    const byStop = entries.find((e) => e.stopIds.includes(clean));
    if (byStop) return byStop;
  }
  if (stationName) {
    const needle = normName(stationName);
    if (!needle) return null;
    const exact = entries.find((e) => normName(e.station) === needle);
    if (exact) return exact;
    const partial = entries.find((e) => {
      const hay = normName(e.station);
      return hay.includes(needle) || needle.includes(hay);
    });
    if (partial) return partial;
  }
  return null;
}

export async function findSchematicForStop(
  stopId?: string | null,
  stationName?: string | null,
): Promise<SchematicIndexEntry | null> {
  const entries = await loadSchematicIndex();
  return matchSchematicEntry(entries, stopId, stationName);
}

export function loadSchematic(id: string): Promise<StationSchematic> {
  const hit = schematicCache.get(id);
  if (hit) return hit;
  const safeId = encodeURIComponent(id);
  const p = fetch(`/transit/schematics/${safeId}.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<StationSchematic>;
    })
    .catch((err) => {
      schematicCache.delete(id);
      throw err;
    });
  schematicCache.set(id, p);
  return p;
}
