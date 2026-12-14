import { onNoticeReply } from "@/lib/store/noticeReply";
import { useCallback, useEffect, useMemo, useState } from "react";
import { alertDiagram, isGap } from "./alertDiagram";
import { aiWalkToAskPlan } from "./aiNoticeWalk";
import { AskWalk, type AskChip, type AskPlan } from "./ask/AskWalk";
import { factsOf, skipSummary, chipName, mtaWords, noticeAsk, noticeWalk, type WalkStep } from "./noticeWalk";
import { setShuttleFocus, setWalkFocus } from "./alertFocus";
import { useAlerts, type Outage, type TransitAlert } from "./hooks";
import type { StaticSystem } from "./model";
import { noticeTrip, playNoticeTrip } from "./noticeTrip";
import { useAiWalk } from "./useAiWalk";

/**
 * When the notice confirms both turnarounds, explain both options and leave chat available.
 * Otherwise use the existing walk, as a walk that asks (owner approved `docs/design/notice-ask-preview.html`, 2026-11-29):
 * it reads itself out, today's change, who it leaves alone, the MTA's general tips and when, once, while the map
 * flies to what each step names. A "125 St" chip per stop the notice affects is up from the start: untouched, the
 * walk plays each stop's part in turn (getting off there, getting on there, the nearby stations), on this map, and
 * ends after the last; a tap, any time, plays only that stop and stops (owner, 2026-11-29). The MTA's own words sit behind (i). `stop` puts that station's chip first when the
 * walk opens from it.
 */
export default function NoticeDiagram({ alert, sys, route, auto, stop, outages }: { outages?: Outage[]; alert: TransitAlert; sys: StaticSystem | undefined; route: string; auto: boolean; stop?: string }) {
  const diagram = useMemo(() => alertDiagram(alert, sys, route), [alert, sys, route]);
  const mta = useMemo(() => mtaWords(alert), [alert]);
  const ask = useMemo(() => noticeAsk(alert, sys, route), [alert, sys, route]);
  const live = useAlerts(Boolean(stop) && !outages);
  const equipment = stop ? outages ?? live.data?.outages : outages;
  const summary = useMemo(() => sys ? skipSummary(ask, sys, factsOf(alert, sys), equipment) : undefined, [ask, sys, alert, equipment]);
  const [reply, setReply] = useState<{ id: string; steps: WalkStep[] }>();
  const [finished, setFinished] = useState(false);
  const answer = reply?.id === alert.id ? reply.steps : undefined;
  useEffect(() => {
    if (!auto || !summary || !finished || answer) return;
    return onNoticeReply(text => {
      const steps = summary.answer(text);
      if (!steps) return false;
      setReply({ id: alert.id, steps });
      return true;
    });
  }, [auto, summary, finished, answer, alert.id]);
  const aiWalk = useAiWalk(`id=${encodeURIComponent(alert.id)}&route=${encodeURIComponent(route)}`);
  const plan = useMemo<AskPlan<WalkStep>>(() => {
    if (summary) return { overview: answer ?? summary.overview, sides: [] };
    if (aiWalk) return aiWalkToAskPlan(aiWalk, stop);
    const name = (id: string) => chipName(String(sys?.stations.features.find((f) => f.properties.id === id)?.properties.name ?? id));
    const order = stop && ask.stops.includes(stop) ? [stop, ...ask.stops.filter((x) => x !== stop)] : ask.stops;
    // One chip a stop, named by the stop alone: it plays getting off there, then getting on there, then the nearby
    // stations (owner, 2026-11-29: no getting-off or getting-on buttons, no "Somewhere else").
    const to: AskChip<WalkStep>[] = order.map((id) => ({ key: id, label: name(id), translate: false, steps: ask.part(id) })).filter((c) => c.steps.length);
    // Nothing to ask (no stop has steps of its own): the whole walk, the MTA's advice too.
    if (!to.length) return { overview: ask.stops.length ? noticeWalk(alert, sys, route, null).steps : ask.overview, sides: [] };
    // No question (owner, 2026-11-29): the chips stay up and play in turn by themselves; a tap plays only that one.
    return { overview: ask.overview, sides: [{ key: "to", chips: to }] };
  }, [summary, answer, aiWalk, ask, alert, sys, route, stop]);
  // A chip whose own steps leave the station (a shuttle bus) plays as a trip, in 3D and Street; one that stays on
  // the line keeps this walk (owner, 2026-11-28). A chip's steps are its own way only, so advice never sends it there.
  const onPick = useCallback((key: string) => {
    // Only the stop's own way decides: the nearby stations a part ends with are a walk, but not the way to go.
    const own = ask.alternative(key, "off");
    if (!sys || !noticeTrip(own, sys)) return false;
    void playNoticeTrip(own, sys, { id: `notice:${alert.id}:${key}` });
    return true;
  }, [sys, alert.id, ask]);
  // A shuttle notice: the bus's line and every stop stay on the map while the notice is open.
  const corners = useMemo(() => new Map((diagram?.rows ?? []).flatMap((r) => (!isGap(r) && r.corners ? [[r.id, r.corners] as const] : []))), [diagram]);
  useEffect(() => {
    if (!diagram?.bus) return;
    const closed = new Set(diagram.rows.flatMap((r) => (!isGap(r) && (r.state === "shuttle" || r.state === "closed") ? [r.id] : [])));
    setShuttleFocus({ stops: diagram.bus.map((id) => ({ id, change: !closed.has(id), corners: (corners.get(id) ?? []).map((c) => (c.note ? `${c.text} (${c.note})` : c.text)) })) });
    return () => setShuttleFocus(null);
  }, [diagram, corners]);
  // The map follows the walk: everything this step names (`StepMap`), and its stations framed.
  const onStep = useCallback((s: WalkStep | null, _kind: string, playing?: boolean, overview?: boolean) => {
    setFinished(s?.parts[0]?.key === "summary.from" && playing === false);
    if (!s) { setWalkFocus(null); return; }
    const m = s.map;
    setWalkFocus({
      ids: m.stations,
      corners: (m.bus ?? []).flatMap((b) => b.stops.flatMap((x) => (x.corner ? [{ id: x.station, text: x.corner }] : []))),
      bus: (m.bus ?? []).filter((b) => !b.shuttle).map((b) => b.route),
      map: m.passage ? { ...m, focus: overview ? undefined : m.focus, passage: { ...m.passage, playing, overview } } : m,
    });
  }, []);
  return <AskWalk key={alert.id + (answer ? "-reply" : "")} plan={plan} auto={auto}
    summary={Boolean(summary)} name="notice" mta={mta} onStep={onStep} onPick={onPick} />;
}
