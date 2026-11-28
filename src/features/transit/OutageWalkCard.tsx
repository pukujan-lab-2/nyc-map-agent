import { useCallback, useMemo } from "react";
import { setWalkFocus } from "./alertFocus";
import { AskWalk, type AskPlan, type AskSide } from "./ask/AskWalk";
import { outageWalk, type OutageAsk, type OutageStep } from "./outageWalk";
import type { Outage } from "./hooks";
import type { StaticSystem } from "./model";

/** The outage's questions as the shared player's sides: a choice that asks again ("I need step-free") switches side. */
function sidesOf(root: OutageAsk): AskSide<OutageStep>[] {
  const out: AskSide<OutageStep>[] = [];
  const visit = (a: OutageAsk, key: string) => {
    const side: AskSide<OutageStep> = { key, question: a.say.text, chips: [] };
    out.push(side);
    for (const c of a.choices) {
      if (c.ask) { side.chips.push({ key: c.key, label: c.label, side: `ask:${c.key}` }); visit(c.ask, `ask:${c.key}`); }
      else side.chips.push({ key: c.key, label: c.label, steps: c.steps ?? [] });
    }
  };
  visit(root, "ask");
  return out;
}

/**
 * An elevator or escalator outage, opened from the line panel (plan step 6, `docs/PLAN-notice-walks.md`), as a walk
 * that asks (`docs/design/notice-ask-preview.html`): what is out and where, once; then "Do you need an elevator?"
 * ("Stairs are fine" says nothing changes; "I need step-free" asks "Where are you going, step-free?" with the MTA's
 * detours), or for an escalator "Where are you going?". Each chip plays only its own way while the map flies to
 * each part of it. The MTA's own words sit behind (i).
 */
export default function OutageWalkCard({ outages, sys, auto }: { outages: Outage[]; sys: StaticSystem | undefined; auto: boolean }) {
  const walk = useMemo(() => (sys ? outageWalk(outages, sys) : null), [outages, sys]);
  const plan = useMemo<AskPlan<OutageStep> | null>(() => (walk ? { overview: walk.overview, sides: walk.ask ? sidesOf(walk.ask) : [] } : null), [walk]);
  const onStep = useCallback((s: OutageStep | null) => {
    setWalkFocus(s ? { ids: s.map.stations, corners: [], bus: (s.map.bus ?? []).map((b) => b.route), map: s.map, ...(s.entrance ? { entrance: s.entrance } : {}) } : null);
  }, []);
  if (!plan) return null;
  const mta = outages.map((o) => [`${o.equipment}: ${o.serving}`, o.alternative].filter(Boolean).join("\n")).join("\n\n");
  return <AskWalk plan={plan} auto={auto} name="outage" mta={mta} onStep={onStep} />;
}
