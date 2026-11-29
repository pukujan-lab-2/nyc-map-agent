import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronUp, Footprints, LocateFixed, Map as MapIcon, PersonStanding } from "lucide-react";
import { fetchWalkingRoute, type LngLat } from "@/lib/api/routing";
import { Button } from "@/components/ui/button";
import { startSharing, useSharedLocation } from "@/lib/geo/sharedLocation";
import { frameRestrooms } from "@/lib/map/mapCover";
import { getMapInstance } from "@/lib/map/mapInstance";
import { useDataView } from "@/lib/store/DataViewContext";
import { useMapState } from "@/lib/store/MapStateContext";
import { usePanel } from "@/lib/store/PanelContext";
import { setWalkTarget } from "./arrival";
import { answerLine, loadAnswers, loadOptions, type AnswerSummary } from "./data";
import { hoursLabel } from "@/lib/openHours";
import { floorLine, floorStep, levelName, shouldAskFloor } from "@/lib/restroomFloor";
import { accessLine, listOrder, pickable, pickHeading, pickRestroom, type RestroomOption } from "./pick";
import { loadPlan, planBounds, showPlanOnMap, type IndoorPlan } from "./indoorLayer";
import { clearPickOnMap, showPickOnMap } from "./pickLayer";
import { RestroomKindIcon } from "./RestroomKindIcon";

type Phase = "locating" | "loading" | "ready" | "noLocation";

function Row({ o, tag, picked, answer, onPick, now }: { o: RestroomOption; tag?: string; picked: boolean; answer?: AnswerSummary; onPick: () => void; now: Date }) {
  const can = pickable(o);
  const said = answerLine(answer, now);
  const where = floorLine(o.floor, { business: o.business ? o.name : undefined });
  return (
    <button
      type="button"
      disabled={!can}
      aria-pressed={picked}
      onClick={onPick}
      data-testid="restroom-row"
      className={`flex min-h-14 w-full items-start gap-3 rounded-xl px-2.5 py-2 text-left ${picked ? "bg-primary/10" : "hover:bg-muted"} ${can ? "" : "opacity-50"}`}
    >
      <RestroomKindIcon option={o} />
      <span className="min-w-0 flex-1 text-sm leading-snug">
        {tag ? <span className="block text-xs font-bold text-primary">{tag}</span> : null}
        <span className="block truncate font-semibold text-foreground">{o.name}</span>
        {where ? <span className="block text-xs text-foreground" data-testid="restroom-floor">{where}</span> : null}
        <span className="block text-xs text-muted-foreground">{accessLine(o)}</span>
        <span className="block text-xs text-muted-foreground">{hoursLabel(o.open, now)}</span>
        {said ? <span className={`block text-xs ${said.warn ? "font-semibold text-amber-600 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400"}`}>{said.text}</span> : null}
      </span>
      <span className={`shrink-0 tabular-nums text-foreground ${tag ? "text-xl" : "text-base"}`}><b>{o.minutes}</b> min</span>
      <span className="flex h-6 w-5 shrink-0 items-center text-primary">{picked ? <Check className="h-5 w-5" aria-label="Picked" /> : null}</span>
    </button>
  );
}

/**
 * Tapping Restroom (#249): the closest open restroom, public or business, by
 * walking time, with its route drawn. A business also offers the closest
 * free public one when it is open and at most five minutes further. All
 * restrooms nearby lists the rest (closed ones greyed, not pickable).
 */
