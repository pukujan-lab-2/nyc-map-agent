import { cached } from "../../lib/ttlCache";

export interface StopSignPoint {
  lon: number;
  lat: number;
  street: string;
}

export interface StopSignGrid {
  cell: number;
  buckets: Map<string, StopSignPoint[]>;
}

const STOP_SIGNS_URL = "https://data.cityofnewyork.us/resource/qt6m-xctn.json";
const KY = 111_320;
const KX40 = KY * Math.cos((40.7 * Math.PI) / 180);

// EPSG:2263 (NAD83 / NY Long Island ftUS) Lambert Conformal Conic constants
const A = 6_378_137.0;
const F = 1 / 298.257222101;
const E = Math.sqrt(2 * F - F * F);
const PHI0 = ((40 + 10 / 60) * Math.PI) / 180;
const PHI1 = ((40 + 40 / 60) * Math.PI) / 180;
const PHI2 = ((41 + 2 / 60) * Math.PI) / 180;
const LAM0 = (-74.0 * Math.PI) / 180;
const FE = 300_000.0;
const FT_TO_M = 1200.0 / 3937.0;

const mFn = (phi: number) => Math.cos(phi) / Math.sqrt(1 - (E * Math.sin(phi)) ** 2);
const tFn = (phi: number) =>
  Math.tan(Math.PI / 4 - phi / 2) / ((1 - E * Math.sin(phi)) / (1 + E * Math.sin(phi))) ** (E / 2);

const M1 = mFn(PHI1);
const M2 = mFn(PHI2);
const T0 = tFn(PHI0);
const T1 = tFn(PHI1);
const T2 = tFn(PHI2);
const LCC_N = (Math.log(M1) - Math.log(M2)) / (Math.log(T1) - Math.log(T2));
const LCC_F = M1 / (LCC_N * T1 ** LCC_N);
const RHO0 = A * LCC_F * T0 ** LCC_N;

/** Converts NY Long Island State Plane feet (EPSG:2263) to WGS84 `[lon, lat]`. */
export function nyStatePlaneToWgs84(xFt: number, yFt: number): [number, number] | null {
  if (!Number.isFinite(xFt) || !Number.isFinite(yFt) || xFt < 800_000 || xFt > 1_200_000 || yFt < 80_000 || yFt > 350_000) {
    return null;
  }
  const x = xFt * FT_TO_M - FE;
  const y = yFt * FT_TO_M;
  const rho = Math.hypot(x, RHO0 - y);
  const theta = Math.atan2(x, RHO0 - y);
  const t = (rho / (A * LCC_F)) ** (1 / LCC_N);
  let phi = Math.PI / 2 - 2 * Math.atan(t);
  for (let i = 0; i < 6; i++) {
    phi = Math.PI / 2 - 2 * Math.atan(t * ((1 - E * Math.sin(phi)) / (1 + E * Math.sin(phi))) ** (E / 2));
  }
  const lam = theta / LCC_N + LAM0;
  const lon = Math.round(((lam * 180) / Math.PI) * 1e6) / 1e6;
  const lat = Math.round(((phi * 180) / Math.PI) * 1e6) / 1e6;
  if (lon < -74.3 || lon > -73.65 || lat < 40.45 || lat > 40.95) return null;
  return [lon, lat];
}

const SUFFIX_MAP: Record<string, string> = {
  AVENUE: "AV",
  AVE: "AV",
  STREET: "ST",
  STR: "ST",
  ROAD: "RD",
  BOULEVARD: "BLVD",
  DRIVE: "DR",
  PLACE: "PL",
  LANE: "LN",
  PARKWAY: "PKWY",
  PKY: "PKWY",
  COURT: "CT",
  TERRACE: "TER",
  EXPRESSWAY: "EXPY",
  TURNPIKE: "TPKE",
  HIGHWAY: "HWY",
};

/** Normalizes NYC street names across CSCL centerlines and DOT sign orders. */
export function normStreet(raw: string | undefined): string {
  if (!raw) return "";
  const cleaned = raw
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned
    .split(/\s+/)
    .map((tok) => {
      const ord = /^(\d+)(?:ST|ND|RD|TH)$/.exec(tok);
      if (ord) return ord[1];
      return SUFFIX_MAP[tok] ?? tok;
    })
    .join(" ");
}

