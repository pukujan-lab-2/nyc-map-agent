import type { BusinessKind } from "@/lib/map/restroomIcons";
import { hoursLabel, type OpenState } from "@/lib/openHours";
import type { RestroomFloor } from "@/lib/restroomFloor";

/**
 * The restroom pick (#249): the closest open restroom by walking time, public
 * or business. When that one is a business, the closest public restroom is
 * offered too, but only when it is open and at most {@link FREE_EXTRA_MIN}
 * minutes further. The app says where and when; the rider chooses.
 */
export interface RestroomOption {
  id: string;
  name: string;
  /** A restaurant, café, bar or shop: its restroom may be for customers only. */
  business: boolean;
  kind: BusinessKind | "public";
  brandWikidata: string | null;
  lon: number;
  lat: number;
  open: OpenState;
  /** The hours as the source wrote them, for the full card. */
  hours: string | null;
  fee: boolean | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  /** Walking minutes from the rider (routed when the router answers, else estimated). */
  minutes: number;
  /** Google's place id for a business the ingest matched, for its photo and its own Google Maps page. */
  googlePlaceId?: string | null;
  /** From the shared scrape, where only the kind of place suggests a restroom: nobody has confirmed one yet. */
  likely?: boolean;
  /** Its floor and landmark, when OpenStreetMap (or Google's located-in) says; absent or null when unknown. */
  floor?: RestroomFloor | null;
}

export const FREE_EXTRA_MIN = 5;

const byMinutes = (a: RestroomOption, b: RestroomOption) => a.minutes - b.minutes || a.name.localeCompare(b.name);

/** Free means a public restroom that does not charge. */
export const isFree = (o: RestroomOption) => !o.business && o.fee !== true;

/** What riders said lately, as /api/v1/restroom-answers summarises it (only what ranking reads). */
export interface RankAnswer { confirmedAt: string | null; warn: boolean }

/** A guess (only the kind of place suggests a restroom) counts as this many minutes further. */
export const GUESS_EXTRA_MIN = 3;
/** A free public restroom counts as this many minutes nearer. */
export const FREE_BONUS_MIN = 3;
/** A restroom a rider confirmed in the last month counts as this many minutes nearer. */
export const CONFIRMED_BONUS_MIN = 2;

/**
 * The minutes a restroom ranks by (owner, 2026-11-30: "how does it rank the best choices?"): its walk, plus
 * {@link GUESS_EXTRA_MIN} for a guess, minus {@link FREE_BONUS_MIN} for a free public one and
 * {@link CONFIRMED_BONUS_MIN} for one riders confirmed lately. So a free or confirmed one a few minutes further
 * comes before a guess next door.
 */
export function rankMinutes(o: Pick<RestroomOption, "minutes" | "likely" | "business" | "fee">, a?: RankAnswer): number {
  let m = o.minutes;
  if (o.likely) m += GUESS_EXTRA_MIN;
  if (!o.business && o.fee !== true) m -= FREE_BONUS_MIN;
  if (a?.confirmedAt && !a.warn) m -= CONFIRMED_BONUS_MIN;
  return m;
}

/** Several riders lately could not use it, or found no restroom: it goes below the unknowns, above the closed. */
const reported = (a?: RankAnswer) => a?.warn === true;

export function pickRestroom(options: RestroomOption[], answers: Record<string, RankAnswer> = {}): { closest: RestroomOption | null; free: RestroomOption | null } {
  const open = options.filter((o) => o.open.status === "open" && !reported(answers[o.id])).sort(byMinutes);
  const closest = open[0] ?? null;
  if (!closest?.business) return { closest, free: null };
  const free = open.find((o) => isFree(o) && o.minutes - closest.minutes <= FREE_EXTRA_MIN) ?? null;
  return { closest, free };
}

/** Closed restrooms cannot be picked; open and unknown ones can. */
export const pickable = (o: RestroomOption) => o.open.status !== "closed";

const RANK = { open: 0, unknown: 1, reported: 2, closed: 3 } as const;
const tier = (o: RestroomOption, a?: RankAnswer) => RANK[o.open.status === "closed" ? "closed" : reported(a) ? "reported" : o.open.status];

/**
 * The full list: open ones first, then unknown, then ones riders lately said they could not use, then closed; each
 * by {@link rankMinutes}.
 */
export function listOrder(options: RestroomOption[], answers: Record<string, RankAnswer> = {}): RestroomOption[] {
  return [...options].sort((a, b) => tier(a, answers[a.id]) - tier(b, answers[b.id]) || rankMinutes(a, answers[a.id]) - rankMinutes(b, answers[b.id]) || byMinutes(a, b));
}

/**
 * The line above the list when nothing nearby is known to be open. Unknown
 * hours are not closed hours: "Nothing nearby is open now" only when every
 * nearby restroom is known to be closed. Null when one is open.
 */
export function pickHeading(options: RestroomOption[]): string | null {
  if (!options.length || options.some((o) => o.open.status === "open")) return null;
  const closed = options.filter((o) => o.open.status === "closed").length;
  if (closed === options.length) return "Nothing nearby is open now";
  if (closed === 0) return "No hours for the nearest ones";
  return "None nearby is known to be open";
}

/** A city walk is about 1.3 times the straight line, at 1.3 m/s. */
export function estimateMinutes(straightMetres: number): number {
  return Math.max(1, Math.round((straightMetres * 1.3) / 1.3 / 60));
}

/** "Public · free", "Public · fee", "May be customers only", "Likely has a restroom". */
export function accessLine(o: RestroomOption): string {
  if (o.likely) return "Likely has a restroom";
  if (o.business) return "May be customers only";
  return o.fee === true ? "Public · fee" : "Public · free";
}

/**
 * The hours line on a list row: "Open now · until 7 PM", "Closed · opens 8 AM",
 * "Hours unclear", "Hours may have changed", or nothing when no hours are listed at all, which the
 * heading already says once for the whole list (owner, 2026-11-29).
 */
export function rowHoursLine(o: Pick<RestroomOption, "open">, now: Date): string | null {
  if (o.open.status === "unknown" && o.open.reason === "missing") return null;
  return hoursLabel(o.open, now);
}
