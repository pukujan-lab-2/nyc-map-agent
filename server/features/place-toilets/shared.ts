import { octoOrigin, octoQuery, type OctoConfig } from "../../../api/_lib/octo";
import { fail, json } from "../../../api/_lib/http";
import { openState } from "../../lib/openingHours";
import type { SharedPlacesResponse, SharedPlace } from "./schema";

/**
 * Places with a restroom from a shared scrape of Google Maps (owner, 2026-11-30): a friend's Octo workspace
 * ("scraper", table meta.business_current) that their own job keeps filling and updating. This server only reads it,
 * with its own key (OCTO_RESTROOMS_API_KEY, OCTO_RESTROOMS_WORKSPACE_ID); without them the route answers an empty list.
 *
 * - Every {@link REFRESH_MS} it asks only for rows changed since the last read, and every {@link FULL_MS} for all of
 *   them (so rows they removed go too). A failed read keeps the last good copy.
 * - Most rows say a restroom is likely only from the kind of place (a diner usually has one), so those are labelled
 *   "likely"; Google's own restroom tag makes one "confirmed". Places their scrape thinks unlikely are left out.
 * - Places we already have from OpenStreetMap (same name, a few doors apart) are left out, so nothing shows twice.
 * - Hours come as Google's weekday lines ("Monday: 10 AM–11 PM") and are turned into opening_hours; open now is
 *   worked out at request time and hidden once the row's details are over {@link STALE_DAYS} days old.
 */
const REFRESH_MS = 15 * 60_000;
const FULL_MS = 6 * 3_600_000;
const STALE_DAYS = 90;
/** A shared place this close to one of ours with the same name is the same place. */
const SAME_PLACE_M = 80;
/** New York City, roughly: the scrape has a few rows from elsewhere. */
const NYC = { south: 40.49, north: 40.92, west: -74.27, east: -73.68 };
const KEPT = new Set(["confirmed", "high", "likely"]);

export function sharedConfig(env: Record<string, string | undefined> = process.env): OctoConfig | null {
  const apiKey = env.OCTO_RESTROOMS_API_KEY;
  const workspaceId = env.OCTO_RESTROOMS_WORKSPACE_ID;
  return apiKey && workspaceId ? { apiKey, workspaceId, baseUrl: octoOrigin(env) } : null;
}

// ---- Google's weekday lines → opening_hours -----------------------------------------------------------------------

const DAY: Record<string, string> = { monday: "Mo", tuesday: "Tu", wednesday: "We", thursday: "Th", friday: "Fr", saturday: "Sa", sunday: "Su" };
const ORDER = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const TIME = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i;

