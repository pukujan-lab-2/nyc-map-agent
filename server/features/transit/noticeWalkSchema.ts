import { z } from "zod";
import type { AiNoticeWalk } from "../../../src/features/transit/aiNoticeWalk";
import type { NoticeSubgraph } from "./noticeSubgraph";

/**
 * Strict runtime validator and human-readability quality gate for AI-generated notice walks (#379).
 * Designed to pair with free/hosted JSON models (e.g. OpenRouter free) without relying on `json_schema` mode.
 */
const CornerSchema = z.object({
  station: z.string().min(1).max(32),
  text: z.string().min(3).max(120),
});

const StepSchema = z.object({
  text: z.string().trim().min(5).max(200),
  say: z.string().trim().min(5).max(240).optional(),
  stations: z.array(z.string().min(1).max(32)).max(16),
  lines: z.array(z.string().min(1).max(12)).max(12).optional(),
  buses: z.array(z.string().min(1).max(24)).max(8).optional(),
  corners: z.array(CornerSchema).max(8).optional(),
});

const ChoiceSchema = z.object({
  key: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(48),
  steps: z.array(StepSchema).min(1).max(6),
});

export const AiNoticeWalkSchema = z.object({
  version: z.literal(1),
  summary: z.string().trim().min(8).max(180),
  overview: z.array(StepSchema).min(1).max(3),
  question: z.string().trim().min(4).max(90).optional(),
  choices: z.array(ChoiceSchema).max(16),
});

/** Extracts the outermost balanced `{ ... }` JSON object from raw model text (handles markdown code fences). */
export function extractJsonObject(raw: string): string | null {
  const cleaned = raw.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();
  const start = cleaned.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === "\"") inStr = false;
      continue;
    }
    if (ch === "\"") inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return cleaned.slice(start, i + 1);
  }
  return null;
}

const BAD_TEXT: Array<[RegExp, string]> = [
  [/\b(?:EL|ES)\d+[A-Z]?\b/, "raw MTA equipment ID (like EL123 or ES45)"],
  [/\bor a bus or\b/i, "garbled phrase 'or a bus or'"],
  [/\(\s*Note\.\s*[^)]*$/i, "broken unclosed parenthetical '(Note.'"],
  [/\b(?:NE|NW|SE|SW)\s+corner\b/, "unexpanded corner abbreviation (use northeast/northwest/southeast/southwest)"],
  [/\bPA Bus Terminal\b/, "unexpanded 'PA Bus Terminal' (write Port Authority Bus Terminal)"],
  [/\b(?:mezzanine|intermediate landing|control area)\b/i, "internal station jargon ('mezzanine' or 'intermediate landing')"],
];

function unbalancedParens(s: string): boolean {
  let d = 0;
  for (const ch of s) {
    if (ch === "(") d++;
    else if (ch === ")" && --d < 0) return true;
  }
  return d !== 0;
}

export function verifyAiNoticeWalk(
  rawText: string,
  subgraph: NoticeSubgraph,
): { ok: true; walk: AiNoticeWalk } | { ok: false; errors: string[] } {
  const jsonStr = extractJsonObject(rawText);
  if (!jsonStr) return { ok: false, errors: ["Response did not contain a complete JSON object."] };

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(jsonStr);
  } catch (err) {
    return { ok: false, errors: [`Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`] };
  }

  const res = AiNoticeWalkSchema.safeParse(parsedJson);
  if (!res.success) {
    return {
      ok: false,
      errors: res.error.issues.slice(0, 6).map((i) => `${i.path.join(".") || "root"}: ${i.message}`),
    };
  }

  const walk: AiNoticeWalk = res.data;
  const errors: string[] = [];

  const checkSteps = (where: string, steps: AiNoticeWalk["overview"]) => {
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      if (i > 0 && steps[i - 1].text.toLowerCase() === st.text.toLowerCase()) {
        errors.push(`${where}[${i}] duplicates the previous step's text.`);
      }
      if (unbalancedParens(st.text)) errors.push(`${where}[${i}] has unbalanced parentheses.`);
      for (const [re, reason] of BAD_TEXT) {
        if (re.test(st.text) || (st.say && re.test(st.say))) errors.push(`${where}[${i}] contains ${reason}.`);
      }
      for (const id of st.stations) {
        if (!subgraph.validStationIds.has(id)) errors.push(`${where}[${i}] references unknown station id "${id}".`);
      }
      for (const ln of st.lines ?? []) {
        if (!subgraph.validLines.has(ln)) errors.push(`${where}[${i}] references unknown line "${ln}".`);
      }
      for (const c of st.corners ?? []) {
        if (!subgraph.validStationIds.has(c.station)) errors.push(`${where}[${i}] corner references unknown station id "${c.station}".`);
      }
    }
  };

  if (unbalancedParens(walk.summary)) errors.push("summary has unbalanced parentheses.");
  checkSteps("overview", walk.overview);
  for (const c of walk.choices) checkSteps(`choices.${c.key}`, c.steps);

  return errors.length ? { ok: false, errors: [...new Set(errors)] } : { ok: true, walk };
}