export function buildStopSignGrid(signs: StopSignPoint[], cell = 0.002): StopSignGrid {
  const buckets = new Map<string, StopSignPoint[]>();
  for (const s of signs) {
    const k = `${Math.floor(s.lon / cell)},${Math.floor(s.lat / cell)}`;
    let list = buckets.get(k);
    if (!list) {
      list = [];
      buckets.set(k, list);
    }
    list.push(s);
  }
  return { cell, buckets };
}

function pointSegDistM(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = (bx - ax) * KX40;
  const dy = (by - ay) * KY;
  const vx = (px - ax) * KX40;
  const vy = (py - ay) * KY;
  const l2 = dx * dx + dy * dy;
  const u = l2 > 0 ? Math.max(0, Math.min(1, (vx * dx + vy * dy) / l2)) : 0;
  return Math.hypot(vx - u * dx, vy - u * dy);
}

/**
 * Matches stop signs facing the street each bus line runs along (`streets[i][j]`),
 * deduplicating corners within 30 m so divided intersections never double-stop buses.
 */
export function matchRouteStopSigns(
  lines: Array<Array<[number, number]>>,
  streets: string[][],
  grid: StopSignGrid,
  stops: Array<{ lon: number; lat: number }> = [],
): Array<[number, number]> {
  if (!grid.buckets.size) return [];
  const matched: Array<[number, number]> = [];
  const dedupCell = 0.001;
  const seen = new Map<string, Array<[number, number]>>();

  const addUnique = (lon: number, lat: number) => {
    for (const st of stops) {
      if (Math.hypot((st.lon - lon) * KX40, (st.lat - lat) * KY) < 25) return;
    }
    const cx = Math.floor(lon / dedupCell);
    const cy = Math.floor(lat / dedupCell);
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        for (const [ex, ey] of seen.get(`${gx},${gy}`) ?? []) {
          if (Math.hypot((ex - lon) * KX40, (ey - lat) * KY) < 30) return;
        }
      }
    }
    const k = `${cx},${cy}`;
    let list = seen.get(k);
    if (!list) {
      list = [];
      seen.set(k, list);
    }
    list.push([lon, lat]);
    matched.push([lon, lat]);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineStreets = streets[i] ?? [];
    for (let j = 1; j < line.length; j++) {
      const a = line[j - 1];
      const b = line[j];
      const allowed = new Set<string>();
      const sA = normStreet(lineStreets[j - 1]);
      const sB = normStreet(lineStreets[j]);
      if (sA) allowed.add(sA);
      if (sB) allowed.add(sB);
      if (!allowed.size) continue;

      const loX = Math.floor(Math.min(a[0], b[0]) / grid.cell) - 1;
      const hiX = Math.floor(Math.max(a[0], b[0]) / grid.cell) + 1;
      const loY = Math.floor(Math.min(a[1], b[1]) / grid.cell) - 1;
      const hiY = Math.floor(Math.max(a[1], b[1]) / grid.cell) + 1;
      for (let gx = loX; gx <= hiX; gx++) {
        for (let gy = loY; gy <= hiY; gy++) {
          for (const sg of grid.buckets.get(`${gx},${gy}`) ?? []) {
            if (!allowed.has(sg.street)) continue;
            if (pointSegDistM(sg.lon, sg.lat, a[0], a[1], b[0], b[1]) <= 24) {
              addUnique(sg.lon, sg.lat);
            }
          }
        }
      }
    }
  }
  return matched;
}

/** Loads NYC DOT Current R1-1 stop signs once per day; returns empty grid on failure. */
export async function loadNycStopSigns(): Promise<StopSignGrid> {
  return cached("nyc-stop-signs:v1", 24 * 3600_000, async () => {
    try {
      const qs = new URLSearchParams({
        $select: "on_street,sign_x_coord,sign_y_coord",
        $where: "record_type='Current' AND sign_code like 'R1-1%'",
        $limit: "50000",
      });
      const res = await fetch(`${STOP_SIGNS_URL}?${qs}`, { signal: AbortSignal.timeout(25_000) });
      if (!res.ok) return buildStopSignGrid([]);
      const rows = (await res.json()) as Array<{
        on_street?: string;
        sign_x_coord?: string | number;
        sign_y_coord?: string | number;
      }>;
      const pts: StopSignPoint[] = [];
      for (const r of rows) {
        const street = normStreet(typeof r.on_street === "string" ? r.on_street : "");
        const pt = nyStatePlaneToWgs84(Number(r.sign_x_coord), Number(r.sign_y_coord));
        if (street && pt) pts.push({ lon: pt[0], lat: pt[1], street });
      }
      return buildStopSignGrid(pts);
    } catch {
      return buildStopSignGrid([]);
    }
  });
}
