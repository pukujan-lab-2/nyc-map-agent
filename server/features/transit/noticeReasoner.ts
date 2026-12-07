import { generateText, type LanguageModel } from "ai";
import type { AiNoticeWalk } from "../../../src/features/transit/aiNoticeWalk";
import type { NoticeSubgraph } from "./noticeSubgraph";
import { verifyAiNoticeWalk } from "./noticeWalkSchema";
import { NoticeWalkStore, walkHash } from "./noticeWalkStore";

/** Bump when the prompt or schema contract changes so old Octo rows are bypassed cleanly. */
export const PROMPT_VERSION = 1;
const FAILURE_COOLDOWN_MS = 15 * 60_000;
const failedUntil = new Map<string, number>();

export interface ReasonerDeps {
  model: () => LanguageModel;
  /** Optional check to skip model invocation cleanly when no LLM key is configured on the server. */
  hasModel?: () => boolean;
}

export type ReasonResult =
  | { source: "cache" | "model"; walk: AiNoticeWalk; model: string }
  | { source: "disabled" | "cooldown" | "fallback"; walk: null; errors: string[] };

const SYSTEM_PROMPT = [
  "You turn New York City subway notices and elevator/escalator outages into short, crystal-clear spoken walkthroughs for a rider looking at the map.",
  "Return ONLY one raw JSON object matching this exact TypeScript shape (no prose outside JSON):",
  "{",
  "  \"version\": 1,",
  "  \"summary\": \"One short plain-English headline sentence (<=140 chars)\",",
  "  \"overview\": [{ \"text\": \"...\", \"stations\": [\"<stationId>\"], \"lines\": [\"...\"], \"buses\": [\"...\"], \"corners\": [{ \"station\": \"<stationId>\", \"text\": \"street corner\" }] }],",
  "  \"question\": \"Optional short question like 'Do you need an elevator?' (omit for service notices where rider just picks a stop)\",",
  "  \"choices\": [{ \"key\": \"<id or short key>\", \"label\": \"Chip label\", \"steps\": [/* 1-4 short clear steps */] }]",
  "}",
  "Strict human-readability & safety rules:",
  "1. Only reference station IDs and line IDs from the grounded JSON subgraph provided below. Never invent station IDs.",
  "2. Write short, natural spoken English (~1-2 concise sentences per step, <=180 chars). Never output MTA walls of text.",
  "3. NEVER include raw equipment IDs (EL786, ES358X), broken notes like '(Note.', garbled phrases like 'or a bus or', bare corners ('NE corner' -> write 'northeast corner'), 'PA Bus Terminal' (write 'Port Authority Bus Terminal'), or internal jargon ('mezzanine', 'intermediate landing', 'control area').",
  "4. Suspended stretch with other lines sharing those stations (see `otherLines` in subgraph): tell riders to take those shared lines instead (e.g. 'Take the 4 instead' when the 5 stops south of E 180 St) — NEVER tell someone at Bowling Green the nearest train is in the Bronx.",
  "5. Express/local notices with both destinations and origins: label 'Going to ...' vs 'Leaving ...' clearly so opposite instructions never look contradictory.",
  "6. Elevator/escalator outages: group cleanly into Going in / Coming out / Changing trains without duplicate steps or empty 'leave the station' filler. Escalators do not need a question ('choices: []').",
  "7. Round odd return minutes like '1:02 AM' to plain times like 'about 1 AM'.",
  "",
  "Examples of great outputs:",
  "Example A (5 train suspended E 180 St to Bowling Green; 4 serves Bowling Green):",
  "{\"version\":1,\"summary\":\"No 5 trains between East 180 Street and Bowling Green.\",\"overview\":[{\"text\":\"No 5 trains run between East 180 Street and Bowling Green. In Manhattan, take the 4 train instead.\",\"stations\":[\"213\",\"420\"],\"lines\":[\"4\",\"5\"]}],\"choices\":[{\"key\":\"420\",\"label\":\"Bowling Green\",\"steps\":[{\"text\":\"Going to or from Bowling Green: no 5 trains stop there, so take the 4 train instead.\",\"stations\":[\"420\"],\"lines\":[\"4\"]}]}]}",
  "Example B (6 train express, opposite directions at same stops):",
  "{\"version\":1,\"summary\":\"Manhattan-bound 6 trains run express from Parkchester to 3 Avenue-138 Street.\",\"overview\":[{\"text\":\"Manhattan-bound 6 trains skip 5 stops from Parkchester to 3 Avenue-138 Street; Pelham Bay Park-bound trains still stop there.\",\"stations\":[\"608\",\"613\"],\"lines\":[\"6\"]}],\"choices\":[{\"key\":\"611\",\"label\":\"St. Lawrence Av\",\"steps\":[{\"text\":\"Going to St. Lawrence Avenue: take the 6 to Hunts Point Avenue and change to a Pelham Bay Park-bound 6.\",\"stations\":[\"611\",\"613\"],\"lines\":[\"6\"]},{\"text\":\"Leaving St. Lawrence Avenue: take a Pelham Bay Park-bound 6 to Parkchester and change to a Manhattan-bound 6.\",\"stations\":[\"611\",\"608\"],\"lines\":[\"6\"]}]}]}",
  "Example C (74 St-Broadway elevator outage with Q70/Q53 buses):",
  "{\"version\":1,\"summary\":\"Two elevators are out at 74 Street-Broadway, including the street elevator and Manhattan-bound 7 platform elevator.\",\"overview\":[{\"text\":\"The street elevator at the southeast corner of Roosevelt Avenue and 74 Street and the Manhattan-bound 7 elevator are out.\",\"stations\":[\"710\"],\"lines\":[\"7\",\"E\",\"F\",\"M\",\"R\"]}],\"question\":\"Do you need an elevator?\",\"choices\":[{\"key\":\"step-free\",\"label\":\"I need step-free\",\"steps\":[{\"text\":\"Going in: take a Flushing-bound 7 train from 61 Street-Woodside, or take a LaGuardia Airport-bound Q70 Select Bus or Rockaway Park-bound Q53 Select Bus.\",\"stations\":[\"710\",\"712\"],\"lines\":[\"7\"],\"buses\":[\"Q70-SBS\",\"Q53-SBS\"]}]},{\"key\":\"stairs\",\"label\":\"Stairs are fine\",\"steps\":[{\"text\":\"If you can use the stairs, nothing changes for you.\",\"stations\":[\"710\"]}]}]}",
  "Example D (4 train Woodlawn shuttle):",
  "{\"version\":1,\"summary\":\"No 4 trains between 161 Street-Yankee Stadium and Woodlawn; free shuttle buses run instead.\",\"overview\":[{\"text\":\"No 4 trains run between 161 Street-Yankee Stadium and Woodlawn. Free shuttle buses run between Bedford Park Boulevard and Woodlawn.\",\"stations\":[\"414\",\"405\",\"401\"],\"lines\":[\"4\"],\"buses\":[\"shuttle\"]}],\"choices\":[{\"key\":\"402\",\"label\":\"Mosholu Pkwy\",\"steps\":[{\"text\":\"Getting off at Mosholu Parkway: ride the 4 to 161 Street, switch to a Norwood-bound D to Bedford Park Boulevard, then take the free shuttle bus.\",\"stations\":[\"414\",\"D05\",\"402\"],\"lines\":[\"4\",\"D\"],\"buses\":[\"shuttle\"]}]}]}",
].join("\n");

