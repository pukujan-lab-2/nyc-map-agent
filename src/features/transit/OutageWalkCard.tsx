import { useCallback, useMemo } from "react";
import { setWalkFocus } from "./alertFocus";
import { toWalkStep } from "./aiNoticeWalk";
import { AskWalk, type AskPlan, type AskSide } from "./ask/AskWalk";
import { outageWalk, type OutageAsk, type OutageStep } from "./outageWalk";
import type { Outage } from "./hooks";
import type { StaticSystem } from "./model";
import { noticeTrip, playNoticeTrips } from "./noticeTrip";
import { useAiWalk } from "./useAiWalk";

/** The outage's one question ("Do you need an elevator?") and its two answers, as the shared player's side. */
function sidesOf(root: OutageAsk): AskSide<OutageStep>[] {
  return [{ key: "ask", question: root.say.text, chips: root.choices.map((c) => ({ key: c.key, label: c.label, steps: c.steps ?? [] })) }];
}

/**
 * An elevator or escalator outage, opened from the line panel (plan step 6, `docs/PLAN-notice-walks.md`), as a walk
 * that asks (`docs/design/notice-ask-preview.html`): what is out and where, in street words, once; then "Do you need
 * an elevator?" ("Stairs are fine" says nothing changes; "I need step-free" plays every detour in a row: going in,
 * coming out, changing trains). An escalator asks nothing: the other ways in and out follow. No button picks a
 * direction (owner, 2026-11-29). The MTA's own words sit behind (i).
 */
export default function OutageWalkCard({ outages: given, sys, auto }: { outages: Outage[]; sys: StaticSystem | undefined; auto: boolean }) {
  // The line panel builds its notices again on every live train update, so `given` is a new array every few
  // seconds. A new plan makes the player start over ("Do you need an elevator?" again, mid-detour: 231 St, owner
  // 2026-11-29), so the walk is rebuilt only when what the MTA says about these outages changes.
  const key = given.map((o) => [o.id, o.serving, o.alternative, o.from ?? "", o.to ?? "", o.back].join("\u0001")).join("\u0002");
  const outages = useMemo(() => given, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const aiWalk = useAiWalk(`outages=${encodeURIComponent(outages.map((o) => o.id).join(","))}`);
  const walk = useMemo(() => (sys ? outageWalk(outages, sys) : null), [outages, sys]);
  const plan = useMemo<AskPlan<OutageStep> | null>(() => {
    if (aiWalk) {
      const chips = aiWalk.choices.filter((c) => c.steps.length).map((c) => ({
        key: c.key,
        label: c.label,
        translate: false as const,
        steps: c.steps.map((s, part) => { const w = toWalkStep(s); return { text: w.text, say: w.say, map: w.map, part }; }),
      }));
      return { overview: aiWalk.overview.map((s) => { const w = toWalkStep(s); return { text: w.text, say: w.say, map: w.map }; }), sides: chips.length ? [{ key: "ask", question: aiWalk.question || "Do you need an elevator?", chips }] : [] };
    }
    return walk ? { overview: walk.overview, sides: walk.ask ? sidesOf(walk.ask) : [] } : null;
  }, [aiWalk, walk]);
  const onStep = useCallback((s: OutageStep | null) => {
    setWalkFocus(s ? { ids: s.map.stations, corners: [], bus: (s.map.bus ?? []).map((b) => b.route), map: s.map, ...(s.entrance ? { entrance: s.entrance } : {}) } : null);
  }, []);
  // "I need step-free": when every detour leaves the station, they play one after another as a trip, in 3D and
  // Street (42 St going in: Street view down 8 Av to the Port Authority elevator, 3D down; owner, 2026-11-28 and
  // 2026-11-29). When one of them would have nothing to show there, the card reads them all, so none is skipped.
  const onPick = useCallback((key: string, steps: OutageStep[]) => {
    if (!sys) return false;
    const parts = [...new Set(steps.map((s) => s.part ?? 0))].map((p) => {
      const own = steps.filter((s) => (s.part ?? 0) === p);
      const from = own[0]?.from;
      return { steps: own, ...(from ? { start: { at: from, label: "the elevator that is out" } } : {}) };
    });
    if (!parts.every((p) => noticeTrip(p.steps, sys, p.start ? { start: p.start } : {}))) return false;
    void playNoticeTrips(parts, sys, `outage:${outages.map((o) => o.id).join(",")}:${key}`);
    return true;
  }, [sys, outages]);
  if (!plan) return null;
  const mta = outages.map((o) => [`${o.equipment}: ${o.serving}`, o.alternative].filter(Boolean).join("\n")).join("\n\n");
  return <AskWalk plan={plan} auto={auto} name="outage" mta={mta} onStep={onStep} onPick={onPick} />;
}
