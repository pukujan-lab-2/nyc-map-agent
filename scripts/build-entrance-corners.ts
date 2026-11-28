/**
 * Builds src/features/transit/entranceCorners.json: the street corner of every elevator entrance in
 * public/transit/subway.json ("Jerome Av" and "East 170 St", NE corner), and of every entrance at a station with an
 * escalator, so an outage walk can say which entrance to use by corner and street, on the phone and on the server
 * alike (owner, 2026-11-28). Escalator stations are those with an escalator entrance in our data or an MTA
 * escalator in public/transit/equipment.json. The corners come
 * from the city's street centerline table (server/features/agent/data/corners.json, scripts/build-corners.ts): the
 * nearest place within 60 m where two named streets meet, the station's own street first. The corner is named by
 * the two streets' own directions there; where that leaves it between two compass corners, only the streets are
 * kept. An entrance with no crossing that close is left out, and the walk then names no corner rather than guess.
 *
 *   npx tsx scripts/build-entrance-corners.ts
 *
 * Output: { "<lon>,<lat>": { streets: [a, b], corner: "NE" | null } }, keyed by the entrance's own coordinates.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { metres, type Pt } from "../src/lib/map/mapRead";

const OUT = "src/features/transit/entranceCorners.json";
const NEAR_M = 60;

type Table = Record<string, { names: string[]; nodes: number[][] }>;
type Entrances = { entrances: { features: Array<{ properties: { id: string; kind: string; name?: string }; geometry: { coordinates: Pt } }> } };

const ABBR: Record<string, string> = { CONC: "Concourse", AVE: "Av", ST: "St", BLVD: "Blvd", PL: "Pl", PKWY: "Pkwy", RD: "Rd", SQ: "Sq", DR: "Dr", E: "East", W: "West", N: "North", S: "South", EXPY: "Expy", HWY: "Hwy", TPKE: "Tpke", CT: "Ct", LN: "Ln", TER: "Ter" };
/** "E 170 ST" → "East 170 St", "JEROME AVE" → "Jerome Av", as the MTA writes streets. */
export function streetName(cscl: string): string {
  return cscl.split(/\s+/).map((w, i, all) => ABBR[w] && (i > 0 || all.length > 1) ? ABBR[w] : /^\d/.test(w) ? w.toLowerCase() : w.charAt(0) + w.slice(1).toLowerCase()).join(" ");
}

/** Unit vector in metres east and north from a to b. */
function dir(a: Pt, b: Pt): [number, number] {
  const kx = 111_320 * Math.cos((a[1] * Math.PI) / 180);
  const x = (b[0] - a[0]) * kx, y = (b[1] - a[1]) * 111_320, l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}

/**
 * Which corner of a crossing a point is on, by the streets' own directions there: the point as a sum of the two
 * streets' directions picks its quarter, and the quarter's middle, as a compass point, names it. Null when that
 * middle runs within 12° of north, east, south or west, where people could call it either corner.
 */
export function cornerBetween(node: Pt, a: Pt, b: Pt, at: Pt): string | null {
  const u = dir(node, a), w = dir(node, b), v = dir(node, at);
  const det = u[0] * w[1] - u[1] * w[0];
  if (Math.abs(det) < 0.2) return null; // the streets run almost the same way
  const alpha = (v[0] * w[1] - v[1] * w[0]) / det, beta = (u[0] * v[1] - u[1] * v[0]) / det;
  const mid = [Math.sign(alpha) * u[0] + Math.sign(beta) * w[0], Math.sign(alpha) * u[1] + Math.sign(beta) * w[1]];
  const deg = ((Math.atan2(mid[0], mid[1]) * 180) / Math.PI + 360) % 360;
  if (Math.min(...[0, 90, 180, 270, 360].map((q) => Math.abs(deg - q))) < 12) return null;
  return ["NE", "SE", "SW", "NW"][Math.floor(deg / 90) % 4];
}

const words = (s: string) => new Set(s.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 1 && !/^(ST|AV|AVE|RD|BLVD|E|W|N|S|SQ|PL)$/.test(w)));

