import { z } from "@hono/zod-openapi";

/**
 * Which floor a restroom is on, and what it is inside or near, from
 * OpenStreetMap (#249). GPS cannot tell a floor and a web app cannot read the
 * barometer, so the app shows the restroom's floor and a landmark instead of
 * asking the rider's (owner, 2026-11-28). Never a guess: a restroom without a
 * single `level` and without `level:ref` has no floor.
 *
 * Numbering: OSM's `level=0` is the street floor. Where NYC mappers tag both,
 * `level=1` is `level:ref=2` (Shops at Columbus Circle) or `2F` (Staten Island
 * Mall), so level n reads as "Level n+1", as US malls number their floors.
 */

/** A mall or department store a restroom can be inside: its name, its floors and its outline. */
interface Building {
  id: string;
  name: string | null;
  /** building:levels, the number of floors above ground, when tagged. */
  floors: number | null;
  /** Outer rings, lon/lat. */
  rings: Array<Array<[number, number]>>;
  /** Floors with an indoor plan in OpenStreetMap (rooms, corridors, areas), set by {@link buildPlans}. */
  planLevels?: number[];
}

interface FoodCourt {
  lon: number;
  lat: number;
  level: number | null;
}

export interface IndoorContext {
  buildings: Building[];
  foodCourts: FoodCourt[];
}

export const FloorSchema = z
  .object({
    level: z.number().nullable().openapi({ description: "OpenStreetMap level: 0 is the street floor, 1 the floor above (US Level 2), -1 below" }),
    label: z.string().nullable().openapi({ example: "Level 2" }),
    inside: z.string().nullable().openapi({ description: "The named mall or department store it is inside", example: "Macy's" }),
    near: z.string().nullable().openapi({ example: "the food court" }),
    building: z
      .object({
        id: z.string().openapi({ example: "osm:way/246241924" }),
        name: z.string().nullable(),
        levels: z.array(z.number()).openapi({ description: "Every floor the building has, as OpenStreetMap levels" }),
        plan: z.boolean().openapi({ description: "OpenStreetMap has an indoor plan for it: GET /api/v1/indoor-plan?building=<id>" }),
        outline: z.array(z.tuple([z.number(), z.number()])).openapi({ description: "Outer outline, lon/lat; the phone checks whether the rider is inside it" }),
      })
      .nullable()
      .openapi({ description: "Set only for a building with more than one floor" }),
  })
  .openapi("Floor");
export type Floor = z.infer<typeof FloorSchema>;

/** Within this many metres of a food court on the same floor, the restroom is near it. */
const NEAR_M = 60;
/** Outlines sent to the phone are cut down to about this many points. */
const OUTLINE_POINTS = 80;

/** One whole-number level ("1", "-1"); null for "0;1", "1-2" or text. */
export function singleLevel(v: string | undefined): number | null {
  const s = v?.trim();
  return s && /^-?\d+$/.test(s) ? Number(s) : null;
}

/** "Level 2" from a level number; level:ref or addr:floor as the place writes it ("2F" reads "Level 2"). */
export function levelLabel(level: number | null, ref: string | undefined): string | null {
  const r = ref?.trim();
  if (r) {
    if (/^(level|floor|lower|upper|ground|mezzanine|concourse|street)\b/i.test(r)) return r[0].toUpperCase() + r.slice(1);
    const n = /^(\d+)\s*(f|fl)?$/i.exec(r);
    return n ? `Level ${n[1]}` : `Level ${r}`;
  }
  if (level === null) return null;
  if (level >= 0) return `Level ${level + 1}`;
  return level === -1 ? "Lower level" : `Lower level ${-level}`;
}

/** Ray casting; lon/lat treated as flat, which is fine across one building. */
function inRing(p: [number, number], ring: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function ringArea(ring: Array<[number, number]>): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(a / 2);
}

const metres = (a: [number, number], b: [number, number]) => {
  const k = Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180));
  return Math.hypot((a[0] - b[0]) * k * 111_320, (a[1] - b[1]) * 110_540);
};

/** Every n-th point, closed, rounded to about a metre. */
function thin(ring: Array<[number, number]>): Array<[number, number]> {
  const step = Math.max(1, Math.ceil(ring.length / OUTLINE_POINTS));
  const out = ring.filter((_, i) => i % step === 0).map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5] as [number, number]);
  if (out.length && (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1])) out.push(out[0]);
  return out;
}

/** The levels a building has: 0 up to building:levels − 1, plus any floor a restroom in it is on. */
function buildingLevels(b: Building, extra: number | null): number[] {
  const set = new Set<number>(b.planLevels ?? []);
  if (b.floors && b.floors > 0) for (let i = 0; i < b.floors; i++) set.add(i);
  if (extra !== null) set.add(extra);
  return [...set].sort((x, y) => x - y);
}

