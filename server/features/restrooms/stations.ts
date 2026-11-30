import { json, fail } from "../../../api/_lib/http";
import { openState } from "../../lib/openingHours";
import type { StationRestroomsResponse } from "./schema";

/**
 * Restrooms inside subway stations (owner, 2026-11-30: the one in Times Sq-42 St station was not on our map). The
 * MTA lists them in its monthly station amenities on data.ny.gov (6yjv-fk7g, amenity_type PUBLIC_RESTROOM; 59
 * stations in October 2026). The list has no hours; the MTA's bathrooms page gives one rule for all of them:
 * 7 a.m. to 7 p.m., closed noon to 1 p.m. for cleaning. Read on the server, at most every {@link REFRESH_MS}, keeping
 * the last good copy; one restroom per station, at the station's position. Riders' answers can say otherwise.
 */
const DATASET = "https://data.ny.gov/resource/6yjv-fk7g.json";
const REFRESH_MS = 12 * 3_600_000;
export const STATION_HOURS = "Mo-Su 07:00-12:00,13:00-19:00";
export const STATION_HOURS_TEXT = "7 AM to 7 PM, closed noon to 1 PM for cleaning (MTA)";

interface Row { station_mrn?: string; station_name?: string; lines?: string; borough?: string; latitude?: string; longitude?: string; month?: string }
export interface Station { id: string; name: string; lines: string; borough: string | null; lon: number; lat: number; month: string | null }

/** One restroom per station from the dataset's rows (a station can have several, at the same position). */
export function stationsFrom(rows: Row[]): Station[] {
  const byStation = new Map<string, Station>();
  for (const r of rows) {
    const lon = Number(r.longitude);
    const lat = Number(r.latitude);
    if (!r.station_mrn || !r.station_name || !Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    if (byStation.has(r.station_mrn)) continue;
    byStation.set(r.station_mrn, { id: `mta:${r.station_mrn}`, name: r.station_name, lines: (r.lines ?? "").trim(), borough: r.borough ?? null, lon, lat, month: r.month ? new Date(`${r.month.slice(0, 10)}T00:00:00Z`).toISOString() : null });
  }
  return [...byStation.values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function get<T>(query: string): Promise<T> {
  const token = process.env.SOCRATA_APP_TOKEN;
  const res = await fetch(`${DATASET}?${query}`, { headers: token ? { "X-App-Token": token } : {}, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`data.ny.gov ${res.status}`);
  return (await res.json()) as T;
}

let cache: { at: number; fetchedAt: string; stations: Station[] } | null = null;
let reading: Promise<void> | null = null;

async function read(now: number): Promise<void> {
  const [latest] = await get<Array<{ month?: string }>>(new URLSearchParams({ $select: "max(month) as month", $where: "amenity_type='PUBLIC_RESTROOM'" }).toString());
  if (!latest?.month) throw new Error("no month");
  const rows = await get<Row[]>(new URLSearchParams({ $where: `amenity_type='PUBLIC_RESTROOM' AND month='${latest.month.slice(0, 23)}'`, $limit: "2000" }).toString());
  const stations = stationsFrom(rows);
  if (!stations.length) throw new Error("no restrooms");
  cache = { at: now, fetchedAt: new Date(now).toISOString(), stations };
}

/** The stations with a restroom; the first read is waited for, later ones run behind the answer. */
export async function stationRestrooms(now = Date.now()): Promise<{ fetchedAt: string | null; stations: Station[] }> {
  if ((!cache || now - cache.at > REFRESH_MS) && !reading) {
    reading = read(now)
      .catch((err: unknown) => console.error(`restrooms/stations: kept the last copy (${err instanceof Error ? err.message : String(err)})`))
      .finally(() => {
        reading = null;
      });
  }
  if (!cache && reading) await reading;
  return { fetchedAt: cache?.fetchedAt ?? null, stations: cache?.stations ?? [] };
}

/** For tests. */
export function resetStations(): void {
  cache = null;
  reading = null;
}

export function toFeature(s: Station, fetchedAt: string | null, now: Date): StationRestroomsResponse["features"][number] {
  return {
    type: "Feature",
    id: s.id,
    geometry: { type: "Point", coordinates: [s.lon, s.lat] },
    properties: {
      id: s.id,
      name: `${s.name} station`,
      source: "mta",
      asOf: s.month,
      status: "Operational",
      hours: STATION_HOURS_TEXT,
      accessibility: null,
      operator: "MTA New York City Transit",
      location_type: "Subway station",
      fee: false,
      changingTable: null,
      unisex: null,
      osmId: null,
      osmUrl: null,
      filledFromOsm: [],
      fetchedAt,
      floor: null,
      lines: s.lines,
      open: openState(STATION_HOURS, { now, fetchedAt }),
    },
  };
}

/** GET /api/v1/restrooms/stations: restrooms inside subway stations, as GeoJSON in the same shape as /api/v1/restrooms. */
export async function GET(): Promise<Response> {
  try {
    const now = new Date();
    const { fetchedAt, stations } = await stationRestrooms(now.getTime());
    const body: StationRestroomsResponse = { type: "FeatureCollection", features: stations.map((s) => toFeature(s, fetchedAt, now)) };
    // Open now is read at request time, so five minutes at the edge, as /api/restrooms.
    return json(body, { maxAge: 300 });
  } catch (err) {
    return fail(err);
  }
}
