import { spokenText } from "@/lib/voice/clipKey";
import type { AskPlan } from "./ask/AskWalk";
import type { WalkStep } from "./noticeWalk";
import type { StepMap } from "./walkMap";

export interface AiWalkStep {
  text: string;
  say?: string;
  stations: string[];
  lines?: string[];
  buses?: string[];
  corners?: Array<{ station: string; text: string }>;
}

export interface AiWalkChoice {
  key: string;
  label: string;
  steps: AiWalkStep[];
}

export interface AiNoticeWalk {
  version: 1;
  summary: string;
  overview: AiWalkStep[];
  question?: string;
  choices: AiWalkChoice[];
}

export const toWalkStep = (s: AiWalkStep): WalkStep => {
  const lines = s.lines ?? [];
  const buses = s.buses ?? [];
  const stops = (s.corners ?? []).map((c) => ({ station: c.station, corner: c.text }));
  const map: StepMap = {
    stations: [...new Set(s.stations)],
    lines: [...new Set(lines)],
    ...(buses.length ? { bus: buses.map((route) => ({ route, shuttle: /shuttle/i.test(route), stops })) } : {}),
  };
  return { parts: [], text: s.text, say: spokenText(s.say || s.text), named: { stations: map.stations, lines: map.lines, buses, entrances: [] }, map };
};

export function aiWalkToAskPlan(walk: AiNoticeWalk, focusKey?: string): AskPlan<WalkStep> {
  const ordered = focusKey ? [...walk.choices.filter((c) => c.key === focusKey), ...walk.choices.filter((c) => c.key !== focusKey)] : walk.choices;
  const chips = ordered.filter((c) => c.steps.length).map((c) => ({ key: c.key, label: c.label, translate: false as const, steps: c.steps.map(toWalkStep) }));
  return {
    overview: walk.overview.map(toWalkStep),
    sides: chips.length ? [{ key: walk.question ? "ask" : "to", ...(walk.question ? { question: walk.question } : {}), chips }] : [],
  };
}