/**
 * A restroom's floor, what it is inside and what it is near. `selfId` is the
 * place's own OSM id, so a department store is never "inside" itself. Null
 * when there is nothing to say.
 */
export function floorOf(
  at: { lon: number; lat: number; selfId?: string },
  tags: Record<string, string>,
  ctx: IndoorContext,
): Floor | null {
  const p: [number, number] = [at.lon, at.lat];
  const level = singleLevel(tags.level);
  const ref = tags["level:ref"] ?? tags["addr:floor"];
  // The smallest building around the point: a department store inside a mall wins over the mall.
  let host: Building | null = null;
  let hostArea = Infinity;
  for (const b of ctx.buildings) {
    if (b.id === at.selfId) continue;
    for (const ring of b.rings) {
      if (ring.length < 4 || !inRing(p, ring)) continue;
      const a = ringArea(ring);
      if (a < hostArea) {
        host = b;
        hostArea = a;
      }
    }
  }
  const levels = host ? buildingLevels(host, level) : [];
  const multi = levels.length > 1;
  // Level 0 says nothing unless the building has other floors.
  const label = ref?.trim() || level !== 0 || multi ? levelLabel(level, ref) : null;
  const court = level === null && !multi ? null : ctx.foodCourts.find((f) => f.level === level && metres(p, [f.lon, f.lat]) <= NEAR_M);
  const near = court ? "the food court" : null;
  const inside = host?.name ?? null;
  if (!label && !inside && !near) return null;
  const outline = host && multi ? thin(host.rings.reduce((big, r) => (r.length > big.length ? r : big), host.rings[0])) : null;
  return {
    level: label || multi ? level : null,
    label,
    inside,
    near,
    building: host && outline ? { id: host.id, name: host.name, levels, outline, plan: (host.planLevels?.length ?? 0) > 0 } : null,
  };
}

// ---- Reading the buildings and food courts from Overpass ----------------------

export const INDOOR_QUERY = `[out:json][timeout:180];
area["wikidata"="Q60"]->.nyc;
(way["shop"~"^(mall|department_store)$"](area.nyc);relation["shop"~"^(mall|department_store)$"](area.nyc););
out tags geom;
nwr["amenity"="food_court"](area.nyc);
out tags center;`;

const Pt = z.object({ lat: z.number(), lon: z.number() });
const Element = z.object({
  type: z.enum(["node", "way", "relation"]),
  id: z.number(),
  lat: z.number().optional(),
  lon: z.number().optional(),
  center: Pt.optional(),
  geometry: z.array(Pt.nullable()).optional(),
  members: z.array(z.object({ type: z.string(), role: z.string().optional(), geometry: z.array(Pt.nullable()).optional() })).optional(),
  tags: z.record(z.string(), z.string()).default({}),
});
const Response = z.object({ elements: z.array(Element) });

const toRing = (g: Array<z.infer<typeof Pt> | null> | undefined): Array<[number, number]> => (g ?? []).flatMap((q) => (q ? [[q.lon, q.lat] as [number, number]] : []));