export function RestroomPick() {
  const { setRoutePoint, setFollowingRoute, beginRestroomTrip } = useDataView();
  const { flyTo, setChatOpen } = useMapState();
  const { closePanel } = usePanel();
  const [phase, setPhase] = useState<Phase>("locating");
  const [here, setHere] = useState<LngLat | null>(null);
  const [options, setOptions] = useState<RestroomOption[]>([]);
  const [answers, setAnswers] = useState<Record<string, AnswerSummary>>({});
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  // The rider's floor, only when they answered "Which floor are you on?"; kept in this sheet, never stored.
  const [myLevel, setMyLevel] = useState<{ id: string; level: number } | null>(null);
  // The floor map: only where OpenStreetMap has the building's plan; the restroom's floor first.
  const [plan, setPlan] = useState<{ id: string; plan: IndoorPlan | null; level: number | null } | null>(null);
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
    if (!at || here) return;
    setHere({ lon: at.lon, lat: at.lat });
  }, [at, here]);

  useEffect(() => {
    if (!here) return;
    const ctrl = new AbortController();
    setPhase("loading");
    void (async () => {
      const list = await loadOptions(here, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setOptions(list);
      const { closest } = pickRestroom(list);
      setPickedId(closest?.id ?? null);
      if (!closest) setAll(true);
      setPhase("ready");
      void loadAnswers(list.map((o) => o.id)).then((a) => !ctrl.signal.aborted && setAnswers(a));
    })();
    return () => ctrl.abort();
  }, [here]);

  const { closest, free } = useMemo(() => pickRestroom(options), [options]);
  const heading = useMemo(() => pickHeading(options), [options]);
  const picked = options.find((o) => o.id === pickedId) ?? null;
  const shown = all ? listOrder(options) : [closest, free].filter((o): o is RestroomOption => o !== null);

  // The picked restroom's walk (a straight line until the router answers), and the shown restrooms, on the map with you.
  const [walkLine, setWalkLine] = useState<{ id: string; line: Array<[number, number]> } | null>(null);
  useEffect(() => {
    if (!here || !picked) return;
    const ctrl = new AbortController();
    fetchWalkingRoute(here, { lon: picked.lon, lat: picked.lat }, ctrl.signal)
      .then((r) => setWalkLine({ id: picked.id, line: r.coordinates }))
      .catch(() => {});
    return () => ctrl.abort();
  }, [here, picked?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const m = getMapInstance();
    if (!here || !m) return;
    const line = picked ? (walkLine?.id === picked.id ? walkLine.line : [[here.lon, here.lat], [picked.lon, picked.lat]] as Array<[number, number]>) : null;
    showPickOnMap(m, shown, pickedId, line);
  }, [here, pickedId, all, options, walkLine]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const m = getMapInstance();
    if (here && picked && m) frameRestrooms(m, [[here.lon, here.lat], [picked.lon, picked.lat]]);
  }, [here, pickedId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Closing the sheet takes the walk, the icons and any floor plan away.
  useEffect(() => () => {
    const m = getMapInstance();
    if (m) {
      clearPickOnMap(m);
      showPlanOnMap(m, null, null);
    }
  }, []);

  const building = picked?.floor?.building?.plan ? picked.floor.building : null;
  const planShown = plan && plan.id === building?.id ? plan : null;
  useEffect(() => {
    const m = getMapInstance();
    if (m) showPlanOnMap(m, planShown?.plan ?? null, planShown?.level ?? null);
  }, [planShown?.plan, planShown?.level]);
  const toggleFloorMap = () => {
    if (!building || !picked) return;
    if (planShown) return setPlan(null);
    const first = picked.floor?.level ?? null;
    setPlan({ id: building.id, plan: null, level: first });
    void loadPlan(building.id).then((p) => {
      setPlan((cur) => (cur?.id === building.id ? { ...cur, plan: p, level: p && cur.level !== null && p.levels.includes(cur.level) ? cur.level : (p?.levels[0] ?? null) } : cur));
      const m = getMapInstance();
      const box = p ? planBounds(p) : [];
      if (m && box.length) frameRestrooms(m, box);
    });
  };

  const walk = () => {
    if (!here || !picked) return;
    setWalkTarget(picked);
    setRoutePoint("start", here);
    setRoutePoint("end", { lon: picked.lon, lat: picked.lat });
    setFollowingRoute(true);
    setChatOpen(false);
    closePanel();
    flyTo({ lon: here.lon, lat: here.lat, zoom: 16 });
  };
  const preview = () => {
    if (!here || !picked) return;
    closePanel();
    beginRestroomTrip(here, { lon: picked.lon, lat: picked.lat });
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
        {shown.map((o) => (
          <Row
            key={o.id}
            o={o}
            now={now}
            tag={all ? undefined : o === closest ? "Closest" : `Free, ${o.minutes - (closest?.minutes ?? 0)} min further`}
            picked={o.id === pickedId}
            answer={answers[o.id]}
            onPick={() => setPickedId(o.id)}
          />
        ))}
      </div>
      {picked && shouldAskFloor(picked.floor, here) ? (
        myLevel?.id === picked.id ? (
          <div className="rounded-xl bg-primary/10 px-3 py-2.5" data-testid="restroom-floor-step">
            <p className="text-base font-semibold text-foreground">{floorStep(picked.floor, myLevel.level) ?? "It's on your floor"}</p>
            {picked.floor?.near ? <p className="text-sm text-muted-foreground">Near {picked.floor.near}</p> : null}
          </div>
        ) : (
          <div className="flex flex-col gap-1.5" data-testid="restroom-floor-ask">
            <p className="px-1 text-sm font-semibold text-foreground">Which floor are you on?</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Which floor are you on?">
              {picked.floor?.building?.levels.map((l) => (
                <Button key={l} type="button" variant="secondary" className="h-9 rounded-full px-3.5 text-sm" onClick={() => setMyLevel({ id: picked.id, level: l })}>
                  {levelName(l)}
                </Button>
              ))}
            </div>
          </div>
        )
      ) : null}
      {building ? (
        <div className="flex flex-col gap-1.5" data-testid="restroom-floor-map">
          <Button type="button" variant="secondary" className="h-10 gap-1.5 rounded-full text-sm" aria-pressed={Boolean(planShown)} onClick={toggleFloorMap}>
            <MapIcon className="h-4 w-4" aria-hidden="true" />
            Floor map
          </Button>
          {planShown?.plan ? (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Floor">
              {planShown.plan.levels.map((l) => (
                <Button key={l} type="button" variant={l === planShown.level ? "default" : "secondary"} aria-pressed={l === planShown.level} className="h-9 rounded-full px-3.5 text-sm" onClick={() => setPlan({ ...planShown, level: l })}>
                  {levelName(l)}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" className="h-11 gap-1.5 rounded-full text-sm" disabled={!picked} onClick={walk}>
          <Footprints className="h-4 w-4" aria-hidden="true" />
          Walk me there
        </Button>
        <Button type="button" variant="secondary" className="h-auto min-h-11 gap-1.5 whitespace-normal rounded-full py-1.5 text-sm leading-tight" disabled={!picked} onClick={preview}>
          <PersonStanding className="h-4 w-4" aria-hidden="true" />
          Preview in Street view
        </Button>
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
