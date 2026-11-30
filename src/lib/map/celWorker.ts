/**
 * The cartoon city's worker (#341). Everything slow happens here, off the main thread, so walking never
 * waits on it: decoding tiles, planning streets and buildings, the windows and shops near the walker,
 * and the typed arrays the GPU draws. The main thread hands over the tiles MapLibre already has; the
 * worker fetches only the ones it is still missing, and plans the block again when they arrive.
 *
 * In:  { type: "plan", id, eye, cityUrl, roadUrl, city: RawTile[], roads: RawTile[] }
 * Out: { type: "plan", id, base?: BaseBuffers, detail: DetailBuffers, stats }
 */
import { PMTiles } from "pmtiles";
import { baseBuffers, detailBuffers, transferables, type BaseBuffers, type DetailBuffers } from "./celBuffers";
import { CEL_PILOT, CEL_PLAN_REACH_M, CEL_ZONE_M, planBase, planDetail, snapShops, type CelBase, type CelRoadIn, type CelShopIn, type Pt } from "./celCityPlan";
import { decodeCityTile, decodeRoadTile, type CityTile } from "./celTiles";
import { CITY_Z, ROAD_Z, tileKey, tilesAround, type TileId } from "./celTileIds";

export interface RawTile extends TileId { bytes: ArrayBuffer }
export interface PlanRequest { type: "plan"; id: number; eye: Pt; cityUrl?: string; roadUrl?: string; city: RawTile[]; roads: RawTile[] }
export interface PlanReply { type: "plan"; id: number; base?: BaseBuffers; detail: DetailBuffers; stats: { baseMs: number; detailMs: number; buildings: number; pieces: number; ink: number; tiles: number } }

const ctx = self as unknown as { postMessage(m: unknown, transfer: Transferable[]): void; onmessage: ((e: MessageEvent<PlanRequest>) => void) | null };

const city = new Map<string, CityTile>();
const roads = new Map<string, CelRoadIn[]>();
const wantCity = tilesAround(CEL_PILOT.lng, CEL_PILOT.lat, CEL_PLAN_REACH_M, CITY_Z);
const wantRoads = tilesAround(CEL_PILOT.lng, CEL_PILOT.lat, CEL_ZONE_M + 60, ROAD_Z);
const wanted = new Set([...wantCity, ...wantRoads].map(tileKey));
let base: CelBase | null = null;
let shops: CelShopIn[] = [];
let stale = true;
let baseMs = 0;
let lastEye: Pt = [0, 0];
let archive: PMTiles | null = null;
let fetching = false;

function take(list: RawTile[], into: Map<string, unknown>, decode: (b: ArrayBuffer, t: TileId) => unknown) {
  for (const t of list) {
    const k = tileKey(t);
    if (!wanted.has(k) || into.has(k)) continue;
    try {
      into.set(k, decode(t.bytes, t));
      stale = true;
    } catch {
      /* a broken tile is skipped; the rest of the block still draws */
    }
  }
}

function plan(): BaseBuffers | undefined {
  if (!stale && base) return undefined;
  const t0 = performance.now();
  const tiles = [...city.values()];
  base = planBase({ buildings: tiles.flatMap((t) => t.buildings), roads: [...roads.values()].flat(), trees: tiles.flatMap((t) => t.trees) });
  // The same shop can sit in two tiles' buffers: keep it once.
  const seen = new Set<string>();
  shops = snapShops(base, tiles.flatMap((t) => t.shops).filter((s) => {
    const k = `${s.name}@${s.lng.toFixed(6)},${s.lat.toFixed(6)}`;
    return seen.has(k) ? false : (seen.add(k), true);
  }));
  stale = false;
  const out = baseBuffers(base);
  baseMs = performance.now() - t0;
  return out;
}

function reply(id: number) {
  const b = plan();
  if (!base) return;
  const t0 = performance.now();
  const d = planDetail(base, shops, lastEye);
  const detail = detailBuffers(d);
  const msg: PlanReply = {
    type: "plan", id, base: b, detail,
    stats: { baseMs: b ? baseMs : 0, detailMs: performance.now() - t0, buildings: base.buildings.length, pieces: base.pieces.length + d.pieces.length, ink: base.ink.length + d.ink.length, tiles: city.size + roads.size },
  };
  ctx.postMessage(msg, [...(b ? transferables(b) : []), ...transferables(detail)]);
}

/** Tiles MapLibre has not loaded (behind the camera, say) are fetched here, then the block is planned again. */
async function fetchMissing(cityUrl: string | undefined, roadUrl: string | undefined, id: number) {
  if (fetching) return;
  fetching = true;
  try {
    const jobs: Array<Promise<void>> = [];
    if (cityUrl) {
      archive ??= new PMTiles(cityUrl);
      for (const t of wantCity) {
        if (city.has(tileKey(t))) continue;
        jobs.push(archive.getZxy(t.z, t.x, t.y).then((r) => {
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
  take(m.city, city, decodeCityTile);
  take(m.roads, roads, decodeRoadTile);
  lastEye = m.eye;
  // Plan with what is here as soon as there is anything at all; the missing tiles follow.
  if (city.size) reply(m.id);
  void fetchMissing(m.cityUrl, m.roadUrl, m.id);
};
