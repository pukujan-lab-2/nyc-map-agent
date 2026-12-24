import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Footprints, LocateFixed, PersonStanding } from "lucide-react";
import { fetchWalkingRoute, type LngLat } from "@/lib/api/routing";
import { Button } from "@/components/ui/button";
import { startSharing, useSharedLocation } from "@/lib/geo/sharedLocation";
import { frameRestrooms } from "@/lib/map/mapCover";
import { getMapInstance } from "@/lib/map/mapInstance";
import { usePanel, type PanelContent } from "@/lib/store/PanelContext";
import { answerLine, loadAnswers, loadOptions, type AnswerSummary } from "./data";
import { useRestroomGo } from "./go";
import { floorLine } from "@/lib/restroomFloor";
import { metresBetween } from "./layers";
import { accessLine, listOrder, pickable, pickHeading, pickRestroom, rowHoursLine, type RestroomOption } from "./pick";
import { clearPickOnMap, showPickOnMap } from "./pickLayer";
import { RestroomKindIcon } from "./RestroomKindIcon";
import { RestroomPlace } from "./RestroomPlace";

type Phase = "locating" | "loading" | "ready" | "noLocation";

/** The sheet the home's Restroom button opens. */
export function pickPanel(): PanelContent {
  return { id: "restroom:pick", title: "Restroom", subtitle: "Open now, nearest first", snap: "half", details: <RestroomPick /> };
}

/**
 * What the last pick found, so Back from a restroom's card shows the list at
 * once instead of asking the router again. Kept two minutes, and only while
 * the rider is within 50 m of where it was asked; never stored.
 */
let lastPick: { here: LngLat; options: RestroomOption[]; answers: Record<string, AnswerSummary>; all: boolean; at: number } | null = null;
const KEEP_MS = 120_000;

function Row({ o, tag, answer, onOpen, onGo, onPreview, now }: { o: RestroomOption; tag?: string; answer?: AnswerSummary; onOpen: () => void; onGo: () => void; onPreview: () => void; now: Date }) {
  const can = pickable(o);
  const said = answerLine(answer, now);
  const where = floorLine(o.floor, { business: o.business ? o.name : undefined });
  const hours = rowHoursLine(o, now);
  return (
    <div className={`flex w-full items-center gap-1 rounded-xl ${can ? "" : "opacity-50"}`} data-testid="restroom-row">
      <button type="button" onClick={onOpen} className="flex min-h-14 min-w-0 flex-1 items-start gap-2.5 rounded-xl px-2 py-2 text-left hover:bg-muted">
        <RestroomKindIcon option={o} />
        <span className="min-w-0 flex-1 text-sm leading-snug">
          {tag ? <span className="block text-xs font-bold text-primary">{tag}</span> : null}
          <span className="block truncate font-semibold text-foreground">{o.name}</span>
          {where ? <span className="block text-xs text-foreground" data-testid="restroom-floor">{where}</span> : null}
          <span className="block text-xs text-muted-foreground">{accessLine(o)}</span>
          {hours ? <span className="block text-xs text-muted-foreground">{hours}</span> : null}
          {said ? <span className={`block text-xs ${said.warn ? "font-semibold text-[#FFB000]" : "text-emerald-300"}`}>{said.text}</span> : null}
        </span>
        <span className={`shrink-0 self-center tabular-nums text-foreground ${tag ? "text-lg" : "text-base"}`}><b>{o.minutes}</b> min</span>
      </button>
      {/* Apple and Google Maps put directions on each result: here, preview the walk in Street view, or walk now. */}
      {can ? (
        <span className="mr-1 flex shrink-0 gap-1.5">
          <Button type="button" size="icon" variant="secondary" className="h-11 w-11 rounded-full" aria-label={`Preview the walk to ${o.name} in Street view`} onClick={onPreview}>
            <PersonStanding className="h-5 w-5" aria-hidden="true" />
          </Button>
          <Button type="button" size="icon" className="h-11 w-11 rounded-full" aria-label={`Walk to ${o.name}`} onClick={onGo}>
            <Footprints className="h-5 w-5" aria-hidden="true" />
          </Button>
        </span>
      ) : <span className="mr-1 w-[94px] shrink-0" aria-hidden="true" />}
    </div>
  );
}

/**
 * Tapping Restroom (#249): the closest open restroom, public or business, by
 * walking time, with its walk drawn. A business also offers the closest free
 * public one when it is open and at most five minutes further. All restrooms
 * nearby lists the rest (closed ones greyed). Each row's round button walks
 * there at once; tapping the row opens that restroom's card.
 */
