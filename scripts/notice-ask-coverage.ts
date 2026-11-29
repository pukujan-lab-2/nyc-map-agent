/**
 * npx tsx scripts/notice-ask-coverage.ts
 *
 * Reads the live MTA subway alerts feed and checks every skip and shuttle notice's ask step
 * (docs/design/notice-ask-preview.html): each "To <stop>" chip must have steps of its own; a skip chip must start
 * "Getting off at" and stay on the notice's map (no trip-player hand-off); a shuttle chip should name the MTA's
 * boarding corner. Prints how many are right and lists the rest with why. Asks no model and saves nothing.
 *
 * It also reads every sentence every notice walk can say (the whole walk, each stop getting on and off, the ask
 * flow's overview and chips) and lists any that talks about the notice or our data instead of the trip ("The notice
 * does not say where it stops"): the owner's rule is to leave out what isn't known (2026-11-29).
 */
import { readFileSync } from "node:fs";
import { slimAlert, type MercuryAlert } from "../server/features/transit/alerts";
import type { StaticSystem } from "../src/features/transit/model";
import { chipName, factsOf, noticeAsk, noticeWalk } from "../src/features/transit/noticeWalk";
import { noticeTrip } from "../src/features/transit/noticeTrip";
const FEED = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fsubway-alerts.json";
const feed = (await (await fetch(FEED, { signal: AbortSignal.timeout(15_000) })).json()) as { header?: { timestamp?: number }; entity?: MercuryAlert[] };
const sys = JSON.parse(readFileSync("public/transit/subway.json", "utf8")) as StaticSystem;
const at = Number(feed.header?.timestamp ?? Date.now() / 1000);
const alerts = (feed.entity ?? []).flatMap((e) => slimAlert(e, at, at + 366 * 86_400) ?? []);
const name = (id: string) => String(sys.stations.features.find((f) => f.properties.id === id)?.properties.name ?? id);
const out = { skip: { n: 0, ok: 0, bad: [] as string[] }, shuttle: { n: 0, ok: 0, plan: 0, bad: [] as string[] } };
for (const a of alerts) {
  const f = factsOf(a as never, sys);
  const own = f.changes.filter((c) => !c.note);
  const isSkip = own.some((c) => c.kind === "skip") && !own.some((c) => c.kind === "suspended" || c.kind === "closed");
  const isShuttle = own.some((c) => c.kind === "suspended") && f.buses.some((b) => b.shuttle);
  if (!isSkip && !isShuttle) continue;
  const routes = a.routes.filter((r) => sys.stopM[r]);
  for (const r of routes.slice(0, 1)) {
    const ask = noticeAsk(a as never, sys, r);
    const chips = ask.stops.map((id) => ({ id, steps: ask.alternative(id, "off") })).filter((c) => c.steps.length);
    const why: string[] = [];
    if (!chips.length) why.push("no chips (whole walk plays)");
    if (chips.length < ask.stops.length) why.push(`${ask.stops.length - chips.length} stop(s) without steps`);
    if (ask.overview.some((s) => /^Use instead\b/.test(s.text))) why.push("empty 'use instead'");
    let plan = false;
    for (const c of chips) {
      const t = c.steps.map((s) => s.text);
      if (isSkip && !isShuttle) {
        if (!/^Getting off at /.test(t[0] ?? "")) why.push(`To ${chipName(name(c.id))}: starts "${(t[0] ?? "").slice(0, 50)}"`);
        if (noticeTrip(c.steps, sys)) why.push(`To ${chipName(name(c.id))}: hands off to the trip player`);
      } else {
        if (t.some((x) => /^Ride the .* the last stop\.$/.test(x))) plan = true;
        const me = name(c.id);
        if (t.some((x) => new RegExp(`^Take the free shuttle bus from .*`).test(x)) && t.at(-1) && !/^Get off the bus/.test(t.at(-1)!) && !/^Getting on/.test(t[0])) why.push(`To ${chipName(me)}: ends without getting off the bus`);
        if (t.some((x) => /^Take the free shuttle bus at /.test(x))) why.push(`To ${chipName(me)}: unknown boarding corner`);
      }
    }
    const tag = `${a.id} [${r}] ${a.text.replace(/\s+/g, " ").slice(0, 90)}`;
    const bucket = isShuttle ? out.shuttle : out.skip;
    bucket.n++;
    if (why.length) bucket.bad.push(`${tag} :: ${[...new Set(why)].slice(0, 3).join("; ")}`);
    else bucket.ok++;
    if (isShuttle && plan) out.shuttle.plan++;
  }
}
// Sentences about the notice or our data, over every notice and every way through it.
const META = /\b(?:the|this) notice\b|\bnotice (?:names|does|says|gives)\b|\b(?:is|are) listed\b|\bnot listed\b|\bour data\b|\bno data\b/i;
const meta = new Map<string, Set<string>>();
let said = 0;
for (const a of alerts) {
  for (const r of a.routes.filter((x) => sys.stopM[x])) {
    const whole = noticeWalk(a as never, sys, r, null);
    const ask = noticeAsk(a as never, sys, r);
    const lines = [...whole.steps, ...ask.overview, ...ask.stops.flatMap((id) => ask.alternative(id, "off")),
      ...whole.stops.flatMap((stop) => (["off", "on"] as const).flatMap((mode) => noticeWalk(a as never, sys, r, { stop, mode }).steps))];
    for (const l of lines) {
      said++;
      if (!META.test(l.text)) continue;
      const k = l.text.replace(/^[^:]*: /, "").slice(0, 80);
      if (!meta.has(k)) meta.set(k, new Set());
      meta.get(k)!.add(a.id.replace(/^.*:/, ""));
    }
  }
}
console.log(`feed ${new Date(at * 1000).toISOString()}: ${alerts.length} notices`);
console.log(`sentences about the notice or our data: ${[...meta.values()].reduce((n, x) => n + x.size, 0)} (notice, sentence) pairs over ${said} sentences said`);
for (const [k, ids] of meta) console.log(`  META ${ids.size} notice(s): "${k}" (${[...ids].slice(0, 6).join(", ")})`);
console.log(`skip notices: ${out.skip.ok} of ${out.skip.n} correct`);
for (const b of out.skip.bad) console.log("  SKIP " + b);
console.log(`shuttle notices: ${out.shuttle.ok} of ${out.shuttle.n} correct (${out.shuttle.plan} use the MTA's other-line plan)`);
for (const b of out.shuttle.bad) console.log("  SHUTTLE " + b);
