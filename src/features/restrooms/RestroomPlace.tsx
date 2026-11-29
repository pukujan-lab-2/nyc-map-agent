import { useEffect, useMemo, useState } from "react";
import { Footprints, Globe, Map as MapIcon, PersonStanding, Phone } from "lucide-react";
import { RestroomPhoto } from "@/components/RestroomPhoto";
import { Button } from "@/components/ui/button";
import { fetchWalkingRoute, type LngLat } from "@/lib/api/routing";
import { frameRestrooms } from "@/lib/map/mapCover";
import { getMapInstance } from "@/lib/map/mapInstance";
import { hoursLabel } from "@/lib/openHours";
import { floorLine, floorStep, levelName, shouldAskFloor } from "@/lib/restroomFloor";
import { answerLine, type AnswerSummary } from "./data";
import { safeUrl, telNumber, useRestroomGo } from "./go";
import { loadPlan, planBounds, showPlanOnMap, type IndoorPlan } from "./indoorLayer";
import { accessLine, type RestroomOption } from "./pick";
import { clearPickOnMap, showPickOnMap } from "./pickLayer";

/**
 * One restroom's card, opened by tapping its row in the pick (#249): when it
 * is open, the "may be customers only" warning or "Public · free", its floor,
 * what riders said, the street photo, and Walk me there and Preview in Street
 * view. Its walk is drawn on the map while the card is open.
 */