function minutes(text: string, meridiem: string | undefined): number | null {
  const m = TIME.exec(text.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const mer = (m[3] ?? meridiem)?.toUpperCase();
  if (!mer || h < 1 || h > 12 || min > 59) return null;
  if (h === 12) h = 0;
  if (mer === "PM") h += 12;
  return h * 60 + min;
}
const hhmm = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;

/** "10 AM–11 PM" → "10:00-23:00"; "6–10 PM" takes the end's PM; ending at 12 AM is "24:00"; past midnight keeps its clock ("10:00-02:00"). */
function rangeOf(text: string): string | null {
  const parts = text.split(/[–-]/);
  if (parts.length !== 2) return null;
  const endMer = /(AM|PM)\s*$/i.exec(parts[1].trim())?.[1];
  const start = minutes(parts[0], endMer);
  const end = minutes(parts[1], undefined);
  if (start === null || end === null) return null;
  return `${hhmm(start)}-${end === 0 ? "24:00" : hhmm(end)}`;
}

/**
 * Google's weekday schedule as opening_hours ("Mo 10:00-23:00; Tu …; Su off"), or null when nothing usable is present.
 * Accepts either the legacy array of `"Monday: 10 AM–11 PM"` strings or a day-keyed `{ Monday: "7 AM–7 PM", … }` object.
 * "—" is a closed day, unless every day is "—", which the scrape writes when Google showed no hours at all.
 */
export function weekdayLinesToOsm(lines: unknown): string | null {
  if (!lines || typeof lines !== "object") return null;
  const entries: Array<[string, string]> = [];
  if (Array.isArray(lines)) {
    if (!lines.length) return null;
    for (const raw of lines) {
      if (typeof raw !== "string") return null;
      const line = raw.replace(/[\u202f\u2009\u00a0]/g, " ");
      const at = line.indexOf(":");
      if (at <= 0) return null;
      entries.push([line.slice(0, at), line.slice(at + 1)]);
    }
  } else {
    const rawEntries = Object.entries(lines as Record<string, unknown>);
    if (!rawEntries.length) return null;
    for (const [k, v] of rawEntries) {
      if (typeof v !== "string") return null;
      entries.push([k, v.replace(/[\u202f\u2009\u00a0]/g, " ")]);
    }
  }
  const byDay = new Map<string, string>();
  for (const [rawDay, rawVal] of entries) {
    const day = DAY[rawDay.trim().toLowerCase()];
    if (!day) return null;
    const value = rawVal.trim();
    if (value === "—" || /^closed$/i.test(value)) byDay.set(day, "off");
    else if (/^open 24 hours$/i.test(value)) byDay.set(day, "00:00-24:00");
    else {
      const ranges = value.split(/,\s*/).map(rangeOf);
      if (ranges.some((r) => r === null)) return null;
      byDay.set(day, ranges.join(","));
    }
  }
  if (byDay.size !== 7 || [...byDay.values()].every((v) => v === "off")) return null;
  return ORDER.map((d) => `${d} ${byDay.get(d)}`).join("; ");
}

// ---- Kind of place ------------------------------------------------------------------------------------------------

/** Google's category as the kinds our icons know: cafe, fast_food, bar, restaurant or shop. */
export function kindOf(category: string | null): string {
  const c = (category ?? "").toLowerCase();
  if (/coffee|caf[eé]|tea house|bakery|donut|dessert|ice cream|juice|bubble tea|patisserie/.test(c)) return "cafe";
  if (/\bbar\b|pub|brewery|lounge|wine|cocktail|beer/.test(c)) return "bar";
  if (/fast food|pizza|burger|sandwich|chicken|taco|bagel|deli|hot dog/.test(c)) return "fast_food";
  if (/restaurant|diner|bistro|grill|steak|sushi|noodle|ramen|eatery|food court|buffet|brasserie/.test(c)) return "restaurant";
  return "shop";
}

// ---- Same place as one of ours ------------------------------------------------------------------------------------

const M_PER_DEG = 111_320;
function metres(a: [number, number], b: [number, number]): number {
  const cos = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((b[0] - a[0]) * M_PER_DEG * cos, (b[1] - a[1]) * M_PER_DEG);
}
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/\b(the|nyc|new york|restaurant|cafe|bar)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");

export interface Known { name: string; lon: number; lat: number }

/** Shared places by a coarse grid cell (about 110 m), for finding one of ours among thousands quickly. */
export type SharedIndex = Map<string, Stored[]>;
const cell = (lon: number, lat: number) => `${Math.round(lon * 1000)},${Math.round(lat * 1000)}`;
export function indexShared(places: Stored[]): SharedIndex {
  const index: SharedIndex = new Map();
  for (const p of places) {
    const k = cell(p.lon, p.lat);
    index.set(k, [...(index.get(k) ?? []), p]);
  }
  return index;
}

/** The shared place that is this one of ours (same name, within {@link SAME_PLACE_M}), if any. */
export function sharedMatch(ours: Known, index: SharedIndex): Stored | null {
  const lonC = Math.round(ours.lon * 1000);
  const latC = Math.round(ours.lat * 1000);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (const p of index.get(`${lonC + dx},${latC + dy}`) ?? []) if (isKnown(p, [ours])) return p;
    }
  }
  return null;
}

/** True when one of ours with the same name (or one name inside the other) is within {@link SAME_PLACE_M}. */
export function isKnown(p: { name: string; lon: number; lat: number }, known: Known[]): boolean {
  const n = norm(p.name);
  if (!n) return false;
  return known.some((k) => {
    if (Math.abs(k.lat - p.lat) > 0.001 || metres([k.lon, k.lat], [p.lon, p.lat]) > SAME_PLACE_M) return false;
    const m = norm(k.name);
    return !!m && (m === n || (m.length >= 4 && n.includes(m)) || (n.length >= 4 && m.includes(n)));
  });
}

