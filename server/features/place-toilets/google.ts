import { isWorkingKey, octoOrigin } from "../../../api/_lib/octo";

/**
 * Business restroom hours from Google Places (owner, 2026-11-27), for the
 * places OpenStreetMap has no hours for. One Text Search
 * per place, biased to its position, asks for the place's id, name, position
 * and opening hours. The answer is stored apart from the OpenStreetMap data
 * (core.place_toilet_google), with when it was fetched, and refreshed weekly;
 * open now is still worked out in New York time at request time
 * (server/lib/openingHours.ts) and hidden once the copy is over seven days old.
 *
 * The key is GOOGLE_PLACES_KEY: an Octo vault working key (octo_tmp_…), sent
 * through the vault proxy so this code never holds Google's key, or a plain
 * key for a local run.
 */
const SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";
const FIELDS = ["places.id", "places.displayName", "places.location", "places.regularOpeningHours", "places.currentOpeningHours", "places.containingPlaces"].join(",");
const DETAILS_URL = "https://places.googleapis.com/v1/places/";
/** A match further than this from the OpenStreetMap point is some other place. */
const MATCH_M = 150;

interface GPoint {
  day: number;
  hour: number;
  minute: number;
  date?: { year: number; month: number; day: number };
}
interface GPeriod {
  open: GPoint;
  close?: GPoint;
}
interface GHours {
  periods?: GPeriod[];
  weekdayDescriptions?: string[];
}
export interface GPlace {
  id: string;
  displayName?: { text?: string };
  location?: { latitude: number; longitude: number };
  regularOpeningHours?: GHours;
  currentOpeningHours?: GHours;
  /** The places this one is located in (a mall for a store), as ids only. */
  containingPlaces?: Array<{ id?: string; name?: string }>;
}

export interface GoogleHours {
  id: string;
  placeId: string | null;
  openingHours: string | null;
  weekdayText: string | null;
  /** Google's "located in": the name of the place it is inside, such as a mall. */
  locatedIn: string | null;
  fetchedAt: string;
}