export function RestroomPlace({ option: o, here, answer }: { option: RestroomOption; here: LngLat; answer?: AnswerSummary }) {
  const { walk, preview } = useRestroomGo();
  const now = useMemo(() => new Date(), []);
  const said = answerLine(answer, now);
  const where = floorLine(o.floor, { business: o.business ? o.name : undefined });
  const site = o.business ? safeUrl(o.website) : null;
  const tel = o.business ? telNumber(o.phone) : null;
  const open = o.open.status === "open";
  const canGo = o.open.status !== "closed";
  // The rider's floor, only when they answered "Which floor are you on?"; kept in this card, never stored.
  const [myLevel, setMyLevel] = useState<number | null>(null);
  // The floor map: only where OpenStreetMap has the building's plan; the restroom's floor first.
  const [plan, setPlan] = useState<{ plan: IndoorPlan | null; level: number | null } | null>(null);
  const building = o.floor?.building?.plan ? o.floor.building : null;

  // Its walk (a straight line until the router answers) and its icon, with you in view.
  const [line, setLine] = useState<Array<[number, number]>>([[here.lon, here.lat], [o.lon, o.lat]]);
  useEffect(() => {
    const ctrl = new AbortController();
    fetchWalkingRoute(here, { lon: o.lon, lat: o.lat }, ctrl.signal).then((r) => setLine(r.coordinates)).catch(() => {});
    return () => ctrl.abort();
  }, [here, o.lon, o.lat]);
  useEffect(() => {
    const m = getMapInstance();
    if (m) showPickOnMap(m, [o], o.id, line);
  }, [o, line]);
  useEffect(() => {
    const m = getMapInstance();
    if (m) frameRestrooms(m, [[here.lon, here.lat], [o.lon, o.lat]]);
  }, [here, o.lon, o.lat]);
  useEffect(() => {
    const m = getMapInstance();
    if (m) showPlanOnMap(m, plan?.plan ?? null, plan?.level ?? null);
  }, [plan?.plan, plan?.level]);
  useEffect(() => () => {
    const m = getMapInstance();
    if (m) {
      clearPickOnMap(m);
      showPlanOnMap(m, null, null);
    }
  }, []);

  const toggleFloorMap = () => {
    if (!building) return;
    if (plan) return setPlan(null);
    const first = o.floor?.level ?? null;
    setPlan({ plan: null, level: first });
    void loadPlan(building.id).then((p) => {
      setPlan((cur) => (cur ? { plan: p, level: p && cur.level !== null && p.levels.includes(cur.level) ? cur.level : (p?.levels[0] ?? null) } : cur));
      const m = getMapInstance();
      const box = p ? planBounds(p) : [];
      if (m && box.length) frameRestrooms(m, box);
    });
  };

  return (
    <div className="flex flex-col gap-2.5" data-testid="restroom-place">
      <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium">
        <span className={open ? "rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-900" : "rounded-full bg-stone-200 px-2 py-0.5 text-stone-800"}>{hoursLabel(o.open, now)}</span>
        <span className={o.business ? "rounded-full bg-amber-100 px-2 py-0.5 text-amber-900" : "rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-900"}>{accessLine(o)}</span>
        <span className="tabular-nums text-foreground"><b>{o.minutes}</b> min walk</span>
      </div>
      {where ? <p className="text-sm text-foreground" data-testid="restroom-floor">{where}</p> : null}
      {said ? <p className={`text-sm ${said.warn ? "font-semibold text-amber-600 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400"}`}>{said.text}</p> : null}
      {o.address ? <p className="text-sm text-foreground">{o.address}</p> : null}
      {o.hours ? <p className="whitespace-pre-line text-xs text-muted-foreground">Hours: {o.hours}</p> : null}
      <div className="flex flex-col gap-2">
        <Button type="button" className="h-11 w-full gap-1.5 whitespace-nowrap rounded-full text-sm" disabled={!canGo} onClick={() => walk(o, here)}>
          <Footprints className="h-4 w-4" aria-hidden="true" />
          Walk me there
        </Button>
        <Button type="button" variant="secondary" className="h-11 w-full gap-1.5 whitespace-nowrap rounded-full text-sm" disabled={!canGo} onClick={() => preview(o, here)}>
          <PersonStanding className="h-4 w-4" aria-hidden="true" />
          Preview in Street view
        </Button>
      </div>
      {shouldAskFloor(o.floor, here) ? (
        myLevel !== null ? (
          <div className="rounded-xl bg-primary/10 px-3 py-2.5" data-testid="restroom-floor-step">
            <p className="text-base font-semibold text-foreground">{floorStep(o.floor, myLevel) ?? "It's on your floor"}</p>
            {o.floor?.near ? <p className="text-sm text-muted-foreground">Near {o.floor.near}</p> : null}
          </div>
        ) : (
          <div className="flex flex-col gap-1.5" data-testid="restroom-floor-ask">
            <p className="px-1 text-sm font-semibold text-foreground">Which floor are you on?</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Which floor are you on?">
              {o.floor?.building?.levels.map((l) => (
                <Button key={l} type="button" variant="secondary" className="h-9 rounded-full px-3.5 text-sm" onClick={() => setMyLevel(l)}>
                  {levelName(l)}
                </Button>
              ))}
            </div>
          </div>
        )
      ) : null}
      {building ? (
        <div className="flex flex-col gap-1.5" data-testid="restroom-floor-map">
          <Button type="button" variant="secondary" className="h-10 gap-1.5 rounded-full text-sm" aria-pressed={Boolean(plan)} onClick={toggleFloorMap}>
            <MapIcon className="h-4 w-4" aria-hidden="true" />
            Floor map
          </Button>
          {plan?.plan ? (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Floor">
              {plan.plan.levels.map((l) => (
                <Button key={l} type="button" variant={l === plan.level ? "default" : "secondary"} aria-pressed={l === plan.level} className="h-9 rounded-full px-3.5 text-sm" onClick={() => setPlan({ ...plan, level: l })}>
                  {levelName(l)}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {site || tel ? (
        <div className="flex flex-wrap gap-2">
          {site ? (
            <Button asChild type="button" size="sm" variant="outline" className="h-9 gap-1 text-xs">
              <a href={site} target="_blank" rel="noreferrer"><Globe className="h-3.5 w-3.5" aria-hidden="true" />Website</a>
            </Button>
          ) : null}
          {tel ? (
            <Button asChild type="button" size="sm" variant="outline" className="h-9 gap-1 text-xs">
              <a href={`tel:${tel}`}><Phone className="h-3.5 w-3.5" aria-hidden="true" />Call</a>
            </Button>
          ) : null}
        </div>
      ) : null}
      <RestroomPhoto lon={o.lon} lat={o.lat} name={o.name} address={o.address} placeId={o.googlePlaceId} photoId={o.business && o.googlePlaceId ? o.id : null} />
    </div>
  );
}