// ---- Reading their table ------------------------------------------------------------------------------------------

interface Row {
  natural_key: string;
  name: string;
  category: string | null;
  address: string | null;
  latitude: number | string;
  longitude: number | string;
  hours: unknown;
  amenities: unknown;
  restroom_confidence: string | null;
  restroom_basis?: string | null;
  detailed_at: string | Date | null;
  hours_observed_at?: string | Date | null;
  permanently_closed?: boolean | null;
  changed_at: string | Date;
}

export interface Stored {
  id: string;
  name: string;
  kind: string;
  category: string | null;
  address: string | null;
  lon: number;
  lat: number;
  restroom: "confirmed" | "likely";
  openingHours: string | null;
  detailedAt: string | null;
}

const iso = (v: string | Date | null | undefined): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v).replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const latestIso = (...vals: Array<string | Date | null | undefined>): string | null => {
  let best: string | null = null;
  let bestMs = -Infinity;
  for (const v of vals) {
    const s = iso(v);
    if (!s) continue;
    const ms = Date.parse(s);
    if (ms > bestMs) { best = s; bestMs = ms; }
  }
  return best;
};
const parsed = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};
const hasRawHours = (h: unknown): boolean =>
  Array.isArray(h) ? h.length > 0 : Boolean(h && typeof h === "object" && Object.keys(h).length > 0);

/**
 * Read-time filter for what surfaces in the restroom finder. All raw business
 * rows stay untouched in the shared database for future store opt-in and
 * partner discovery.
 */
const EXCLUDED_SHARED_CATEGORY = new RegExp(
  "\\b(" +
    "gym|fitness|pilates|yoga|personal\\s+trainer|martial\\s+arts|swimming\\s+school|gymnastics|boxing|rock\\s+climbing|" +
    "wellness\\s+center|health\\s+spa|spa|basketball\\s+club|bowling\\s+club|social\\s+club|adult\\s+entertainment|" +
    "coworking|corporate\\s+office|office\\s+space|real\\s+estate|apartment\\s+rental|assisted\\s+living|guest\\s+house|motel|makerspace|business\\s+park|" +
    "medical\\s+clinic|physical\\s+therapy|chiropractor|medical\\s+laboratory|" +
    "church|synagogue|mosque|wedding\\s+venue|banquet\\s+hall|conference\\s+center|caterer|mobile\\s+caterer|non-profit\\s+organization|arts\\s+organization|" +
    "university\\s+library|law\\s+library|" +
    "delivery|" +
    "discount\\s+store|butcher|liquor\\s+store|cannabis|clothing\\s+store|vintage\\s+clothing|shoe\\s+store|sportswear\\s+store|" +
    "fashion\\s+accessories|boutique|gift\\s+shop|comic\\s+book\\s+store|record\\s+store|toy\\s+store|game\\s+store|" +
    "natural\\s+goods|organic\\s+food\\s+store|army\\s*&\\s*navy|art\\s+dealer|book\\s+store" +
    ")\\b|^store$|^deli$",
  "i",
);
const EXCLUDED_SHARED_NAME =
  /^aldi(?:\s|$)|\b(99\s*[¢c]|dollar\s+and\s+up|dollar\s+tree|dollar\s+general|family\s+dollar|1br|2br|3br|one-bedroom|two-bedroom|7-bed|airbnb)\b/i;

function isExcludedSharedPlace(r: Row, tagged: boolean): boolean {
  const name = r.name.trim();
  const category = (r.category ?? "").trim();
  if (EXCLUDED_SHARED_NAME.test(name)) return true;
  if (category && EXCLUDED_SHARED_CATEGORY.test(category)) return true;
  if (!tagged && r.restroom_confidence !== "confirmed") {
    if (/\b(grocery|supermarket|bodega|convenience\s+store|mini\s*mart)\b/i.test(category)) return true;
    if (/\b(bodega|mini\s*mart|deli\s*&?\s*grocery)\b/i.test(name)) return true;
  }
  return false;
}

