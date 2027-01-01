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
  /** Walking minutes from the rider (routed when the router answers, else estimated). Zero when right next to you. */
  minutes: number;
  /** Straight-line metres from the rider, used to keep a spot right beside you ahead of farther 1-minute spots. */
  distanceM?: number;
  /** Google's place id for a business the ingest matched, for its photo and its own Google Maps page. */
  googlePlaceId?: string | null;
  /** From the shared scrape, where only the kind of place suggests a restroom: nobody has confirmed one yet. */
  likely?: boolean;
  /** Gyms and fitness studios: kept in the list, labelled "may be members only". */
  membersOnly?: boolean;
  /** Its floor and landmark, when OpenStreetMap (or Google's located-in) says; absent or null when unknown. */
  floor?: RestroomFloor | null;
}

export const FREE_EXTRA_MIN = 5;
/** Within this many straight-line metres the rider is right next to or on top of the restroom. */
export const RIGHT_HERE_M = 30;
/** True when a restroom is right next to or under the rider's feet. */
export const isRightHere = (o: Pick<RestroomOption, "minutes" | "distanceM">) =>
  o.minutes === 0 || (o.distanceM !== undefined && o.distanceM <= RIGHT_HERE_M);
/** Short walk-time label for list rows and detail cards. */
export const formatWalkTime = (o: Pick<RestroomOption, "minutes" | "distanceM">) =>
  isRightHere(o) ? "Right here" : `${o.minutes} min`;

/** Free means a public restroom that does not charge. */
export const isFree = (o: RestroomOption) => !o.business && o.fee !== true;

/** What riders said lately, as /api/v1/restroom-answers summarises it (only what ordering reads). */
export interface RankAnswer { confirmedAt: string | null; warn: boolean }

/*
 * The order of the restroom list, as docs/PDD.md "Restroom list order" specifies it (owner, Elmhurst, 2026-11-30:
 * a 16-minute station came before a 1-minute playground). The list does what its heading says: open now first, then
 * unknown hours, then places riders lately reported, then closed; within each, nearest first. Nothing jumps a nearer
 * place: kind and riders' confirmations only break ties of the same whole minute.
 */

/** Several riders lately could not use it, or found no restroom. */
const reported = (a?: RankAnswer) => a?.warn === true;

const TIER = { open: 0, unknown: 1, reported: 2, closed: 3 } as const;
const tier = (o: RestroomOption, a?: RankAnswer) => TIER[o.open.status === "closed" ? "closed" : reported(a) ? "reported" : o.open.status];

/** On a tie: a free public restroom, then a business, then a guess. */
const kindRank = (o: RestroomOption) => (o.likely ? 2 : isFree(o) ? 0 : 1);
/** A rider confirmed it in the last 30 days (and it is not reported since). */
const CONFIRMED_MS = 30 * 86_400_000;
const confirmed = (a?: RankAnswer) => {
  const at = a?.confirmedAt ? Date.parse(a.confirmedAt) : NaN;
  return Number.isFinite(at) && Date.now() - at <= CONFIRMED_MS && !reported(a) ? 0 : 1;
};

/** Minutes as the row shows them: a whole minute. Two places in the same whole minute are a tie. */
const wholeMinutes = (o: RestroomOption) => Math.round(o.minutes);

/** Nearest first; right-here spots order by exact distance before kind or name, else ties break by kind, rider-confirmed, distance, then name. */
const nearest = (answers: Record<string, RankAnswer>) => (a: RestroomOption, b: RestroomOption) => {
  const minDiff = wholeMinutes(a) - wholeMinutes(b);
  if (minDiff !== 0) return minDiff;
  const hasDist = a.distanceM !== undefined && b.distanceM !== undefined;
  if (wholeMinutes(a) === 0 && hasDist && a.distanceM !== b.distanceM) return a.distanceM! - b.distanceM!;
  return (
    kindRank(a) - kindRank(b) ||
    confirmed(answers[a.id]) - confirmed(answers[b.id]) ||
    (hasDist ? a.distanceM! - b.distanceM! : 0) ||
    a.name.localeCompare(b.name)
  );
};

export function pickRestroom(options: RestroomOption[], answers: Record<string, RankAnswer> = {}): { closest: RestroomOption | null; free: RestroomOption | null } {
  const open = options.filter((o) => o.open.status === "open" && !reported(answers[o.id])).sort(nearest(answers));
  const closest = open[0] ?? null;
  if (!closest?.business) return { closest, free: null };
  const free = open.find((o) => isFree(o) && o.minutes - closest.minutes <= FREE_EXTRA_MIN) ?? null;
  return { closest, free };
}

/** Closed restrooms cannot be picked; open and unknown ones can. */
export const pickable = (o: RestroomOption) => o.open.status !== "closed";

/** The full list: open, then unknown, then reported, then closed; each nearest first. */
export function listOrder(options: RestroomOption[], answers: Record<string, RankAnswer> = {}): RestroomOption[] {
  const by = nearest(answers);
  return [...options].sort((a, b) => tier(a, answers[a.id]) - tier(b, answers[b.id]) || by(a, b));
}

/** How many restrooms the list holds, and how many of them may be guesses. */
export const SHOWN = 20;
export const MAX_GUESSES = 8;

/** The places listed: the nearest {@link SHOWN}, with at most the nearest {@link MAX_GUESSES} guesses among them. */
export function chooseShown(options: RestroomOption[]): RestroomOption[] {
  const out: RestroomOption[] = [];
  let guesses = 0;
  for (const o of [...options].sort(nearest({}))) {
    if (out.length >= SHOWN) break;
    if (o.likely) {
      if (guesses >= MAX_GUESSES) continue;
      guesses += 1;
    }
    out.push(o);
  }
  return out;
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

/** True for gym and fitness studio categories that stay listed with a "may be members only" note. */
export const isMembersOnlyCategory = (category: string | null | undefined): boolean =>
  Boolean(category && /\b(gym|fitness|pilates|yoga|personal\s+trainer|martial\s+arts|swimming\s+school|gymnastics|boxing|rock\s+climbing)\b/i.test(category));

/**
 * "Public · free", "Public · fee", "Has a restroom · may be customers only", "Likely has a restroom"
 * (and "may be members only" for gyms/fitness studios).
 */
export function accessLine(o: RestroomOption): string {
  if (o.membersOnly) return o.likely ? "Likely has a restroom · may be members only" : "Has a restroom · may be members only";
  if (o.likely) return "Likely has a restroom";
  if (o.business) return "Has a restroom · may be customers only";
  return o.fee === true ? "Public · fee" : "Public · free";
}

/**
 * The hours line on a list row: "Open now · until 7 PM", "Closed · opens 8 AM",
 * "Hours unclear", "Hours may have changed", or "Hours unknown · Check Google"
 * when no hours are saved so unverified spots never look open (owner, 2026-12-25).
 */
export function rowHoursLine(o: Pick<RestroomOption, "open">, now: Date): string | null {
  if (o.open.status === "unknown" && o.open.reason === "missing") return "Hours unknown · Check Google";
  return hoursLabel(o.open, now);
}
