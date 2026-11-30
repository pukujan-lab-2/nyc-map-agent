/**
 * The cartoon city's worker (#341). Everything slow happens here, off the main thread, so walking never
 * waits on it: decoding tiles, planning streets and buildings round an anchor near the camera, the
 * windows and shops near the walker, and the typed arrays the GPU draws. The main thread hands over
 * the tiles MapLibre already has; the worker fetches only the ones it is still missing, and plans
 * again when they arrive or when the anchor moves.
 *
 * In:  { type: "plan", id, at, eye, cityUrl, roadUrl, city: RawTile[], roads: RawTile[] }
 * Out: { type: "plan", id, at, base?: BaseBuffers, detail: DetailBuffers, stats }
 */
import { PMTiles } from "pmtiles";
import { baseBuffers, detailBuffers, transferables, type BaseBuffers, type DetailBuffers } from "./celBuffers";
import { CEL_PLAN_REACH_M, CEL_ZONE_M, planBase, planDetail, snapShops, type CelAnchor, type CelBase, type CelShopIn, type Pt } from "./celCityPlan";
import { decodeCityTile, decodeRoadTile, type CityTile, type RoadTile } from "./celTiles";
import { CITY_Z, ROAD_Z, tileKey, tilesAround, type TileId } from "./celTileIds";

export interface RawTile extends TileId { bytes: ArrayBuffer }
export interface PlanRequest { type: "plan"; id: number; at: CelAnchor; eye: Pt; cityUrl?: string; roadUrl?: string; city: RawTile[]; roads: RawTile[] }
export interface PlanReply { type: "plan"; id: number; at: CelAnchor; base?: BaseBuffers; detail: DetailBuffers; stats: { baseMs: number; detailMs: number; buildings: number; pieces: number; ink: number; tiles: number } }

const ctx = self as unknown as { postMessage(m: unknown, transfer: Transferable[]): void; onmessage: ((e: MessageEvent<PlanRequest>) => void) | null };

/** Decoded tiles, kept across anchors; the oldest go once there are more than this. */
const KEEP_TILES = 80;
const city = new Map<string, CityTile>();
const roads = new Map<string, RoadTile>();
let at: CelAnchor | null = null;
let wantCity: TileId[] = [], wantRoads: TileId[] = [];
let base: CelBase | null = null;
let shops: CelShopIn[] = [];
let stale = true;
let baseMs = 0;
let lastEye: Pt = [0, 0];
let archive: PMTiles | null = null;
let archiveUrl = "";
let fetching = false;

const sameAnchor = (a: CelAnchor | null, b: CelAnchor) => !!a && Math.abs(a.lng - b.lng) < 1e-9 && Math.abs(a.lat - b.lat) < 1e-9;

function moveTo(next: CelAnchor) {
  if (sameAnchor(at, next)) return;
  at = next;
  wantCity = tilesAround(next.lng, next.lat, CEL_PLAN_REACH_M, CITY_Z);
  wantRoads = tilesAround(next.lng, next.lat, CEL_ZONE_M + 60, ROAD_Z);
  stale = true;
}

function trim(m: Map<string, unknown>) {
  // Maps keep insertion order: the first keys are the oldest.
  for (const k of m.keys()) {
    if (m.size <= KEEP_TILES) break;
    m.delete(k);
  }
}

function take(list: RawTile[], into: Map<string, unknown>, decode: (b: ArrayBuffer, t: TileId) => unknown) {
  const wanted = new Set([...wantCity, ...wantRoads].map(tileKey));
  for (const t of list) {
    const k = tileKey(t);
    if (into.has(k)) continue;
    try {
      into.set(k, decode(t.bytes, t));
      if (wanted.has(k)) stale = true;
    } catch {
      /* a broken tile is skipped; the rest of the block still draws */
    }
  }
  trim(into);
}

function plan(): BaseBuffers | undefined {
  if (!at || (!stale && base)) return undefined;
  const t0 = performance.now();
  const tiles = wantCity.map((t) => city.get(tileKey(t))).filter((t): t is CityTile => !!t);
  const ground = wantRoads.map((t) => roads.get(tileKey(t))).filter((t): t is RoadTile => !!t);
  base = planBase({ buildings: tiles.flatMap((t) => t.buildings), roads: ground.flatMap((t) => t.roads), trees: tiles.flatMap((t) => t.trees), green: ground.flatMap((t) => t.green) }, at);
  shops = snapShops(base, tiles.flatMap((t) => t.shops));
  stale = false;
  const out = baseBuffers(base);
  baseMs = performance.now() - t0;
  return out;
}

function reply(id: number) {
  const b = plan();
  if (!base || !at) return;
  const t0 = performance.now();
  const d = planDetail(base, shops, lastEye);
  const detail = detailBuffers(d);
  const msg: PlanReply = {
    type: "plan", id, at, base: b, detail,
    stats: { baseMs: b ? baseMs : 0, detailMs: performance.now() - t0, buildings: base.buildings.length, pieces: base.pieces.length + d.pieces.length, ink: base.ink.length + d.ink.length, tiles: city.size + roads.size },
  };
  ctx.postMessage(msg, [...(b ? transferables(b) : []), ...transferables(detail)]);
}

/** Tiles MapLibre has not loaded (behind the camera, say) are fetched here, then the city is planned again. */
async function fetchMissing(cityUrl: string | undefined, roadUrl: string | undefined, id: number) {
  if (fetching) return;
  fetching = true;
  try {
    const jobs: Array<Promise<void>> = [];
    if (cityUrl) {
      if (archiveUrl !== cityUrl) {
        archive = new PMTiles(cityUrl);
        archiveUrl = cityUrl;
      }
      for (const t of wantCity) {
        if (city.has(tileKey(t))) continue;
        jobs.push(archive!.getZxy(t.z, t.x, t.y).then((r) => {
          if (r?.data) take([{ ...t, bytes: r.data }], city, decodeCityTile);
        }).catch(() => {}));
      }
    }
    if (roadUrl) {
      for (const t of wantRoads) {
        if (roads.has(tileKey(t))) continue;
        const url = roadUrl.replace("{z}", String(t.z)).replace("{x}", String(t.x)).replace("{y}", String(t.y));
        jobs.push(fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null)).then((bytes) => {
          if (bytes) take([{ ...t, bytes }], roads, decodeRoadTile);
        }).catch(() => {}));
      }
    }
    if (!jobs.length) return;
    await Promise.all(jobs);
    if (stale) reply(id);
  } finally {
    fetching = false;
  }
}

ctx.onmessage = (e) => {
  const m = e.data;
  if (m.type !== "plan") return;
  moveTo(m.at);
  take(m.city, city, decodeCityTile);
  take(m.roads, roads, decodeRoadTile);
  lastEye = m.eye;
  // Plan with what is here as soon as any of the anchor's tiles are; the missing ones follow.
  if (wantCity.some((t) => city.has(tileKey(t)))) reply(m.id);
  void fetchMissing(m.cityUrl, m.roadUrl, m.id);
};