/** One row as we keep it, or null when closed permanently, outside the city, or their scrape thinks a restroom unlikely. */
export function storedFrom(r: Row): Stored | null {
  if (r.permanently_closed) return null;
  const lat = Number(r.latitude);
  const lon = Number(r.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < NYC.south || lat > NYC.north || lon < NYC.west || lon > NYC.east) return null;
  if (!r.name || !KEPT.has(r.restroom_confidence ?? "")) return null;
  const amenities = parsed(r.amenities);
  const tagged = Array.isArray(amenities) && amenities.some((a) => typeof a === "string" && /restroom|toilet/i.test(a));
  // "A public restroom is nearby" says nothing about this place's own (owner, 2026-11-30: Fuji Foods by the library).
  if (!tagged && /^nyc_public_restroom_nearby/i.test(r.restroom_basis ?? "")) return null;
  if (isExcludedSharedPlace(r, tagged)) return null;
  return {
    id: `shared:${r.natural_key}`.slice(0, 160),
    name: r.name,
    kind: kindOf(r.category),
    category: r.category,
    address: r.address,
    lon,
    lat,
    restroom: r.restroom_confidence === "confirmed" || tagged ? "confirmed" : "likely",
    openingHours: weekdayLinesToOsm(parsed(r.hours)),
    detailedAt: latestIso(r.detailed_at, r.hours_observed_at),
  };
}

const COLUMNS = `natural_key, name, category, address, latitude, longitude, hours, amenities, restroom_confidence, restroom_basis, detailed_at, hours_observed_at, permanently_closed,
  greatest(last_seen_at, coalesce(detailed_at, last_seen_at), coalesce(hours_observed_at, last_seen_at), coalesce(restroom_checked_at, last_seen_at)) AS changed_at`;

interface Cache {
  places: Map<string, Stored>;
  since: string | null;
  readAt: number;
  fullAt: number;
  /** When the last read was started, so a failing workspace is retried every {@link RETRY_MS}, not on every request. */
  triedAt: number;
  reading: Promise<void> | null;
}
const RETRY_MS = 60_000;
const cache: Cache = { places: new Map(), since: null, readAt: 0, fullAt: 0, triedAt: 0, reading: null };

/** Reads what changed (or everything, every {@link FULL_MS}) into the cache; a failure leaves the cache as it was. */
async function read(config: OctoConfig, now: number): Promise<void> {
  const full = !cache.since || now - cache.fullAt > FULL_MS;
  const { rows } = await octoQuery<Row>(
    full
      ? `SELECT ${COLUMNS} FROM meta.business_current ORDER BY natural_key`
      : `SELECT ${COLUMNS} FROM meta.business_current
         WHERE greatest(last_seen_at, coalesce(detailed_at, last_seen_at), coalesce(hours_observed_at, last_seen_at), coalesce(restroom_checked_at, last_seen_at)) > $1::timestamptz`,
    full ? [] : [cache.since],
    { config, rowLimit: 60_000 },
  );
  const places = full ? new Map<string, Stored>() : new Map(cache.places);
  let since = full ? null : cache.since;
  let rawWithHours = 0;
  let storedWithHours = 0;
  for (const r of rows) {
    const s = storedFrom(r);
    const key = `shared:${r.natural_key}`.slice(0, 160);
    if (s) {
      places.set(key, s);
      if (hasRawHours(parsed(r.hours))) rawWithHours++;
      if (s.openingHours) storedWithHours++;
    } else {
      places.delete(key);
    }
    const at = iso(r.changed_at);
    if (at && (!since || at > since)) since = at;
  }
  if (full && rawWithHours > 0 && storedWithHours === 0) {
    console.warn(`place-toilets/shared: ${rawWithHours} kept rows carried raw hours but 0 parsed; upstream hours schema may have changed`);
  }
  cache.places = places;
  cache.since = since;
  cache.readAt = now;
  if (full) cache.fullAt = now;
}