function subgraphPrompt(g: NoticeSubgraph): string {
  const payload = {
    kind: g.kind,
    id: g.id,
    route: g.route,
    headline: g.headline,
    affectedStations: g.affected,
    nearbyOpenStations: g.nearbyOpen,
    nearbyAccessibleStations: g.nearbyAccessible,
    mtaNoticeText: g.rawText.slice(0, 3500),
  };
  return `Generate the verified walkthrough JSON for this notice using ONLY station IDs present above or in subway data:\n${JSON.stringify(payload)}`;
}

export function forgetReasonerCooldowns(): void {
  failedUntil.clear();
}

/**
 * Generates or retrieves a cached AI walkthrough for a grounded notice subgraph, retrying once with validation errors
 * if an OpenRouter/hosted model returns bad formatting or unknown station IDs. Never throws; returns `null` to fall back.
 */
export async function reasonNoticeWalk(
  subgraph: NoticeSubgraph,
  deps: ReasonerDeps,
  store: NoticeWalkStore,
  opts: { now?: number; signal?: AbortSignal } = {},
): Promise<ReasonResult> {
  const now = opts.now ?? Date.now();
  const hash = walkHash(subgraph.id, subgraph.route, subgraph.rawText, PROMPT_VERSION);

  const cached = await store.get(hash);
  if (cached) return { source: "cache", walk: cached.walk, model: cached.model };

  if (deps.hasModel && !deps.hasModel()) {
    return { source: "disabled", walk: null, errors: [] };
  }

  const blocked = failedUntil.get(hash) ?? 0;
  if (now < blocked) {
    return { source: "cooldown", walk: null, errors: ["recent verification failure in cooldown"] };
  }

  let model: LanguageModel;
  try {
    model = deps.model();
  } catch {
    return { source: "disabled", walk: null, errors: [] };
  }

  const modelName = typeof model === "string" ? model : model.modelId ?? "unknown";
  const prompt = subgraphPrompt(subgraph);
  let lastErrors: string[] = [];

  try {
    const first = await generateText({
      model,
      system: SYSTEM_PROMPT,
      prompt,
      maxOutputTokens: 1600,
      abortSignal: opts.signal ?? AbortSignal.timeout(25_000),
    });
    const v1 = verifyAiNoticeWalk(first.text, subgraph);
    if (v1.ok) {
      await store.set({ hash, noticeId: subgraph.id, route: subgraph.route, promptVersion: PROMPT_VERSION, model: modelName, walk: v1.walk });
      return { source: "model", walk: v1.walk, model: modelName };
    }
    lastErrors = v1.errors;

    // One repair turn feeding exact schema/readability errors back to the model.
    const repair = await generateText({
      model,
      system: SYSTEM_PROMPT,
      prompt: `${prompt}\n\nYour previous JSON failed these checks:\n- ${lastErrors.join("\n- ")}\nReturn ONLY the corrected valid JSON object.`,
      maxOutputTokens: 1600,
      abortSignal: opts.signal ?? AbortSignal.timeout(25_000),
    });
    const v2 = verifyAiNoticeWalk(repair.text, subgraph);
    if (v2.ok) {
      await store.set({ hash, noticeId: subgraph.id, route: subgraph.route, promptVersion: PROMPT_VERSION, model: modelName, walk: v2.walk });
      return { source: "model", walk: v2.walk, model: modelName };
    }
    lastErrors = v2.errors;
  } catch (err) {
    lastErrors = [err instanceof Error ? err.message : String(err)];
  }

  failedUntil.set(hash, now + FAILURE_COOLDOWN_MS);
  return { source: "fallback", walk: null, errors: lastErrors };
}
