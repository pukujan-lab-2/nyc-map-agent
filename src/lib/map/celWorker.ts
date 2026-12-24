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
import { DESKTOP_CEL_BUDGET, celBudgetFor, planBase, planDetail, snapShops, type CelAnchor, type CelBase, type CelBudget, type CelShopIn, type Pt } from "./celCityPlan";
import { decodeCityTile, decodeRoadTile, type CityTile, type RoadTile } from "./celTiles";
import { CITY_Z, ROAD_Z, tileKey, tilesAround, type TileId } from "./celTileIds";

export interface RawTile extends TileId { bytes: ArrayBuffer }
export interface WarmRequest { type: "warm"; cityUrl?: string }
export interface PlanRequest { type: "plan"; id: number; at: CelAnchor; eye: Pt; compact?: boolean; cityUrl?: string; roadUrl?: string; city: RawTile[]; roads: RawTile[] }
export type WorkerRequest = WarmRequest | PlanRequest;
export interface PlanReply { type: "plan"; id: number; at: CelAnchor; pending?: boolean; base?: BaseBuffers; walls?: { rings: Pt[][]; segs: CelBase["segs"] }; detail: DetailBuffers; stats: { baseMs: number; detailMs: number; buildings: number; pieces: number; ink: number; tiles: number } }

const ctx = self as unknown as { postMessage(m: unknown, transfer: Transferable[]): void; onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null };

/** Decoded tiles, kept across anchors; the oldest go once there are more than this. */
const KEEP_TILES = 80;
const city = new Map<string, CityTile>();
const roads = new Map<string, RoadTile>();
let at: CelAnchor | null = null;
let budget: CelBudget = DESKTOP_CEL_BUDGET;
let wantCity: TileId[] = [], wantRoads: TileId[] = [];
let base: CelBase | null = null;
let shops: CelShopIn[] = [];
let baseMs = 0;
let lastEye: Pt = [0, 0];
let archive: PMTiles | null = null;
let archiveUrl = "";
let fetchGen = 0;
let fetchingGen = -1;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
/** Tiles of the current anchor confirmed empty (not transient errors): planning does not wait for them. */
const missing = new Set<string>();

const sameAnchor = (a: CelAnchor | null, b: CelAnchor) => !!a && Math.abs(a.lng - b.lng) < 1e-9 && Math.abs(a.lat - b.lat) < 1e-9;

function ensureArchive(cityUrl: string | undefined) {
  if (cityUrl && archiveUrl !== cityUrl) {
    archive = new PMTiles(cityUrl);
    archiveUrl = cityUrl;
  }
}

function moveTo(next: CelAnchor, nextBudget: CelBudget) {
  if (sameAnchor(at, next) && budget === nextBudget) return;
  at = next;
  budget = nextBudget;
  fetchGen++;
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  wantCity = tilesAround(next.lng, next.lat, budget.planReachM, CITY_Z);
  wantNear = new Set(tilesAround(next.lng, next.lat, budget.quickM, CITY_Z).map(tileKey));
  quick = false;
  hadRoadsInBase = false;
  wantRoads = tilesAround(next.lng, next.lat, budget.zoneM + 60, ROAD_Z);
  base = null;
  missing.clear();
}

function trim(m: Map<string, unknown>) {
  // Maps keep insertion order: the first keys are the oldest.
  for (const k of m.keys()) {
    if (m.size <= KEEP_TILES) break;
    m.delete(k);
  }
}

function take(list: RawTile[], into: Map<string, unknown>, decode: (b: ArrayBuffer, t: TileId) => unknown) {
  for (const t of list) {
    const k = tileKey(t);
    if (into.has(k)) continue;
    try {
      into.set(k, decode(t.bytes, t));
    } catch {
      /* a broken tile is skipped; the rest of the block still draws */
    }
  }
  trim(into);
}

// ---- NYC Parks properties (public/parks/nyc-parks.json, scripts/build-city-parks.ts) ----

