import { useEffect, useMemo, useState } from "react";
import { Clock, ExternalLink, Footprints, Map as MapIcon, PersonStanding } from "lucide-react";
import { RestroomPhoto } from "@/components/RestroomPhoto";
import { Button } from "@/components/ui/button";
import { fetchWalkingRoute, type LngLat } from "@/lib/api/routing";
import { googleMapsLink } from "@/lib/geo/mapsLink";
import { frameRestrooms } from "@/lib/map/mapCover";
import { getMapInstance } from "@/lib/map/mapInstance";
import { hoursLabel } from "@/lib/openHours";
import { floorLine, floorStep, levelName, shouldAskFloor } from "@/lib/restroomFloor";
import { answerLine, type AnswerSummary } from "./data";
import { useRestroomGo } from "./go";
import { loadPlan, planBounds, showPlanOnMap, type IndoorPlan } from "./indoorLayer";
import { accessLine, formatWalkTime, isRightHere, type RestroomOption } from "./pick";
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
  const open = o.open.status === "open";
  const unknown = o.open.status === "unknown";
  const canGo = o.open.status !== "closed";
  const mapHref = googleMapsLink({ name: o.name, address: o.address, lon: o.lon, lat: o.lat, placeId: o.googlePlaceId });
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
        {unknown ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-[#FFB000]/60 bg-[#2A1F08] px-2.5 py-0.5 font-semibold text-[#FFB000]" data-testid="restroom-unverified-badge">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {o.open.reason === "missing" ? "Hours unverified" : hoursLabel(o.open, now)}
          </span>
        ) : (
          <span className={open ? "rounded-full bg-[#006B3F] px-2.5 py-0.5 text-white" : "rounded-full bg-[#C8102E] px-2.5 py-0.5 text-white"}>{hoursLabel(o.open, now)}</span>
        )}
        <span className={unknown ? "rounded-full bg-[#262626] px-2.5 py-0.5 text-[#E5E5E5]" : o.business ? "rounded-full bg-[#F7B500] px-2.5 py-0.5 font-semibold text-[#0B0B0B]" : "rounded-full bg-[#006B3F] px-2.5 py-0.5 text-white"}>{accessLine(o)}</span>
        <span className="tabular-nums text-foreground">{isRightHere(o) ? <b>{formatWalkTime(o)}</b> : <><b>{o.minutes}</b> min walk</>}</span>
      </div>
      {unknown ? <p className="text-sm text-muted-foreground" data-testid="restroom-unverified-note">We don&apos;t have live hours for this spot yet. Check Google Maps before walking over.</p> : null}
      {where ? <p className="text-sm text-foreground" data-testid="restroom-floor">{where}</p> : null}
      {said ? <p className={`text-sm ${said.warn ? "font-semibold text-[#FFB000]" : "text-emerald-300"}`}>{said.text}</p> : null}
      {o.address ? <p className="text-sm text-foreground">{o.address}</p> : null}
      {o.hours ? <p className="whitespace-pre-line text-xs text-muted-foreground">Hours: {o.hours}</p> : null}
      {unknown ? (
        <div className="flex flex-col gap-2">
          <a
            href={mapHref}
            target="_blank"
            rel="noreferrer"
            data-testid="restroom-google-maps"
            className="inline-flex h-11 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            Check hours on Google Maps
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="secondary" className="h-11 w-full gap-1.5 whitespace-nowrap rounded-full px-3 text-sm" onClick={() => walk(o, here)}>
              <Footprints className="h-4 w-4" aria-hidden="true" />
              Walk anyway
            </Button>
            <Button type="button" variant="secondary" className="h-11 w-full gap-1.5 whitespace-nowrap rounded-full px-3 text-sm" onClick={() => preview(o, here)}>
              <PersonStanding className="h-4 w-4" aria-hidden="true" />
              Preview walk
            </Button>
          </div>
        </div>
      ) : (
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
      )}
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
      <RestroomPhoto lon={o.lon} lat={o.lat} name={o.name} address={o.address} placeId={o.googlePlaceId} photoId={o.business && o.googlePlaceId ? o.id : null} hideMapLink={unknown} />
    </div>
  );
}