function RestroomPick() {
  const { walk, preview } = useRestroomGo();
  const { content, showPanel } = usePanel();
  const kept = lastPick && Date.now() - lastPick.at < KEEP_MS ? lastPick : null;
  const [phase, setPhase] = useState<Phase>(kept ? "ready" : "locating");
  const [here, setHere] = useState<LngLat | null>(kept?.here ?? null);
  const [options, setOptions] = useState<RestroomOption[]>(kept?.options ?? []);
  const [answers, setAnswers] = useState<Record<string, AnswerSummary>>(kept?.answers ?? {});
  const [all, setAll] = useState(kept?.all ?? false);
  const now = useMemo(() => new Date(), [options]); // eslint-disable-line react-hooks/exhaustive-deps

  // The tap is the gesture that may show the browser's location prompt. Another part of the app may
  // already be asking, so this follows the shared location's state rather than startSharing's answer.
  const shared = useSharedLocation();
  useEffect(() => {
    if (shared.status === "off") void startSharing();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const at = shared.status === "on" ? shared.coords : null;
  useEffect(() => {
    if (shared.status === "denied" || shared.status === "unavailable") setPhase((p) => (p === "locating" ? "noLocation" : p));
  }, [shared.status]);
  useEffect(() => {
    if (!at) return;
    // A kept list from somewhere else is not this rider's list.
    if (here && metresBetween([here.lon, here.lat], [at.lon, at.lat]) <= 50) return;
    setHere({ lon: at.lon, lat: at.lat });
    setOptions([]);
  }, [at]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!here || options.length) return;
    const ctrl = new AbortController();
    setPhase("loading");
    void (async () => {
      const list = await loadOptions(here, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setOptions(list);
      if (!pickRestroom(list).closest) setAll(true);
      setPhase("ready");
      void loadAnswers(list.map((o) => o.id)).then((a) => !ctrl.signal.aborted && setAnswers(a));
    })();
    return () => ctrl.abort();
  }, [here]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (here && options.length) lastPick = { here, options, answers, all, at: kept?.at ?? Date.now() };
  }, [here, options, answers, all]); // eslint-disable-line react-hooks/exhaustive-deps

  const { closest, free } = useMemo(() => pickRestroom(options, answers), [options, answers]);
  const heading = useMemo(() => pickHeading(options), [options]);
  const shown = all ? listOrder(options, answers) : [closest, free].filter((o): o is RestroomOption => o !== null);

  // The closest one's walk (a straight line until the router answers), and the shown restrooms, on the map with you.
  const [walkLine, setWalkLine] = useState<{ id: string; line: Array<[number, number]> } | null>(null);
  useEffect(() => {
    if (!here || !closest) return;
    const ctrl = new AbortController();
    fetchWalkingRoute(here, { lon: closest.lon, lat: closest.lat }, ctrl.signal)
      .then((r) => setWalkLine({ id: closest.id, line: r.coordinates }))
      .catch(() => {});
    return () => ctrl.abort();
  }, [here, closest?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const m = getMapInstance();
    if (!here || !m) return;
    const line = closest ? (walkLine?.id === closest.id ? walkLine.line : [[here.lon, here.lat], [closest.lon, closest.lat]] as Array<[number, number]>) : null;
    showPickOnMap(m, shown, closest?.id ?? null, line);
  }, [here, all, options, walkLine]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const m = getMapInstance();
    if (here && closest && m) frameRestrooms(m, [[here.lon, here.lat], [closest.lon, closest.lat]]);
  }, [here, closest?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Closing the sheet takes the walk and the icons away.
  useEffect(() => () => {
    const m = getMapInstance();
    if (m) clearPickOnMap(m);
  }, []);

  /** The restroom's card as the sheet's next view; Back returns to this list. */
  const openCard = (o: RestroomOption) => {
    if (!here) return;
    const prev = content;
    showPanel({
      id: `restroom:place:${o.id}`,
      title: o.name,
      subtitle: o.business ? "Restroom in this business" : "Public restroom",
      snap: "half",
      details: <RestroomPlace option={o} here={here} answer={answers[o.id]} />,
      onBack: () => window.setTimeout(() => showPanel(prev ?? pickPanel()), 0),
    });
  };

  if (phase === "noLocation") {
    return (
      <Button type="button" className="h-11 w-full gap-1.5 rounded-full" onClick={() => { setPhase("locating"); void startSharing(); }}>
        <LocateFixed className="h-4 w-4" aria-hidden="true" />
        Use my location
      </Button>
    );
  }
  if (phase !== "ready") return <p className="text-sm text-muted-foreground" role="status">{phase === "locating" ? "Finding you" : "Finding restrooms"}</p>;
  if (!options.length) return <p className="text-sm text-muted-foreground">No restrooms within a 25-minute walk.</p>;

  return (
    <div className="flex flex-col gap-2" data-testid="restroom-pick">
      {heading ? <p className="px-1 text-sm font-semibold text-foreground" data-testid="restroom-heading">{heading}</p> : null}
      <div className="flex flex-col gap-0.5" role="group" aria-label={all ? "All restrooms nearby" : "Closest open restroom"}>
        {shown.map((o, i) => {
          const prev = i > 0 ? shown[i - 1].open.status : null;
          const sep = all && prev
            ? o.open.status === "unknown" && prev === "open"
              ? ["restroom-unknown-heading", "Hours unknown"]
              : o.open.status === "closed" && prev !== "closed"
                ? ["restroom-closed-heading", "Closed now"]
                : null
            : null;
          return (
            <div key={o.id} className="contents">
              {sep ? <p data-testid={sep[0]} className="px-2 pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{sep[1]}</p> : null}
              <Row
                o={o}
                now={now}
                tag={all ? undefined : o === closest ? "Closest" : `Free, ${o.minutes - (closest?.minutes ?? 0)} min further`}
                answer={answers[o.id]}
                onOpen={() => openCard(o)}
                onGo={() => here && walk(o, here)}
                onPreview={() => here && preview(o, here)}
              />
            </div>
          );
        })}
      </div>
      {closest ? (
        <button type="button" className="flex min-h-10 items-center justify-between rounded-xl px-2.5 text-sm text-muted-foreground hover:bg-muted" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Fewer" : "All restrooms nearby"}
          {all ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
        </button>
      ) : null}
    </div>
  );
}