interface CityParkFile { fetched: string; parks: Array<{ id: string; name: string; kind: "park" | "playground"; polys: Pt[][][] }> }
type CityPark = CityParkFile["parks"][number] & { box: [number, number, number, number] };
/** Every park and playground outline; null until loaded, empty if it could not be. */
let cityParks: CityPark[] | null = null;
let parksLoading: Promise<void> | null = null;
const PARKS_URL = "/parks/nyc-parks.json";
/** A copy older than this is worth refreshing (the owner's rule: city data never goes stale unnoticed). */
const PARKS_STALE_DAYS = 365;

function loadParks(): Promise<void> {
  parksLoading ??= fetch(new URL(PARKS_URL, self.location.origin))
    .then((r) => (r.ok ? (r.json() as Promise<CityParkFile>) : Promise.reject(new Error(String(r.status)))))
    .then((f) => {
      const ageDays = (Date.now() - Date.parse(f.fetched)) / 86_400_000;
      if (ageDays > PARKS_STALE_DAYS) console.warn(`NYC Parks outlines are ${Math.round(ageDays)} days old: run scripts/build-city-parks.ts`);
      cityParks = f.parks.map((p) => {
        let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
        for (const poly of p.polys) for (const [lng, lat] of poly[0]) {
          w = Math.min(w, lng);
          s = Math.min(s, lat);
          e = Math.max(e, lng);
          n = Math.max(n, lat);
        }
        return { ...p, box: [w, s, e, n] as [number, number, number, number] };
      });
    })
    .catch(() => {
      // Without them the cartoon city still draws, with the basemap's parks alone.
      cityParks = [];
    });
  return parksLoading;
}

/** The parks and playgrounds whose outline comes within the anchor's plate. */
function parksNear(a: CelAnchor, zoneM: number): Array<{ kind: "park" | "playground"; name: string; rings: Pt[][] }> {
  const dLat = (zoneM + 100) / 111_320, dLng = dLat / Math.cos((a.lat * Math.PI) / 180);
  return (cityParks ?? [])
    .filter((p) => p.box[0] < a.lng + dLng && p.box[2] > a.lng - dLng && p.box[1] < a.lat + dLat && p.box[3] > a.lat - dLat)
    .flatMap((p) => p.polys.map((rings) => ({ kind: p.kind, name: p.name, rings })));
}

/** Every tile the anchor needs is here, or known to be unobtainable, and the parks file has been read when enabled. */
const complete = () =>
  (!budget.includeCityParks || cityParks !== null) &&
  wantCity.every((t) => city.has(tileKey(t)) || missing.has(`c${tileKey(t)}`)) && wantRoads.every((t) => roads.has(tileKey(t)) || missing.has(`r${tileKey(t)}`));

/**
 * A first, quick plan (#341: today's look showed for 5 to 15 s on a cold start): as soon as the streets'
 * tiles are in and the buildings' within budget.quickM, plan with those. The full plan follows once every
 * tile (and the parks file on desktop) is in.
 */
let quick = false;
let hadRoadsInBase = false;
let wantNear = new Set<string>();
const nearCityReady = () =>
  wantCity.every((t) => !wantNear.has(tileKey(t)) || city.has(tileKey(t)) || missing.has(`c${tileKey(t)}`));
const hasAnyNearCity = () =>
  wantCity.some((t) => wantNear.has(tileKey(t)) && city.has(tileKey(t)));
const roadsReady = () =>
  wantRoads.every((t) => roads.has(tileKey(t)) || missing.has(`r${tileKey(t)}`));
const quickReady = () => roadsReady() && nearCityReady();

