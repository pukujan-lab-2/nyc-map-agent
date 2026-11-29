/**
 * npx tsx scripts/outage-walk-dump.ts [--grep word]
 *
 * Reads the MTA's live elevator and escalator feeds and prints every outage walk as a rider hears it: what is out,
 * then each answer and its steps. It ends by listing any line that names a station part riders can't see
 * ("mezzanine", "landing") or talks about our data or the map instead of the trip (owner, 2026-11-29), and exits 1
 * when there is one. Asks no model and saves nothing.
 */
import { readFileSync } from "node:fs";
import { outageGroups, outageWalk, type OutageAsk } from "../src/features/transit/outageWalk";
import type { StaticSystem } from "../src/features/transit/model";
import { slimOutages } from "../server/features/transit/outages";
import { setCornerFinder, stationNear } from "../server/features/transit/outagePlaces";
import { findCorner } from "../server/features/agent/corner";

const FEED = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2F";
const feed = async (n: string) => (await (await fetch(`${FEED}${n}.json`, { signal: AbortSignal.timeout(30_000) })).json()) as Record<string, string>[];
const [cur, eq] = await Promise.all([feed("nyct_ene"), feed("nyct_ene_equipments")]);
setCornerFinder(findCorner);
const sys = JSON.parse(readFileSync("public/transit/subway.json", "utf8")) as StaticSystem;
const outages = slimOutages(cur, eq, [], stationNear).filter((o, i, all) => all.findIndex((x) => x.id === o.id) === i);
const only = process.argv.includes("--grep") ? process.argv[process.argv.indexOf("--grep") + 1] : null;
const BAD = /mezzanine|landing|our data|not on the (?:subway )?map|map can't|no elevator entrance is listed|The MTA gives no/i;
const bad: string[] = [];
for (const g of outageGroups(outages)) {
  const w = outageWalk(g, sys);
  if (!w) continue;
  const lines: string[] = [];
  w.overview.forEach((s) => lines.push(`  ${s.text}`));
  const walk = (a: OutageAsk, d: string) => {
    lines.push(`${d}? ${a.say.text}`);
    for (const c of a.choices) { lines.push(`${d}  [${c.label}]`); (c.steps ?? []).forEach((s) => lines.push(`${d}     ${s.text}`)); if (c.ask) walk(c.ask, d + "    "); }
  };
  if (w.ask) walk(w.ask, "  ");
  for (const l of lines) if (BAD.test(l)) bad.push(`${g[0].station}: ${l.trim()}`);
  const text = lines.join("\n");
  if (only && !new RegExp(only, "i").test(text)) continue;
  console.log(`\n## ${g.map((o) => `${o.id} ${o.equipment}`).join(", ")} at ${g[0].station}\n${text}`);
}
console.log(`\n${bad.length ? `${bad.length} lines riders should not hear:\n${bad.join("\n")}` : "No line names a station part or talks about our data."}`);
if (bad.length) process.exitCode = 1;
