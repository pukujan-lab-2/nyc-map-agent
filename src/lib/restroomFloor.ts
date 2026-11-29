/**
 * A restroom's floor and landmark as the server sends them
 * (server/lib/indoorFloor.ts), and the lines the restroom screens say about
 * them (#249). GPS cannot tell a floor and a web app cannot read the
 * barometer, so the app says where the restroom is and asks the rider's floor
 * only inside a building with more than one floor. Unknown stays unknown.
 *
 * OpenStreetMap's level 0 is the street floor, so the street entrance is
 * where a walk arrives.
 */
export interface RestroomFloor {
  level: number | null;
  label: string | null;
  inside: string | null;
  near: string | null;
  /** Set only for a building with more than one floor; `plan` when OpenStreetMap has its indoor plan. */
  building: { id: string; name: string | null; levels: number[]; outline: Array<[number, number]>; plan: boolean } | null;
}

/** The floor object from a GeoJSON property; MapLibre hands rendered features' objects back as JSON text. */
export function floorProp(v: unknown): RestroomFloor | null {
  let x = v;
  if (typeof x === "string") {
    try {
      x = JSON.parse(x);
    } catch {
      return null;
    }
  }
  if (!x || typeof x !== "object") return null;
  const f = x as Partial<RestroomFloor>;
  const str = (s: unknown) => (typeof s === "string" && s ? s : null);
  const b = f.building && typeof f.building === "object" && Array.isArray(f.building.levels) && Array.isArray(f.building.outline) ? f.building : null;
  return {
    level: typeof f.level === "number" ? f.level : null,
    label: str(f.label),
    inside: str(f.inside),
    near: str(f.near),
    building: b ? { id: str(b.id) ?? "", name: str(b.name), levels: b.levels.filter((n) => typeof n === "number"), outline: b.outline, plan: b.plan === true && Boolean(str(b.id)) } : null,
  };
}

/** "Level 2, near the food court", "Inside Macy's, Level 3", "Inside Queens Center"; null when there is nothing to say. */
export function floorLine(f: RestroomFloor | null | undefined, opts: { business?: string } = {}): string | null {
  if (!f) return null;
  // A store's own row does not say it is inside itself.
  const inside = f.inside && f.inside !== opts.business ? `Inside ${f.inside}` : null;
  const parts = [inside, f.label, f.near ? `near ${f.near}` : null].filter((p): p is string => Boolean(p));
  if (!parts.length) return null;
  const line = parts.join(", ");
  return line[0].toUpperCase() + line.slice(1);
}

/** "Level 1" for OpenStreetMap's level 0, as US malls number floors. */
export function levelName(level: number): string {
  if (level >= 0) return `Level ${level + 1}`;
  return level === -1 ? "Lower level" : `Lower level ${-level}`;
}

const count = (n: number) => (n === 1 ? "one level" : n === 2 ? "two levels" : `${n} levels`);

/**
 * The one step that says which floor to go to: "Go up one level to Level 2".
 * From the street entrance unless the rider said their floor. Null when the
 * restroom's floor is unknown or it is on the floor they are on.
 */
export function floorStep(f: RestroomFloor | null | undefined, from = 0): string | null {
  if (!f || f.level === null) return null;
  const d = f.level - from;
  if (d === 0) return null;
  const to = f.label ?? levelName(f.level);
  return `Go ${d > 0 ? "up" : "down"} ${count(Math.abs(d))} to ${to}`;
}

/** Ray casting on lon/lat, fine across one building. */
function insideOutline(p: [number, number], ring: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Whether to ask "Which floor are you on?": only when the rider is already
 * inside a building with more than one floor and the restroom's floor in it
 * is known. Never otherwise. The answer stays on the phone.
 */
export function shouldAskFloor(f: RestroomFloor | null | undefined, here: { lon: number; lat: number } | null): boolean {
  if (!f || f.level === null || !here || !f.building || f.building.levels.length < 2) return false;
  return insideOutline([here.lon, here.lat], f.building.outline);
}