function plan(allowBuildingsOnly = false): BaseBuffers | undefined {
  if (!at || (base && !quick)) return undefined;
  const full = complete();
  const canUpgradeRoads = Boolean(base && quick && !hadRoadsInBase && roadsReady());
  const canQuick = !base && (quickReady() || (allowBuildingsOnly && nearCityReady() && hasAnyNearCity()));
  if (!full && !canQuick && !canUpgradeRoads) return undefined;
  quick = !full;
  hadRoadsInBase = roadsReady();
  const t0 = performance.now();
  const tiles = wantCity.filter((t) => full || wantNear.has(tileKey(t))).map((t) => city.get(tileKey(t))).filter((t): t is CityTile => !!t);
  const ground = wantRoads.map((t) => roads.get(tileKey(t))).filter((t): t is RoadTile => !!t);
  base = planBase(
    { buildings: tiles.flatMap((t) => t.buildings), roads: ground.flatMap((t) => t.roads), trees: tiles.flatMap((t) => t.trees), green: ground.flatMap((t) => t.green), benches: tiles.flatMap((t) => t.benches), parks: budget.includeCityParks && full ? parksNear(at, budget.zoneM) : [], names: ground.flatMap((t) => t.names), hydrants: tiles.flatMap((t) => t.hydrants) },
    at,
    { zoneM: budget.zoneM, planReachM: budget.planReachM },
  );
  shops = snapShops(base, tiles.flatMap((t) => t.shops));
  const out = baseBuffers(base);
  baseMs = performance.now() - t0;
  return out;
}

function reply(id: number, allowBuildingsOnly = false) {
  const b = plan(allowBuildingsOnly);
  if (!base || !at) {
    // Not planned yet (tiles still coming): say so, so the main thread can ask again later.
    ctx.postMessage({ type: "plan", id, at, pending: true }, []);
    return;
  }
  const t0 = performance.now();
  const d = planDetail(base, shops, lastEye, budget.nearM, budget.zoneM);
  const detail = detailBuffers(d);
  // Buildings near the anchor, and street-tree trunks as small squares, so nobody walks through either.
  const trunks = base.pieces.filter((x) => x.piece === "tree").map((x) => {
    const [px, py] = x.p, r = 0.25 * x.s[0];
    return [[px - r, py - r], [px + r, py - r], [px + r, py + r], [px - r, py + r]] as Pt[];
  });
  // Benches too: Street view once opened sitting on one at Whitney Avenue.
  const benches = base.pieces.filter((x) => x.piece === "bench").map((x) => {
    const [px, py] = x.p, [tx, ty] = x.t, [nx, ny] = x.n;
    const r = ([[-0.95, -0.3], [0.95, -0.3], [0.95, 0.3], [-0.95, 0.3]] as Pt[]).map(([u, v]): Pt => [px + tx * u + nx * v, py + ty * u + ny * v]);
    return tx * ny - ty * nx > 0 ? r : r.reverse(); // counter-clockwise, like the buildings
  });
  // Lamp, traffic-light and sign posts as 0.4 m squares: Street view does not open with one in your face.
  const posts = base.pieces.filter((x) => x.piece === "lamp" || x.piece === "traffic_light" || x.piece === "sign_pole" || x.piece === "hydrant").map((x) => {
    const [px, py] = x.p;
    return [[px - 0.2, py - 0.2], [px + 0.2, py - 0.2], [px + 0.2, py + 0.2], [px - 0.2, py + 0.2]] as Pt[];
  });
  const wallLimit = Math.min(350, budget.zoneM - 10);
  const walls = b ? { rings: [...base.buildings.filter((x) => Math.hypot(...x.rings[0][0]) < wallLimit).map((x) => x.rings[0]), ...trunks, ...benches, ...posts], segs: base.segs } : undefined;
  const msg: PlanReply = {
    type: "plan", id, at, base: b, walls, detail,
    stats: { baseMs: b ? baseMs : 0, detailMs: performance.now() - t0, buildings: base.buildings.length, pieces: base.pieces.length + d.pieces.length, ink: base.ink.length + d.ink.length, tiles: city.size + roads.size },
  };
  ctx.postMessage(msg, [...(b ? transferables(b) : []), ...transferables(detail)]);
}