/** The shared places, read again when the copy is over {@link REFRESH_MS} old. The first read is waited for; later ones run behind the answer. */
export async function sharedPlaces(config: OctoConfig, now = Date.now()): Promise<Stored[]> {
  const due = cache.readAt ? now - cache.readAt > REFRESH_MS : true;
  if (due && (!cache.triedAt || now - cache.triedAt >= RETRY_MS) && !cache.reading) {
    cache.triedAt = now;
    cache.reading = read(config, now)
      .catch((err: unknown) => console.error(`place-toilets/shared: kept the last copy (${err instanceof Error ? err.message : String(err)})`))
      .finally(() => {
        cache.reading = null;
      });
  }
  if (!cache.readAt && cache.reading) await cache.reading;
  return [...cache.places.values()];
}

/**
 * Reads the shared places now and every {@link REFRESH_MS} after, so the copy is fresh before anyone asks and the
 * first request after a deploy does not wait (owner, 2026-11-30: "why on request only?"). Off without the key.
 * Returns a stop function. Started once, by the server (server/node.ts).
 */
export function startSharedRefresh(env: Record<string, string | undefined> = process.env): () => void {
  const config = sharedConfig(env);
  if (!config) return () => {};
  const tick = () => void sharedPlaces(config, Date.now()).catch(() => {});
  tick();
  // Looks every minute; sharedPlaces reads only once the copy is over REFRESH_MS old.
  const id = setInterval(tick, 60_000);
  id.unref?.();
  return () => clearInterval(id);
}

/** For tests. */
export function resetSharedCache(): void {
  Object.assign(cache, { places: new Map(), since: null, readAt: 0, fullAt: 0, triedAt: 0, reading: null });
}

// ---- Ours, to leave out -------------------------------------------------------------------------------------------

let ours: { at: number; list: Known[] } | null = null;
async function ourPlaces(now: number): Promise<Known[]> {
  if (ours && now - ours.at < REFRESH_MS) return ours.list;
  try {
    const { rows } = await octoQuery<{ name: string; lon: number | string; lat: number | string }>("SELECT name, lon, lat FROM core.place_toilets", [], { rowLimit: 10_000 });
    ours = { at: now, list: rows.map((r) => ({ name: String(r.name ?? ""), lon: Number(r.lon), lat: Number(r.lat) })) };
  } catch (err) {
    console.error(`place-toilets/shared: our places unavailable, nothing left out (${err instanceof Error ? err.message : String(err)})`);
    if (!ours) return [];
  }
  return ours.list;
}

export function toFeature(s: Stored, now: Date): SharedPlacesResponse["features"][number] {
  const open = s.openingHours ? openState(s.openingHours, { now, fetchedAt: s.detailedAt, staleDays: STALE_DAYS }) : null;
  const properties: SharedPlace = {
    id: s.id,
    name: s.name,
    kind: s.kind,
    category: s.category,
    access: "customers",
    restroom: s.restroom,
    source: "shared",
    address: s.address,
    openingHours: s.openingHours,
    checkedAt: s.detailedAt,
    ...(open ? { open } : {}),
  };
  return { type: "Feature", id: s.id, geometry: { type: "Point", coordinates: [s.lon, s.lat] }, properties };
}

/** GET /api/v1/place-toilets/shared: the shared places we do not already have, as GeoJSON, city-wide. */
export async function GET(): Promise<Response> {
  try {
    const config = sharedConfig();
    const now = new Date();
    if (!config) return json({ type: "FeatureCollection", features: [] } satisfies SharedPlacesResponse, { maxAge: 300, browserMaxAge: 300 });
    const [shared, known] = await Promise.all([sharedPlaces(config, now.getTime()), ourPlaces(now.getTime())]);
    const body: SharedPlacesResponse = { type: "FeatureCollection", features: shared.filter((s) => !isKnown(s, known)).map((s) => toFeature(s, now)) };
    // Open now is worked out here, so five minutes at most anywhere (docs/PDD.md "Restroom list order", rule 6).
    return json(body, { maxAge: 300, browserMaxAge: 300 });
  } catch (err) {
    return fail(err);
  }
}