function main() {
  const table = JSON.parse(readFileSync("server/features/agent/data/corners.json", "utf8")) as Table;
  const sys = JSON.parse(readFileSync("public/transit/subway.json", "utf8")) as Entrances;
  const out: Record<string, { streets: [string, string]; corner: string | null }> = {};
  let none = 0, noCorner = 0;
  const ids = (f: { properties: { id: string } }) => String(f.properties.id).split(/;\s*/);
  // Stations with an escalator: ours, and the MTA's (its escalators are often listed under the street entrance's stair).
  const units = (JSON.parse(readFileSync("public/transit/equipment.json", "utf8")) as { units: Array<{ type: string; stops: string[] }> }).units;
  const escalatorStops = new Set([...sys.entrances.features.filter((f) => /escalator/i.test(f.properties.kind)).flatMap(ids), ...units.filter((u) => u.type === "ES").flatMap((u) => u.stops)]);
  for (const f of sys.entrances.features) {
    const way = /elevator/i.test(f.properties.kind) || (/stair|escalator|ramp/i.test(f.properties.kind) && ids(f).some((id) => escalatorStops.has(id)));
    if (!way) continue;
    const at = f.geometry.coordinates;
    const station = words(f.properties.name ?? "");
    let best: { node: Pt; idx: number[]; t: Table[string]; d: number; score: number } | null = null;
    for (const t of Object.values(table)) {
      for (const n of t.nodes) {
        const node: Pt = [n[0] / 1e5, n[1] / 1e5];
        if (Math.abs(node[0] - at[0]) > 0.0015 || Math.abs(node[1] - at[1]) > 0.0015) continue;
        const idx = [...new Set(n.slice(2))].filter((i) => t.names[i] !== "ALLEY");
        if (idx.length < 2) continue;
        const d = metres(node, at);
        if (d > NEAR_M) continue;
        // A crossing with the street the station is named after wins over a nearer side street (Tremont Av, not Echo Pl).
        const named = idx.some((i) => [...words(t.names[i])].some((w) => station.has(w)));
        const score = d - (named ? 40 : 0);
        if (!best || score < best.score) best = { node, idx, t, d, score };
      }
    }
    if (!best) { none++; continue; }
    const { node, t } = best;
    // Prefer the named street and a crossing street; each street's direction is toward its next corner along it.
    // East and West 170 St meet at Jerome Av: one street, so the crossing is with Jerome Av.
    const base = (i: number) => t.names[i].replace(/^(?:E|W|N|S)\s+/, "");
    const sorted = [...best.idx].sort((i, j) => Number([...words(t.names[j])].some((w) => station.has(w))) - Number([...words(t.names[i])].some((w) => station.has(w))));
    const idx = [sorted[0], ...sorted.slice(1).filter((i) => base(i) !== base(sorted[0])).slice(0, 1)];
    if (idx.length < 2) { none++; continue; }
    // A street's way at the crossing: toward its next corner that the other street is not part of.
    const along = (i: number, other: number): Pt | null => {
      let pick: { p: Pt; d: number } | null = null;
      for (const n of t.nodes) {
        if (!n.slice(2).includes(i) || n.slice(2).some((k) => base(k) === base(other))) continue;
        const p: Pt = [n[0] / 1e5, n[1] / 1e5];
        const d = metres(node, p);
        if (d > 20 && d < 400 && (!pick || d < pick.d)) pick = { p, d };
      }
      return pick?.p ?? null;
    };
    const a = along(idx[0], idx[1]), b = along(idx[1], idx[0]);
    const corner = a && b ? cornerBetween(node, a, b, at) : null;
    if (!corner) noCorner++;
    if (process.env.DEBUG_CORNERS) console.log(f.properties.name, t.names[idx[0]], t.names[idx[1]], node, a, b, at, corner, Math.round(best.d));
    // The avenue first, as people say it ("Jerome Av and East 170 St").
    const streets = idx.map((i) => streetName(t.names[i])).sort((x, y) => Number(/\bAv\b/.test(y)) - Number(/\bAv\b/.test(x))) as [string, string];
    out[`${at[0]},${at[1]}`] = { streets, corner };
  }
  writeFileSync(OUT, `${JSON.stringify(out, null, 0).replace(/},"/g, '},\n"')}\n`);
  console.log(`${OUT}: ${Object.keys(out).length} entrances by a street corner (${noCorner} without a clear corner), ${none} with no corner within ${NEAR_M} m`);
}

if (process.argv[1]?.endsWith("build-entrance-corners.ts")) main();
