import { useCallback, useEffect, useMemo } from "react";
import { draftAsk } from "@/lib/agent/askDraft";
import { tr, useAppLang } from "@/lib/i18n/appLang";
import { formatStationName } from "@/lib/streetName";
import { alertDiagram, isGap } from "./alertDiagram";
import { AskWalk, type AskChip, type AskPlan } from "./ask/AskWalk";
import { ASK_QUESTIONS } from "./ask/askSequence";
import { mtaWords, noticeAsk, noticeWalk, type TripMode, type WalkStep } from "./noticeWalk";
import { setShuttleFocus, setWalkFocus } from "./alertFocus";
import type { TransitAlert } from "./hooks";
import type { StaticSystem } from "./model";
import { noticeTrip, playNoticeTrip } from "./noticeTrip";

/**
 * An open service notice, as a walk that asks (owner approved `docs/design/notice-ask-preview.html`, 2026-11-28):
 * it reads itself out, what changed, who it leaves alone and when, once, while the map flies to what each step
 * names. Then "Where are you going?" with a chip per skipped stop, "Leaving from one of these" for getting on there,
 * and "Somewhere else", which starts a trip in the Ask box with the notice named. A chip plays only that stop's
 * steps. The MTA's own words sit behind (i). `stop` puts that station's chip first when the walk opens from it.
 */
export default function NoticeDiagram({ alert, sys, route, auto, stop }: { alert: TransitAlert; sys: StaticSystem | undefined; route: string; auto: boolean; stop?: string }) {
  const lang = useAppLang();
  const diagram = useMemo(() => alertDiagram(alert, sys, route), [alert, sys, route]);
  const mta = useMemo(() => mtaWords(alert), [alert]);
  const plan = useMemo<AskPlan<WalkStep>>(() => {
    const ask = noticeAsk(alert, sys, route);
    const name = (id: string) => formatStationName(String(sys?.stations.features.find((f) => f.properties.id === id)?.properties.name ?? id));
    const order = stop && ask.stops.includes(stop) ? [stop, ...ask.stops.filter((x) => x !== stop)] : ask.stops;
    const side = (mode: TripMode): AskChip<WalkStep>[] => order.map((id) => ({ key: `${id}|${mode}`, label: name(id), translate: false, steps: ask.alternative(id, mode) })).filter((c) => c.steps.length);
    const to = side("off"), from = side("on");
    // Nothing to ask (no stop has steps of its own): the whole walk, the MTA's advice too.
    if (!to.length) return { overview: ask.stops.length ? noticeWalk(alert, sys, route, null).steps : ask.overview, sides: [] };
    if (!from.length) return { overview: ask.overview, sides: [{ key: "to", question: ASK_QUESTIONS.where, chips: to }] };
    return {
      overview: ask.overview,
      sides: [
        { key: "to", question: ASK_QUESTIONS.where, chips: [...to, { key: "leaving", label: "Leaving from one of these", side: "from" }] },
        { key: "from", question: ASK_QUESTIONS.from, chips: [...from, { key: "going", label: "Going to one of these", side: "to" }] },
      ],
    };
  }, [alert, sys, route, stop]);
  // "Somewhere else": the notice's first line, then the start of a trip for the rider to finish.
  const lead = plan.overview[0]?.text ?? "";
  const onElsewhere = useCallback(() => draftAsk(`${lead.split(/(?<=[.!?])\s/)[0]} ${tr(lang, "planPrefix")}`), [lead, lang]);
  // An alternative that leaves the station (a walk or a bus) plays as a trip, in 3D and Street; one that stays on
  // the line keeps this walk (owner, 2026-11-28).
  const onPick = useCallback((key: string, steps: WalkStep[]) => {
    if (!sys || !noticeTrip(steps, sys)) return false;
    void playNoticeTrip(steps, sys, { id: `notice:${alert.id}:${key}` });
    return true;
  }, [sys, alert.id]);
  // A shuttle notice: the bus's line and every stop stay on the map while the notice is open.
  const corners = useMemo(() => new Map((diagram?.rows ?? []).flatMap((r) => (!isGap(r) && r.corners ? [[r.id, r.corners] as const] : []))), [diagram]);
  useEffect(() => {
    if (!diagram?.bus) return;
    const closed = new Set(diagram.rows.flatMap((r) => (!isGap(r) && (r.state === "shuttle" || r.state === "closed") ? [r.id] : [])));
    setShuttleFocus({ stops: diagram.bus.map((id) => ({ id, change: !closed.has(id), corners: (corners.get(id) ?? []).map((c) => (c.note ? `${c.text} (${c.note})` : c.text)) })) });
    return () => setShuttleFocus(null);
  }, [diagram, corners]);
  // The map follows the walk: everything this step names (`StepMap`), and its stations framed.
  const onStep = useCallback((s: WalkStep | null) => {
    if (!s) { setWalkFocus(null); return; }
    const m = s.map;
    setWalkFocus({
      ids: m.stations,
      corners: (m.bus ?? []).flatMap((b) => b.stops.flatMap((x) => (x.corner ? [{ id: x.station, text: x.corner }] : []))),
      bus: (m.bus ?? []).filter((b) => !b.shuttle).map((b) => b.route),
      map: m,
    });
  }, []);
  return <AskWalk plan={plan} auto={auto} name="notice" mta={mta} onStep={onStep} onElsewhere={plan.sides.length ? onElsewhere : undefined} onPick={onPick} />;
}