const DAY = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const hm = (p: GPoint) => `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;

/** Open around the clock: Google's one period opening Sunday 00:00 with no close. */
const isAlwaysOpen = (h: GHours | undefined) => h?.periods?.length === 1 && !h.periods[0].close && h.periods[0].open.hour === 0 && h.periods[0].open.minute === 0;

/** "10:00-21:00"; an overnight period keeps its clock times ("22:00-02:00"), which the parser reads as running past midnight. */
function range(p: GPeriod): string | null {
  if (!p.close) return null;
  const close = p.close.hour === 0 && p.close.minute === 0 && p.close.day !== p.open.day ? "24:00" : hm(p.close);
  return `${hm(p.open)}-${close}`;
}

/** Regular hours as weekday rules: "Mo-Fr" is not grouped, one rule per day ("Mo 10:00-21:00; Tu …"), closed days "off". */
function weekdayRules(h: GHours): string[] {
  const byDay = new Map<number, string[]>();
  for (const p of h.periods ?? []) {
    const r = range(p);
    if (r) byDay.set(p.open.day, [...(byDay.get(p.open.day) ?? []), r]);
  }
  // Monday first, as people read a week.
  return [1, 2, 3, 4, 5, 6, 0].map((d) => `${DAY[d]} ${byDay.get(d)?.join(",") ?? "off"}`);
}

const dateKey = (d: { year: number; month: number; day: number }) => `${d.year} ${MONTH[d.month - 1]} ${String(d.day).padStart(2, "0")}`;

/**
 * Google's hours in OpenStreetMap syntax: one rule per weekday from the
 * regular hours, then a dated rule for each of the next days that the current
 * hours cover (holidays and special closures), which overrides the weekday
 * rule on that date. A day the current hours leave empty is closed that date.
 * Null when Google has no hours.
 */
export function googleHoursToOsm(place: Pick<GPlace, "regularOpeningHours" | "currentOpeningHours">, fetchedOn: { year: number; month: number; day: number }): string | null {
  const regular = place.regularOpeningHours;
  const current = place.currentOpeningHours;
  if (isAlwaysOpen(current ?? regular)) return "24/7";
  if (!regular?.periods?.length && !current?.periods?.length) return null;
  const rules = regular?.periods?.length ? weekdayRules(regular) : [];
  const dated = new Map<string, string[]>();
  for (const p of current?.periods ?? []) {
    const r = range(p);
    if (r && p.open.date) dated.set(dateKey(p.open.date), [...(dated.get(dateKey(p.open.date)) ?? []), r]);
  }
  if (dated.size) {
    // The six days after the fetch: Google's current hours cover them all, so one it leaves empty is closed.
    // The fetch day itself is left to the weekday rule, in case Google has already dropped a past period.
    const start = Date.UTC(fetchedOn.year, fetchedOn.month - 1, fetchedOn.day);
    for (let i = 1; i <= 6; i++) {
      const d = new Date(start + i * 86_400_000);
      const key = dateKey({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
      rules.push(`${key} ${dated.get(key)?.join(",") ?? "off"}`);
    }
    const today = dateKey(fetchedOn);
    if (dated.has(today)) rules.push(`${today} ${dated.get(today)!.join(",")}`);
  }
  return rules.length ? rules.join("; ") : null;
}

/** Letters and digits only, lower case: "Macy's" and "Macys" are the same name. */
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

function metres(a: [number, number], b: [number, number]): number {
  const rad = Math.PI / 180;
  const x = (b[0] - a[0]) * rad * Math.cos(((a[1] + b[1]) / 2) * rad);
  const y = (b[1] - a[1]) * rad;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

/** The result that is this place: within {@link MATCH_M} and with the same name (one may contain the other: "Macy's Queens Center"). */
export function matchPlace(name: string, lon: number, lat: number, results: GPlace[]): GPlace | null {
  const want = norm(name);
  if (!want) return null;
  for (const r of results) {
    const got = norm(r.displayName?.text ?? "");
    if (!got || !r.location) continue;
    if (metres([lon, lat], [r.location.longitude, r.location.latitude]) > MATCH_M) continue;
    if (got === want || got.includes(want) || want.includes(got)) return r;
  }
  return null;
}

const nyDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
function nyToday(now: Date): { year: number; month: number; day: number } {
  const [year, month, day] = nyDate.format(now).split("-").map(Number);
  return { year, month, day };
}

/** A POST with `body`, a GET without. */
type Post = (url: string, headers: Record<string, string>, body?: unknown) => Promise<unknown>;

/** Where one request goes and its headers: the vault proxy for a working key, else Google with the key. */
export function searchRequest(
  key: string,
  env: Record<string, string | undefined> = process.env,
  target = SEARCH_URL,
  fields = FIELDS,
): { url: string; headers: Record<string, string> } {
  const base = { "content-type": "application/json", "x-goog-fieldmask": fields };
  if (isWorkingKey(key)) return { url: `${octoOrigin(env)}/api/vault/proxy`, headers: { ...base, "x-goog-api-key": key, "x-octo-target": target } };
  return { url: target, headers: { ...base, "x-goog-api-key": key } };
}

/** The name of the place another is located in; one Place Details call per mall, remembered in `names`. */
async function containingName(hit: GPlace, key: string, post: Post, env: Record<string, string | undefined>, names: Map<string, string | null>): Promise<string | null> {
  const id = hit.containingPlaces?.[0]?.id;
  if (!id) return null;
  if (!names.has(id)) {
    try {
      const { url, headers } = searchRequest(key, env, `${DETAILS_URL}${encodeURIComponent(id)}`, "displayName");
      const res = (await post(url, headers)) as { displayName?: { text?: string } } | null;
      names.set(id, res?.displayName?.text ?? null);
    } catch {
      names.set(id, null);
    }
  }
  return names.get(id) ?? null;
}

/** Google's hours for one place; a row with no place id when nothing nearby matched, so it is not asked again for a week. */
export async function fetchGoogleHours(
  place: { id: string; name: string; lon: number; lat: number },
  key: string,
  post: Post,
  now = new Date(),
  env: Record<string, string | undefined> = process.env,
  names = new Map<string, string | null>(),
): Promise<GoogleHours> {
  const { url, headers } = searchRequest(key, env);
  const body = {
    textQuery: place.name,
    maxResultCount: 5,
    locationBias: { circle: { center: { latitude: place.lat, longitude: place.lon }, radius: MATCH_M } },
  };
  const res = (await post(url, headers, body)) as { places?: GPlace[] } | null;
  const hit = matchPlace(place.name, place.lon, place.lat, res?.places ?? []);
  const fetchedAt = now.toISOString();
  if (!hit) return { id: place.id, placeId: null, openingHours: null, weekdayText: null, locatedIn: null, fetchedAt };
  const lines = (hit.currentOpeningHours ?? hit.regularOpeningHours)?.weekdayDescriptions;
  return {
    id: place.id,
    placeId: hit.id,
    openingHours: googleHoursToOsm(hit, nyToday(now)),
    weekdayText: lines?.length ? lines.join("\n") : null,
    locatedIn: await containingName(hit, key, post, env, names),
    fetchedAt,
  };
}

type Query = (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;

/** Refetched once its copy is this old, so every place refreshes monthly inside Google's free tier. */
const REFRESH_DAYS = 30;

/**
 * How many Google Places lookups this run may perform without crossing the
 * monthly free-tier cap (e.g. 900/month under Google's 1,000 Enterprise free cap).
 */
export function remainingMonthlyBudget(usedThisMonth: number, monthlyCap: number, runMax: number): number {
  const used = Number.isFinite(usedThisMonth) && usedThisMonth > 0 ? Math.floor(usedThisMonth) : 0;
  const cap = Number.isFinite(monthlyCap) && monthlyCap > 0 ? Math.floor(monthlyCap) : 0;
  const max = Number.isFinite(runMax) && runMax > 0 ? Math.floor(runMax) : 0;
  return Math.max(0, Math.min(max, cap - used));
}

/**
 * The places to ask Google about: OpenStreetMap has no hours for them, and
 * Google has not been asked in {@link REFRESH_DAYS} days. Oldest first, at most `limit`.
 */
export async function placesToRefresh(query: Query, limit: number): Promise<Array<{ id: string; name: string; lon: number; lat: number }>> {
  const { rows } = await query(
    `SELECT p.id, p.name, p.lon, p.lat
     FROM core.place_toilets p LEFT JOIN core.place_toilet_google g ON g.id = p.id
     WHERE (p.opening_hours IS NULL OR btrim(p.opening_hours) = '')
       AND (g.fetched_at IS NULL OR g.fetched_at < now() - make_interval(days => $1::int))
     ORDER BY g.fetched_at NULLS FIRST, p.id
     LIMIT $2::int`,
    [REFRESH_DAYS, limit],
  );
  return (rows as Array<{ id: string; name: string; lon: number | string; lat: number | string }>).map((r) => ({ ...r, lon: Number(r.lon), lat: Number(r.lat) }));
}

/** Stores the answers, replacing older ones; places that left OpenStreetMap lose their Google row too. */
export async function saveGoogleHours(rows: GoogleHours[], query: Query): Promise<void> {
  if (rows.length) {
    await query(
      `INSERT INTO core.place_toilet_google (id, place_id, opening_hours, weekday_text, located_in, fetched_at)
       SELECT id, "placeId", "openingHours", "weekdayText", "locatedIn", "fetchedAt"::timestamptz
       FROM jsonb_to_recordset($1::jsonb) AS x(id text, "placeId" text, "openingHours" text, "weekdayText" text, "locatedIn" text, "fetchedAt" text)
       ON CONFLICT (id) DO UPDATE SET place_id = EXCLUDED.place_id, opening_hours = EXCLUDED.opening_hours,
         weekday_text = EXCLUDED.weekday_text, located_in = EXCLUDED.located_in, fetched_at = EXCLUDED.fetched_at`,
      [JSON.stringify(rows)],
    );
  }
  await query("DELETE FROM core.place_toilet_google g WHERE NOT EXISTS (SELECT 1 FROM core.place_toilets p WHERE p.id = g.id)");
}
