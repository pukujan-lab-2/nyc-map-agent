/**
 * NYC Parks properties for the cartoon city (#341): every park and playground outline, by name, from
 * NYC Open Data ("Parks Properties", dataset enfh-gkve, NYC Department of Parks and Recreation).
 * The basemap's tiles leave small parks out (Moore Homestead Playground has no park shape there, only
 * a lawn and two courts), so the cartoon city could not tell where a playground is.
 *
 *   npx tsx scripts/build-city-parks.ts
 *
 * Writes public/parks/nyc-parks.json: { source, fetched (YYYY-MM-DD), parks: [{ id, name, kind, polys }] },
 * where `polys` is a list of polygons, each an outline followed by its holes, in lng/lat;
 * outlines simplified to about a metre and rounded to 6 decimals (10 cm). `kind` is "playground" for a
 * playground property (Playground, Jointly Operated Playground, or a park whose subcategory is a
 * neighbourhood playground) and "park" for the rest. Strips, malls, parkways, lots, undeveloped land,
 * buildings, operations sites and cemeteries are left out. Run it again to refresh; `fetched` says how old
 * the copy is, and the cartoon city warns in the console once it is over a year old.
 */
import { mkdirSync, writeFileSync } from "node:fs";

const URL_ = "https://data.cityofnewyork.us/resource/enfh-gkve.json?$select=gispropnum,signname,typecategory,subcategory,retired,multipolygon&$limit=10000";
const OUT = "public/parks/nyc-parks.json";
const SKIP = new Set(["Strip", "Mall", "Parkway", "Lot", "Undeveloped", "Buildings/Institutions", "Operations", "Cemetery", "Waterfront Facility", "Managed Sites"]);

type Ring = Array<[number, number]>;
interface Row { gispropnum?: string; signname?: string; typecategory?: string; subcategory?: string; retired?: string; multipolygon?: { coordinates: number[][][][] } }

/** Douglas-Peucker in metres round the ring's first point. */
function simplify(ring: Ring, tolM: number): Ring {
  if (ring.length < 5) return ring;
  const [lng0, lat0] = ring[0];
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const xy = ring.map(([lng, lat]) => [(lng - lng0) * kx, (lat - lat0) * 111_320]);
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[ring.length - 1] = 1;
  // A closed ring starts and ends on one point: split it at the point farthest from there first.
  let m = 1;
  for (let i = 1; i < ring.length - 1; i++) if (Math.hypot(...xy[i]) > Math.hypot(...xy[m])) m = i;
  keep[m] = 1;
  const stack: Array<[number, number]> = [[0, m], [m, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = xy[a], [bx, by] = xy[b];
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1;
    let far = -1, fd = tolM;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((xy[i][0] - ax) * dy - (xy[i][1] - ay) * dx) / l;
      if (d > fd) {
        fd = d;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return ring.filter((_, i) => keep[i]);
}

const kindOf = (r: Row): "playground" | "park" =>
  /Playground/.test(r.typecategory ?? "") || /Plgd/.test(r.subcategory ?? "") ? "playground" : "park";

const res = await fetch(URL_);
if (!res.ok) throw new Error(`NYC Open Data answered ${res.status}`);
const rows = (await res.json()) as Row[];
const parks = rows
  .filter((r) => r.multipolygon && r.retired !== "True" && !SKIP.has(r.typecategory ?? ""))
  .map((r) => ({
    id: r.gispropnum ?? "",
    name: r.signname ?? "",
    kind: kindOf(r),
    // Outer rings and holes of every polygon, each simplified; rings that collapse are dropped.
    polys: r.multipolygon!.coordinates.map((poly) =>
      poly.map((ring) => simplify(ring as Ring, 1).map(([lng, lat]) => [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6] as [number, number])).filter((ring) => ring.length >= 4),
    ).filter((poly) => poly.length),
  }))
  .filter((p) => p.polys.length);

mkdirSync("public/parks", { recursive: true });
const fetched = new Date().toISOString().slice(0, 10);
writeFileSync(OUT, JSON.stringify({ source: "NYC Parks Properties, NYC Open Data (enfh-gkve)", fetched, parks }));
const verts = parks.reduce((s, p) => s + p.polys.reduce((t, poly) => t + poly.reduce((u, r) => u + r.length, 0), 0), 0);
console.log(`${OUT}: ${parks.length} parks (${parks.filter((p) => p.kind === "playground").length} playgrounds), ${verts} points, fetched ${fetched}`);