/** Joins a relation's outer ways end to end into closed rings. */
function outerRings(members: NonNullable<z.infer<typeof Element>["members"]>): Array<Array<[number, number]>> {
  const parts = members.filter((m) => m.type === "way" && (m.role ?? "outer") !== "inner").map((m) => toRing(m.geometry)).filter((r) => r.length > 1);
  const rings: Array<Array<[number, number]>> = [];
  const same = (a: [number, number], b: [number, number]) => a[0] === b[0] && a[1] === b[1];
  while (parts.length) {
    let ring = parts.shift()!;
    for (let grew = true; grew && !same(ring[0], ring[ring.length - 1]); ) {
      grew = false;
      for (let i = 0; i < parts.length; i++) {
        const q = parts[i];
        const end = ring[ring.length - 1];
        if (same(end, q[0])) ring = [...ring, ...q.slice(1)];
        else if (same(end, q[q.length - 1])) ring = [...ring, ...[...q].reverse().slice(1)];
        else continue;
        parts.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (same(ring[0], ring[ring.length - 1])) rings.push(ring);
  }
  return rings;
}

/** Overpass's answer to {@link INDOOR_QUERY} as buildings and food courts. */
export function parseIndoor(json: unknown): IndoorContext {
  const { elements } = Response.parse(json);
  const buildings: Building[] = [];
  const foodCourts: FoodCourt[] = [];
  for (const e of elements) {
    if (e.tags.amenity === "food_court") {
      const lat = e.lat ?? e.center?.lat;
      const lon = e.lon ?? e.center?.lon;
      if (lat !== undefined && lon !== undefined) foodCourts.push({ lon, lat, level: singleLevel(e.tags.level) });
      continue;
    }
    const rings = e.type === "way" ? [toRing(e.geometry)] : outerRings(e.members ?? []);
    const closed = rings.filter((r) => r.length >= 4);
    if (!closed.length) continue;
    const floors = singleLevel(e.tags["building:levels"]);
    buildings.push({ id: `osm:${e.type}/${e.id}`, name: e.tags.name ?? e.tags.brand ?? null, floors, rings: closed });
  }
  return { buildings, foodCourts };
}

// ---- Indoor plans: rooms, corridors and areas, by floor ------------------------

/** Every mapped room, corridor and open area in NYC; buildings keep the ones inside them. */
export const INDOOR_PLAN_QUERY = `[out:json][timeout:300];
area["wikidata"="Q60"]->.nyc;
nwr["indoor"~"^(room|corridor|area)$"](area.nyc);
out tags geom;`;

/** A building needs at least this many mapped rooms, corridors or areas to get a plan: fewer is a sketch, not a floor plan. */
export const MIN_PLAN_FEATURES = 20;

interface PlanFeature {
  kind: "room" | "corridor" | "area";
  level: number;
  name: string | null;
  /** A restroom (amenity=toilets), drawn so the rider can see it on the plan. */
  toilets: boolean;
  ring: Array<[number, number]>;
}

export interface IndoorPlan {
  building: { id: string; name: string | null };
  levels: number[];
  features: PlanFeature[];
}

/** Overpass's answer to {@link INDOOR_PLAN_QUERY}: closed outlines on one whole level. Anything else is left out, never guessed. */
export function parsePlanFeatures(json: unknown): PlanFeature[] {
  const { elements } = Response.parse(json);
  const out: PlanFeature[] = [];
  for (const e of elements) {
    const kind = e.tags.indoor;
    if (kind !== "room" && kind !== "corridor" && kind !== "area") continue;
    const level = singleLevel(e.tags.level);
    if (level === null) continue;
    const rings = e.type === "way" ? [toRing(e.geometry)] : e.type === "relation" ? outerRings(e.members ?? []) : [];
    for (const ring of rings) {
      if (ring.length < 4) continue;
      out.push({ kind, level, name: e.tags.name ?? e.tags.ref ?? null, toilets: e.tags.amenity === "toilets", ring });
    }
  }
  return out;
}

const centroid = (ring: Array<[number, number]>): [number, number] => {
  const pts = ring.slice(0, -1);
  return [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
};

/**
 * Each building's plan: the indoor features whose middle is inside it (the
 * smallest building wins, as for restrooms). A building gets a plan only with
 * {@link MIN_PLAN_FEATURES} or more; its floors are marked on `buildings`
 * so restroom floors can say a plan exists.
 */
export function buildPlans(buildings: Building[], features: PlanFeature[]): IndoorPlan[] {
  const byBuilding = new Map<string, PlanFeature[]>();
  for (const f of features) {
    const c = centroid(f.ring);
    let host: Building | null = null;
    let hostArea = Infinity;
    for (const b of buildings) {
      for (const ring of b.rings) {
        if (!inRing(c, ring)) continue;
        const a = ringArea(ring);
        if (a < hostArea) {
          host = b;
          hostArea = a;
        }
      }
    }
    if (host) byBuilding.set(host.id, [...(byBuilding.get(host.id) ?? []), f]);
  }
  const plans: IndoorPlan[] = [];
  for (const b of buildings) {
    const fs = byBuilding.get(b.id) ?? [];
    if (fs.length < MIN_PLAN_FEATURES) continue;
    const levels = [...new Set(fs.map((f) => f.level))].sort((x, y) => x - y);
    b.planLevels = levels;
    plans.push({ building: { id: b.id, name: b.name }, levels, features: fs.map((f) => ({ ...f, ring: f.ring.map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6] as [number, number]) })) });
  }
  return plans;
}

export const IndoorPlanResponse = z
  .object({
    type: z.literal("FeatureCollection"),
    building: z.object({ id: z.string(), name: z.string().nullable() }),
    levels: z.array(z.number()).openapi({ description: "The floors the plan covers, as OpenStreetMap levels (0 is the street floor)" }),
    fetchedAt: z.string().nullable(),
    features: z.array(
      z.object({
        type: z.literal("Feature"),
        geometry: z.object({ type: z.literal("Polygon"), coordinates: z.array(z.array(z.tuple([z.number(), z.number()]))) }),
        properties: z.object({ kind: z.enum(["room", "corridor", "area"]), level: z.number(), name: z.string().nullable(), toilets: z.boolean() }),
      }),
    ),
  })
  .openapi("IndoorPlanResponse");
export type IndoorPlanResponse = z.infer<typeof IndoorPlanResponse>;
