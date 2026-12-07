/**
 * Audits live MTA service alerts and elevator/escalator outages against both the cleaned deterministic walkthrough
 * builders and (when any hosted model key is present in `.env`) the grounded subgraph AI reasoner (#379).
 *
 *   npx tsx scripts/audit-notice-walks.ts
 */
import { readFileSync } from "node:fs";
import { loadEnv } from "./env";
import { slimAlert, type MercuryAlert } from "../server/features/transit/alerts";
import { slimOutages } from "../server/features/transit/outages";
import { defaultModel } from "../server/features/agent/routes";
import { pickProfile, smartProviders } from "../server/features/agent/providers";
import { buildAlertSubgraph, buildOutageSubgraph } from "../server/features/transit/noticeSubgraph";
import { reasonNoticeWalk } from "../server/features/transit/noticeReasoner";
import { NoticeWalkStore } from "../server/features/transit/noticeWalkStore";
import { noticeAsk } from "../src/features/transit/noticeWalk";
import { outageGroups, outageWalk } from "../src/features/transit/outageWalk";
import type { StaticSystem } from "../src/features/transit/model";

const ALERTS_URL = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fsubway-alerts.json";
const ENE_URL = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene.json";
const EQUIP_URL = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene_equipments.json";

const DEFECTS: Array<[RegExp, string]> = [
  [/\b(?:EL|ES)\d+[A-Z]?\b/, "raw equipment ID"],
  [/\bor a bus or\b/i, "or a bus or"],
  [/\(\s*Note\./i, "broken (Note."],
  [/\b(?:NE|NW|SE|SW)\s+corner\b/, "bare corner abbreviation"],
  [/\bPA Bus Terminal\b/, "PA Bus Terminal"],
];

async function main() {
  loadEnv();
  const sys = JSON.parse(readFileSync("public/transit/subway.json", "utf8")) as StaticSystem;
  const now = Math.round(Date.now() / 1000);
  const [aRes, eRes, eqRes] = await Promise.all([
    fetch(ALERTS_URL, { signal: AbortSignal.timeout(15_000) }).then((r) => r.json()) as Promise<{ entity?: MercuryAlert[] }>,
    fetch(ENE_URL, { signal: AbortSignal.timeout(15_000) }).then((r) => r.json()) as Promise<Array<Record<string, string>>>,
    fetch(EQUIP_URL, { signal: AbortSignal.timeout(15_000) }).then((r) => r.json()) as Promise<Array<Record<string, string>>>,
  ]);
  const alerts = (aRes.entity ?? []).flatMap((e) => slimAlert(e, now, now) ?? []);
  const outages = slimOutages(eRes, eqRes);
  const groups = outageGroups(outages);

  let detAlertSteps = 0;
  let detAlertDefects = 0;
  for (const a of alerts) {
    const route = a.routes[0] ?? "";
    const ask = noticeAsk(a, sys, route);
    const steps = [...ask.overview, ...ask.stops.flatMap((s) => ask.part(s))];
    detAlertSteps += steps.length;
    for (const s of steps) {
      for (const [re, label] of DEFECTS) {
        if (re.test(s.text) || re.test(s.say)) {
          detAlertDefects++;
          console.log(`[defect alert ${a.id}] (${label}): ${s.text}`);
        }
      }
    }
  }

  let detOutageSteps = 0;
  let detOutageDefects = 0;
  for (const g of groups) {
    const w = outageWalk(g, sys, now);
    if (!w) continue;
    const steps = [...w.overview, ...(w.ask?.choices.flatMap((c) => c.steps ?? []) ?? [])];
    detOutageSteps += steps.length;
    for (const s of steps) {
      for (const [re, label] of DEFECTS) {
        if (re.test(s.text) || re.test(s.say)) {
          detOutageDefects++;
          console.log(`[defect outage ${g[0].station}] (${label}): ${s.text}`);
        }
      }
    }
  }

  console.log(`\nLive audit (${new Date().toISOString()}):`);
  console.log(`- Active subway alerts audited: ${alerts.length} (${detAlertSteps} deterministic steps, ${detAlertDefects} text defects)`);
  console.log(`- Active outage groups audited: ${groups.length} (${detOutageSteps} deterministic steps, ${detOutageDefects} text defects)`);

  for (const a of alerts.slice(0, 3)) {
    const route = a.routes[0] ?? "";
    const ask = noticeAsk(a, sys, route);
    console.log(`\n[Sample alert ${a.id} (${route || "multi"})] "${a.text}"`);
    for (const st of ask.overview) console.log("  overview:", st.text);
    for (const id of ask.stops.slice(0, 2)) for (const st of ask.part(id)) console.log(`  stop ${id}:`, st.text);
  }
  for (const g of groups.slice(0, 2)) {
    const w = outageWalk(g, sys, now);
    if (!w) continue;
    console.log(`\n[Sample outage ${g[0].station} (${g[0].equipment})]`);
    for (const st of w.overview) console.log("  overview:", st.text);
    for (const c of w.ask?.choices ?? []) for (const st of (c.steps ?? []).slice(0, 3)) console.log(`  choice ${c.label}:`, st.text);
  }

  const hasModel = smartProviders().length > 0 || Boolean(process.env.INFERHUB_API_KEY?.trim());
  console.log(`\nHosted LLM configured locally: ${hasModel ? smartProviders().map((p) => `${p.id}:${p.model}`).join(", ") || "INFERHUB" : "no (deterministic fallback verified only)"}`);
  if (hasModel) {
    const store = new NoticeWalkStore(null);
    const deps = { model: () => defaultModel(undefined, undefined, pickProfile(undefined)), hasModel: () => true };
    const sample = alerts.slice(0, 2);
    for (const a of sample) {
      const sg = buildAlertSubgraph(a, a.routes[0] ?? "", sys);
      const res = await reasonNoticeWalk(sg, deps, store);
      console.log(`AI reasoner [${a.id}] -> ${res.source}:`, res.walk ?? res.errors);
    }
    if (groups[0]) {
      const sg = buildOutageSubgraph(groups[0], sys);
      const res = await reasonNoticeWalk(sg, deps, store);
      console.log(`AI reasoner [outage ${groups[0][0].station}] -> ${res.source}:`, res.walk ?? res.errors);
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
