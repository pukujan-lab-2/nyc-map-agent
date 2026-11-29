import { useCallback, useMemo } from "react";
import { setWalkFocus } from "./alertFocus";
import { AskWalk, type AskPlan, type AskSide } from "./ask/AskWalk";
import { outageWalk, type OutageAsk, type OutageStep } from "./outageWalk";
import type { Outage } from "./hooks";
import type { StaticSystem } from "./model";
import { noticeTrip, playNoticeTrip, type NoticeTripOpts } from "./noticeTrip";

/**
 * The outage's questions as the shared player's sides: a choice that asks again ("I need step-free") switches side.
 * Only the first question is asked; the step-free detours after it ask nothing and play in turn (owner, 2026-11-29).
 */
function sidesOf(root: OutageAsk): AskSide<OutageStep>[] {
  const out: AskSide<OutageStep>[] = [];
  const visit = (a: OutageAsk, key: string) => {
    const side: AskSide<OutageStep> = { key, ...(key === "ask" ? { question: a.say.text } : {}), chips: [], ...(a.again === null ? { again: null } : {}) };
    out.push(side);
    for (const c of a.choices) {
      if (c.ask) { side.chips.push({ key: c.key, label: c.label, side: `ask:${c.key}` }); visit(c.ask, `ask:${c.key}`); }
      else side.chips.push({ key: c.key, label: c.label, steps: c.steps ?? [] });
    }
  };
  visit(root, "ask");
  return out;
}

/** Where a detour starts when it starts on the street: the broken elevator's corner, from its first walk. */
function startOf(steps: OutageStep[]): NoticeTripOpts["start"] {
  const first = steps.flatMap((s) => s.legs ?? [])[0];
  return first?.kind === "walk" && first.from.entrance ? { at: first.from.entrance.at, label: first.from.name } : undefined;
}

/**
 * An elevator or escalator outage, opened from the line panel (plan step 6, `docs/PLAN-notice-walks.md`), as a walk
 * that asks (`docs/design/notice-ask-preview.html`): what is out and where, once; then "Do you need an elevator?"
 * ("Stairs are fine" says nothing changes; "I need step-free" plays the MTA's detours in turn, or only the one tapped),
 * or for an escalator "Going in or coming out?". Each chip plays only its own way while the map flies to each part of
 * it; a detour that leaves the station opens the trip player only on a tap. The MTA's own words sit behind (i).
 */
export default function OutageWalkCard({ outages: given, sys, auto }: { outages: Outage[]; sys: StaticSystem | undefined; auto: boolean }) {
  // The line panel builds its notices again on every live train update, so `given` is a new array every few
  // seconds. A new plan makes the player start over ("Do you need an elevator?" again, mid-detour: 231 St, owner
  // 2026-11-29), so the walk is rebuilt only when what the MTA says about these outages changes.
  const key = given.map((o) => [o.id, o.serving, o.alternative, o.from ?? "", o.to ?? "", o.back].join("\u0001")).join("\u0002");
  const outages = useMemo(() => given, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const walk = useMemo(() => (sys ? outageWalk(outages, sys) : null), [outages, sys]);
  const plan = useMemo<AskPlan<OutageStep> | null>(() => (walk ? { overview: walk.overview, sides: walk.ask ? sidesOf(walk.ask) : [] } : null), [walk]);
  const onStep = useCallback((s: OutageStep | null) => {
    setWalkFocus(s ? { ids: s.map.stations, corners: [], bus: (s.map.bus ?? []).map((b) => b.route), map: s.map, ...(s.entrance ? { entrance: s.entrance } : {}) } : null);
  }, []);
  // A detour that leaves the station ("To the B or D" at 161 St) plays as a trip, in 3D and Street (owner, 2026-11-28).
  const onPick = useCallback((key: string, steps: OutageStep[]) => {
    if (!sys || !noticeTrip(steps, sys)) return false;
    const start = startOf(steps);
    void playNoticeTrip(steps, sys, { ...(start ? { start } : {}), id: `outage:${outages.map((o) => o.id).join(",")}:${key}` });
    return true;
  }, [sys, outages]);
  if (!plan) return null;
  const mta = outages.map((o) => [`${o.equipment}: ${o.serving}`, o.alternative].filter(Boolean).join("\n")).join("\n\n");
  return <AskWalk plan={plan} auto={auto} name="outage" mta={mta} onStep={onStep} onPick={onPick} />;
}
