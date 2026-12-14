/** Public MTA observations only. Run with tsx scripts/transit-replay.ts subway 7 2026-12-14T16:39:00-05:00 [tripId]. */
import { readFileSync } from "node:fs";
import { octoQuery } from "../api/_lib/octo";
import { estimateTrain, type LiveTrip, type Bus, type StaticSystem } from "../src/features/transit/model";
import { heldTrains } from "../src/lib/transit/holds";
import { loadEnv } from "./env";

let subway: StaticSystem | undefined;

// The observer estimates the target from the feed alone. A phone also has its
// own frame history, model weights and cache timing, which we cannot recover.
export function groupReports(at: number, snapshot: { trips: LiveTrip[] } | { buses: Bus[] }) {
  const groups = new Map<string, unknown[]>();
  function add(route: string, item: unknown) {
    const rows = groups.get(route) ?? [];
    rows.push(item);
    groups.set(route, rows);
  }
  if ("trips" in snapshot) {
    const sys = subway ??= JSON.parse(readFileSync(new URL("../public/transit/subway.json", import.meta.url), "utf8")) as StaticSystem;
    const holds = heldTrains({ at, trips: snapshot.trips });
    for (const t of snapshot.trips) {
      const hold = holds.get(t.id);
      const v = estimateTrain(sys, t, at, undefined, undefined, { feedAt: at, troubled: hold?.stopped });
      add(t.route, { ...t, hold, estimate: v && { lon: v.lon, lat: v.lat, stopped: v.stopped, next: v.nextStop } });
    }
  } else {
    for (const bus of snapshot.buses) add(bus.route, bus);
  }
  return Object.fromEntries(groups);
}

export async function recordSnapshot(at: number, snapshot: { trips: LiveTrip[] } | { buses: Bus[] }) {
  const groups = groupReports(at, snapshot);
  await octoQuery(`INSERT INTO raw.transit_replay(system,route,observed_at,vehicles)
    SELECT $1, key, to_timestamp($2), value FROM jsonb_each($3::jsonb)
    ON CONFLICT DO NOTHING`, ["trips" in snapshot ? "subway" : "bus", at, JSON.stringify(groups)],
    { signal: AbortSignal.timeout(5000) });
}

async function replay() {
  loadEnv();
  const [system, route, iso, id] = process.argv.slice(2);
  if (!["subway","bus"].includes(system) || !route || !Number.isFinite(Date.parse(iso)) || !/(Z|[+-]\d\d:\d\d)$/.test(iso))
    throw Error("Specify subway or bus, route and a timestamp with time zone.");
  const routes = system === "subway" && ["6","7"].includes(route) ? [route,route+"X"] : [route];
  const data = await octoQuery(`SELECT observed_at, route, vehicles FROM raw.transit_replay
    WHERE system=$1 AND route=ANY($2::text[]) AND observed_at BETWEEN
    $3::timestamptz - interval '5 minutes' AND $3::timestamptz + interval '5 minutes'
    ORDER BY observed_at,route`, [system,routes,iso]);
  if (data.truncated) throw Error("Incomplete replay result");
  let count = 0;
  for (const row of data.rows) for (const v of row.vehicles as (LiveTrip | Bus)[]) {
    if (id && v.id !== id) continue;
    console.log(JSON.stringify({ observedAt: row.observed_at, ...v }));
    count++;
  }
  if (!count) console.error("No matching observations in this window.");
}

if (process.argv[1]?.endsWith("/transit-replay.ts")) await replay();