/** Tiles MapLibre has not loaded (behind the camera, say) are fetched here, then the city is planned again. */
async function fetchMissing(cityUrl: string | undefined, roadUrl: string | undefined, id: number, gen: number, retries = 0) {
  if (fetchingGen === gen) return;
  fetchingGen = gen;
  let hadError = false;
  try {
    ensureArchive(cityUrl);
    const cityJob = async (t: TileId) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const r = await archive!.getZxy(t.z, t.x, t.y);
          if (gen !== fetchGen) return;
          if (r?.data) take([{ ...t, bytes: r.data }], city, decodeCityTile);
          else missing.add(`c${tileKey(t)}`);
          return;
        } catch {
          if (gen !== fetchGen) return;
          if (attempt === 0) await new Promise((res) => setTimeout(res, 600));
        }
      }
      if (gen === fetchGen) hadError = true;
    };
    const roadJob = async (t: TileId) => {
      const url = roadUrl!.replace("{z}", String(t.z)).replace("{x}", String(t.x)).replace("{y}", String(t.y));
      for (let attempt = 0; attempt < 2; attempt++) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 8000);
        try {
          const r = await fetch(url, { signal: ctrl.signal });
          if (gen !== fetchGen) return;
          if (r.ok) {
            const bytes = await r.arrayBuffer();
            if (gen === fetchGen) take([{ ...t, bytes }], roads, decodeRoadTile);
            return;
          }
          if (r.status === 404 || r.status === 204) {
            missing.add(`r${tileKey(t)}`);
            return;
          }
          if (r.status < 500 && r.status !== 429) {
            hadError = true;
            return;
          }
        } catch {
          if (gen !== fetchGen) return;
        } finally {
          clearTimeout(timer);
        }
        if (attempt === 0) await new Promise((res) => setTimeout(res, 600));
      }
      if (gen === fetchGen) hadError = true;
    };
    // In two parallel lanes: start street tiles and near building tiles together, but reply with
    // building walls as soon as the internal city tiles arrive instead of blocking on external roads.
    const nearCityJobs = cityUrl
      ? wantCity.filter((t) => wantNear.has(tileKey(t)) && !city.has(tileKey(t)) && !missing.has(`c${tileKey(t)}`)).map(cityJob)
      : [];
    const nearRoadJobs = roadUrl
      ? wantRoads.filter((t) => !roads.has(tileKey(t)) && !missing.has(`r${tileKey(t)}`)).map(roadJob)
      : [];
    const nearCityPromise = nearCityJobs.length ? Promise.all(nearCityJobs) : null;
    const nearRoadPromise = nearRoadJobs.length ? Promise.all(nearRoadJobs) : null;
    if (nearCityPromise) {
      await nearCityPromise;
      if (gen !== fetchGen) return;
      if (!base && nearCityReady() && hasAnyNearCity()) reply(id, true);
    }
    if (nearRoadPromise) {
      await nearRoadPromise;
      if (gen !== fetchGen) return;
      if (!base && (quickReady() || (nearCityReady() && hasAnyNearCity()))) reply(id, true);
      else if (base && quick && !hadRoadsInBase && roadsReady()) reply(id);
    }
    const rest = [
      ...(budget.includeCityParks && cityParks === null ? [loadParks()] : []),
      ...(cityUrl && gen === fetchGen ? wantCity.filter((t) => !city.has(tileKey(t)) && !missing.has(`c${tileKey(t)}`)).map(cityJob) : []),
    ];
    if (!nearCityPromise && !nearRoadPromise && !rest.length) return;
    await Promise.all(rest);
    if (gen !== fetchGen) return;
    if (!base || quick) reply(id, true);
  } finally {
    if (fetchingGen === gen) fetchingGen = -1;
    if (hadError && gen === fetchGen && (!base || quick) && retries < 3) {
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (gen === fetchGen && (!base || quick)) void fetchMissing(cityUrl, roadUrl, id, gen, retries + 1);
      }, 2500);
    }
  }
}

ctx.onmessage = (e) => {
  const m = e.data;
  if (m.type === "warm") {
    ensureArchive(m.cityUrl);
    if (archive) void archive.getHeader().catch(() => {});
    return;
  }
  if (m.type !== "plan") return;
  moveTo(m.at, celBudgetFor(!!m.compact));
  take(m.city, city, decodeCityTile);
  take(m.roads, roads, decodeRoadTile);
  lastEye = m.eye;
  // The plan waits for all the anchor's tiles; detail near the walker follows it.
  reply(m.id);
  void fetchMissing(m.cityUrl, m.roadUrl, m.id, fetchGen);
};
