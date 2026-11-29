/**
 * Where an elevator outage's street places are, so the walk's map can cross out the broken elevator and walk the
 * rider to the one to use (owner, 2026-11-29: "it only says it and shows no animation on the map"). Our entrance
 * data (data.ny.gov i9wp-a4ja) leaves out many elevators (42 St-Port Authority has none), so the places come from
 * the MTA's own words instead: a corner ("8th Ave & 44 St entrance (SW corner)") or a block ("8th Ave between 41st
 * St & 42nd St"), found in the city's street corner table near the station. Pure but for the corner lookup server/app.ts hands in.
 */
import { existsSync, readFileSync } from "node:fs";
import { parseCorner } from "../../../src/lib/transit/equipment";

type Pos = [number, number];
/** The city's street corner lookup (server/features/agent/corner.ts), handed in by server/app.ts. */
export type CornerFinder = (corner: { a: string; b: string; borough: string }) => { at: Pos } | null;
let findCorner: CornerFinder | null = null;
/** Hand in the corner lookup; until then nothing is placed (features don't import each other). */
export function setCornerFinder(find: CornerFinder | null): void { findCorner = find; seen.clear(); }
type Row = Record<string, string>;

/** A street elevator that still works at the outage's station: what the MTA calls it, and where it is. */
export interface StreetWay { id: string; serving: string; place: string; at?: Pos }

export interface OutagePlaces {
  /** The broken elevator's street end, for a street elevator. */
  at?: Pos;
  /** Each street elevator above an inside one (`SlimOutage.above`), by id. */
  aboveAt?: Record<string, Pos>;
  /** The station's other street elevators that are not out. */
  ways?: StreetWay[];
}

const M_PER_DEG = 111_320;
const metres = (a: Pos, b: Pos) => Math.hypot((b[0] - a[0]) * M_PER_DEG * Math.cos((a[1] * Math.PI) / 180), (b[1] - a[1]) * M_PER_DEG);
/** Manhattan's grid runs 29° east of true north; its "NE corner" is uptown and east by the grid. */
const GRID: Record<string, number> = { "1": 29 };
const CENTRE: Record<string, number> = { NE: 45, SE: 135, SW: 225, NW: 315 };
/** The MTA's "8th Ave", "41st St" as the corner table spells streets. */
const street = (s: string) => s.replace(/\b(\d+)(?:st|nd|rd|th)\b/gi, "$1").replace(/\bentrance\b/i, "").replace(/^\s*(?:the\s+)?(?:street|sidewalk)\s*/i, "").trim();
/** Other names the corner table may use for a street: 6 Av is Avenue of the Americas. */
const aliases = (s: string) => (/^6\s*(?:th\s*)?Av(?:e|enue)?$/i.test(s.trim()) ? [s, "Avenue of the Americas"] : [s]);

/** Where two streets meet, in the borough nearest the station; null beyond 600 m. */
function crossing(a: string, b: string, near: Pos): { at: Pos; borough: string } | null {
  let best: { at: Pos; borough: string; d: number } | null = null;
  for (const x of aliases(street(a))) for (const y of aliases(street(b))) for (const borough of ["1", "2", "3", "4", "5"]) {
    const c = findCorner?.({ a: x, b: y, borough }) ?? null;
    const d = c ? metres(c.at, near) : Infinity;
    if (c && d < 600 && (!best || d < best.d)) best = { at: c.at, borough, d };
  }
  return best;
}

/** "Street (SE corner of Jerome Av and E Mosholu Pkwy North)", "SW corner of 8 Av & 44 St": streets and corner. */
function cornerOf(text: string): { streets: string[]; corner: string } | null {
  const c = parseCorner(text);
  if (c && c.streets.length >= 2) return c;
  const m = /\b(NE|NW|SE|SW|northeast|northwest|southeast|southwest)\s+corner\s+of\s+(.+?)\s+(?:&|and)\s+(.+?)(?:\)|,|\.|\s+(?:to|for|providing)\b|$)/i.exec(text);
  if (!m) return null;
  const word: Record<string, string> = { northeast: "NE", northwest: "NW", southeast: "SE", southwest: "SW" };
  return { streets: [m[2].trim(), m[3].trim()], corner: word[m[1].toLowerCase()] ?? m[1].toUpperCase() };
}

/** A few metres from the crossing toward the corner the MTA names, so two corners' elevators stand apart. */
function toward(at: Pos, corner: string, borough: string): Pos {
  const deg = ((CENTRE[corner] ?? 0) + (GRID[borough] ?? 0)) * (Math.PI / 180);
  const m = 14;
  return [Number((at[0] + (Math.sin(deg) * m) / (M_PER_DEG * Math.cos((at[1] * Math.PI) / 180))).toFixed(5)), Number((at[1] + (Math.cos(deg) * m) / M_PER_DEG).toFixed(5))];
}

/** Places already found: the same outages come back on every live refresh. */
const seen = new Map<string, Pos | null>();

/** A street end in the MTA's words, placed: "X & Y (SW corner)" at that corner, "X between A & B" mid-block. */
export function placeOf(text: string, near: Pos): Pos | null {
  const key = `${text}|${near.join(",")}`;
  if (seen.has(key)) return seen.get(key)!;
  const got = findPlace(text, near);
  seen.set(key, got);
  return got;
}

