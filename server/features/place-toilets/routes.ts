import { octoQuery } from "../../../api/_lib/octo";
import { fail, json } from "../../../api/_lib/http";
import type { Floor } from "../../lib/indoorFloor";
import { openState } from "../../lib/openingHours";
import type { PlaceToiletsResponse } from "./schema";
import { indexShared, sharedConfig, sharedMatch, sharedPlaces, type SharedIndex } from "./shared";

/**
 * GET /api/v1/place-toilets: restaurants, cafés, bars and shops with a toilet
 * (OpenStreetMap, refreshed nightly into core.place_toilets) as GeoJSON.
 * City-wide; about a thousand points, so the client filters by zoom. Each
 * place says whether it is open now, read in New York time at request time,
 * so the response is cached for five minutes only.
 *
 * Hours come from OpenStreetMap when it has them; otherwise from Google
 * Places (core.place_toilet_google, refreshed monthly), which counts as stale
 * after {@link GOOGLE_STALE_DAYS} days so an old copy never says open now.
 */
const GOOGLE_STALE_DAYS = 90;

interface Row {
  id: string;
  name: string;
  kind: string;
  access: "anyone" | "customers";
  access_tagged: boolean;
  wheelchair: boolean | null;
  changing_table: boolean | null;
  fee: boolean | null;
  lon: number;
  lat: number;
  url: string;
  opening_hours: string | null;
  phone: string | null;
  website: string | null;
  address: string | null;
  brand_wikidata: string | null;
  check_date: string | null;
  refreshed_at: string | Date | null;
  google_place_id: string | null;
  google_hours: string | null;
  google_text: string | null;
  google_fetched_at: string | Date | null;
  google_located_in: string | null;
  floor: Floor | string | null;
}

/**
 * OpenStreetMap's floor for the place; where OpenStreetMap does not say what
 * it is inside, Google's "located in" (a mall) fills that one field.
 */
export function placeFloor(r: Pick<Row, "floor" | "google_located_in">): Floor | null {
  let osm: Floor | null = null;
  if (r.floor && typeof r.floor === "object") osm = r.floor;
  else if (typeof r.floor === "string") {
    try {
      osm = JSON.parse(r.floor) as Floor;
    } catch {
      osm = null;
    }
  }
  const google = r.google_located_in?.trim() || null;
  if (osm) return osm.inside || !google ? osm : { ...osm, inside: google };
  return google ? { level: null, label: null, inside: google, near: null, building: null } : null;
}

const iso = (v: string | Date | null): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/**
 * Open now from Google's hours as the shared scrape read them this week, else OpenStreetMap's, else our own Google
 * copy, and which one it was. Google's come first because businesses keep them up to date (owner, 2026-11-29:
 * OpenStreetMap said Brooklyn Diner was open until 11 PM on a Sunday night; Google said closed).
 */
export function placeOpen(r: Pick<Row, "opening_hours" | "refreshed_at" | "google_hours" | "google_fetched_at">, now: Date, shared?: { openingHours: string | null; detailedAt: string | null } | null) {
  if (shared?.openingHours && shared.detailedAt && now.getTime() - Date.parse(shared.detailedAt) <= GOOGLE_STALE_DAYS * 86_400_000) {
    return { hoursSource: "google" as const, open: openState(shared.openingHours, { now, fetchedAt: shared.detailedAt, staleDays: GOOGLE_STALE_DAYS }) };
  }
  const osm = r.opening_hours?.trim() ? r.opening_hours : null;
  if (osm) return { hoursSource: "openstreetmap" as const, open: openState(osm, { now, fetchedAt: iso(r.refreshed_at) }) };
  const google = iso(r.google_fetched_at);
  if (r.google_hours && google) return { hoursSource: "google" as const, open: openState(r.google_hours, { now, fetchedAt: google, staleDays: GOOGLE_STALE_DAYS }) };
  return { hoursSource: null, open: openState(null, { now, fetchedAt: iso(r.refreshed_at) }) };
}

export async function GET(): Promise<Response> {
  try {
    const { rows } = await octoQuery<Row>(
      `SELECT p.id, p.name, p.kind, p.access, p.access_tagged, p.wheelchair, p.changing_table, p.fee, p.lon, p.lat, p.url,
              p.opening_hours, p.phone, p.website, p.address, p.brand_wikidata, p.check_date, p.refreshed_at, p.floor,
              g.place_id AS google_place_id, g.opening_hours AS google_hours, g.weekday_text AS google_text, g.fetched_at AS google_fetched_at,
              g.located_in AS google_located_in
       FROM core.place_toilets p LEFT JOIN core.place_toilet_google g ON g.id = p.id
       ORDER BY p.id`,
      [],
      { rowLimit: 10000 },
    );
    const now = new Date();
    // The shared scrape's Google hours, when it is set up and has read the place this week. Never waits long.
    const config = sharedConfig();
    let index: SharedIndex | null = null;
    if (config) {
      try {
        index = indexShared(await sharedPlaces(config, now.getTime()));
      } catch {
        index = null;
      }
    }
    const body: PlaceToiletsResponse = {
      type: "FeatureCollection",
      features: rows.map((r) => {
        const fetchedAt = iso(r.refreshed_at);
        const googleAt = iso(r.google_fetched_at);
        const match = index ? sharedMatch({ name: r.name, lon: Number(r.lon), lat: Number(r.lat) }, index) : null;
        const { hoursSource, open } = placeOpen(r, now, match);
        return {
          type: "Feature" as const,
          id: r.id,
          geometry: { type: "Point" as const, coordinates: [Number(r.lon), Number(r.lat)] as [number, number] },
          properties: {
            id: r.id,
            name: r.name,
            kind: r.kind,
            access: r.access,
            accessTagged: r.access_tagged,
            wheelchair: r.wheelchair,
            changingTable: r.changing_table,
            fee: r.fee,
            source: "openstreetmap" as const,
            url: r.url,
            openingHours: r.opening_hours ?? null,
            phone: r.phone ?? null,
            website: r.website ?? null,
            address: r.address ?? null,
            brandWikidata: r.brand_wikidata ?? null,
            checkDate: r.check_date ?? null,
            fetchedAt,
            hoursSource,
            google: googleAt && r.google_place_id ? { placeId: r.google_place_id, hours: r.google_text ?? null, fetchedAt: googleAt } : null,
            floor: placeFloor(r),
            open,
          },
        };
      }),
    };
    return json(body, { maxAge: 300, browserMaxAge: 300 });
  } catch (err) {
    return fail(err);
  }
}