function findPlace(text: string, near: Pos): Pos | null {
  const c = cornerOf(text);
  if (c) {
    const x = crossing(c.streets[0], c.streets[1], near);
    return x ? toward(x.at, c.corner, x.borough) : null;
  }
  const m = /([A-Za-z0-9 .'-]+?)\s+between\s+([A-Za-z0-9 .'-]+?)\s*(?:&|and)\s*([A-Za-z0-9 .'-]+?)(?:\)|,|$)/i.exec(text);
  if (m) {
    const [, on, from, to] = m;
    const a = crossing(on.trim(), from.trim(), near), b = crossing(on.trim(), to.trim(), near);
    if (a && b) return [Number(((a.at[0] + b.at[0]) / 2).toFixed(5)), Number(((a.at[1] + b.at[1]) / 2).toFixed(5))];
  }
  // "Morris Park Ave & E 180 St", "W 3rd St & 6th Ave": the crossing itself.
  const both = /^\s*(?:street\s*\(?)?\s*([A-Za-z0-9 .'-]+?)\s+(?:&|and)\s+([A-Za-z0-9 .'-]+?)\s*\)?\s*$/i.exec(text.replace(/\s+for\s+.*$/i, "").replace(/\bentrance\b/i, ""));
  if (both) return crossing(both[1], both[2], near)?.at ?? null;
  return null;
}

/** The street end of "A to B": the part with a corner, a block, or the word "street"; null for an inside elevator. */
function streetPart(serving: string): string | null {
  const parts = serving.replace(/\.$/, "").split(/\s+to\s+/i);
  const level = /mezzanine|platform|landing|concourse|level|bridge|passageway|control area/i;
  return parts.find((p) => cornerOf(p) || /\bbetween\b.+(?:&|\band\b)/i.test(p) || /^\s*street\b/i.test(p) || (!level.test(p) && /\s(?:&|and)\s/.test(p))) ?? null;
}

/** "Port Authority Bus Terminal (8th Ave between 41st St & 42nd St)" → "Port Authority Bus Terminal"; a corner stays a corner. */
function placeName(part: string): string {
  const named = /^\s*([A-Z][^(]*?)\s*\(/.exec(part)?.[1]?.trim();
  if (named && !/^(?:street|sidewalk)$/i.test(named) && !cornerOf(part)) return named;
  return part.replace(/\s+for\s+.*$/i, "").replace(/\s*\((?:NE|NW|SE|SW) corner\)/i, "").replace(/\bentrance\b/i, "").replace(/\s+/g, " ").trim();
}

/**
 * Places for one outage at the station whose position is `near`. `equipment` is the MTA's whole equipment list and
 * `outNow` the units out right now, so a broken elevator is never offered as the way to go.
 */
export function outagePlaces(
  o: { id: string; serving: string; stops: string[]; equipment: string; above?: Array<{ id: string; serving: string }> },
  near: Pos | null,
  equipment: Row[],
  outNow: Set<string>,
): OutagePlaces {
  if (o.equipment !== "Elevator") return {};
  const out: OutagePlaces = {};
  // Without the station's position nothing is placed, but the other street elevators are still named.
  const mine = streetPart(o.serving);
  const at = mine && near ? placeOf(mine, near) : null;
  if (at) out.at = at;
  for (const a of o.above ?? []) {
    const p = streetPart(a.serving);
    const q = p && near ? placeOf(p, near) : null;
    if (q) (out.aboveAt ??= {})[a.id] = q;
  }
  const stopsOf = (r: Row) => (r.elevatorsgtfsstopid ?? "").split(/[/,; ]+/).filter(Boolean);
  const blocked = new Set([o.id, ...(o.above ?? []).map((a) => a.id), ...outNow]);
  const ways: StreetWay[] = [];
  for (const r of equipment) {
    if (r.equipmenttype !== "EL" || r.isactive === "N" || blocked.has(r.equipmentno) || !stopsOf(r).some((s) => o.stops.includes(s))) continue;
    const part = streetPart(r.serving ?? "");
    if (!part) continue;
    const p = near ? placeOf(part, near) : null;
    ways.push({ id: r.equipmentno, serving: r.serving, place: placeName(part), ...(p ? { at: p } : {}) });
  }
  if (ways.length) out.ways = ways;
  return out;
}

let stations: Map<string, Pos> | null = null;
/**
 * Where a station stands, by any of the GTFS stop ids the MTA's equipment list gives (the built copy of
 * public/transit/subway.json, or the source in development). Null when the file or the stop is missing.
 */
export function stationNear(stops: string[]): Pos | null {
  if (!stations) {
    stations = new Map();
    for (const p of ["dist/transit/subway.json", "public/transit/subway.json"]) {
      if (!existsSync(p)) continue;
      try {
        const sys = JSON.parse(readFileSync(p, "utf8")) as { stations: { features: Array<{ properties: { id: string }; geometry: { coordinates: Pos } }> } };
        for (const f of sys.stations.features) stations.set(String(f.properties.id), f.geometry.coordinates);
        break;
      } catch { /* try the next */ }
    }
  }
  for (const s of stops) { const p = stations.get(s); if (p) return p; }
  return null;
}
