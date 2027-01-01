import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Footprints, Map as MapIcon, MapPin, PersonStanding } from "lucide-react";
import { RestroomPhoto } from "@/components/RestroomPhoto";
import { Button } from "@/components/ui/button";
import { reverseAddress } from "@/lib/api/geosearch";
import { googleMapsLink } from "@/lib/geo/mapsLink";
import { sharedCoords, startSharing, useSharedLocation } from "@/lib/geo/sharedLocation";
import { frameRestrooms } from "@/lib/map/mapCover";
import { getMapInstance } from "@/lib/map/mapInstance";
import { hoursLabel, stateAt } from "@/lib/openHours";
import { useMapState } from "@/lib/store/MapStateContext";
import type { RestroomWalkTarget } from "@/lib/store/restroomWalk";
import { floorStep, levelName } from "@/lib/restroomFloor";
import { FRAME_M, framingSpot, nearbyDirectionText, PREVIEW_FRAME_PITCH } from "./arrival";
import { useRestroomGo } from "./go";
import { loadPlan, planBounds, showPlanOnMap, type IndoorPlan } from "./indoorLayer";
import { metresBetween } from "./layers";
import type { RestroomOption } from "./pick";
import { clearPickOnMap, showPickOnMap } from "./pickLayer";

/**
 * When a walk or preview ends at a restroom (#249, #417, #425): keeps the exact
 * spot pinned and zoomed in on the map, names which direction and distance from
 * you, offers Street view and Google Maps, and keeps the indoor floor map handy.
 */
export function ArrivalCard({ restroom }: { restroom: RestroomWalkTarget }) {
  const { walk } = useRestroomGo();
  const { walking, startWalk } = useMapState();
  const shared = useSharedLocation();
  const here = shared.status === "on" ? shared.coords : null;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [plan, setPlan] = useState<{ plan: IndoorPlan | null; level: number | null } | null>(null);
  const goTo = floorStep(restroom.floor);
  const building = restroom.floor?.building?.plan ? restroom.floor.building : null;
  const now = useMemo(() => new Date(), []);
  const open = stateAt(restroom.open, now);
  const exactSpot = !restroom.preview && here ? nearbyDirectionText(here, restroom) : null;
  const found = useQuery({
    queryKey: ["restroom-address", restroom.lon.toFixed(5), restroom.lat.toFixed(5)],
    queryFn: () => reverseAddress(restroom.lon, restroom.lat).catch(() => null),
    enabled: Boolean(restroom.preview && !restroom.address && !restroom.googlePlaceId),
    staleTime: Infinity,
    retry: false,
  });
  const googleHref = googleMapsLink({
    name: restroom.name,
    address: restroom.address ?? found.data ?? null,
    lon: restroom.lon,
    lat: restroom.lat,
    placeId: restroom.googlePlaceId,
  });
  const pinOption = useMemo<RestroomOption>(
    () => ({
      id: restroom.id,
      name: restroom.name,
      business: restroom.business,
      kind: restroom.business ? "shop" : "public",
      brandWikidata: null,
      lon: restroom.lon,
      lat: restroom.lat,
      open,
      hours: null,
      fee: restroom.fee ?? null,
      address: restroom.address ?? null,
      phone: null,
      website: null,
      minutes: 0,
      googlePlaceId: restroom.googlePlaceId ?? null,
      floor: restroom.floor ?? null,
    }),
    [restroom, open],
  );
  // Keep the arrived restroom pinned with a tight building-level zoom when viewing the 2D map.
  const connector = here && metresBetween([here.lon, here.lat], [restroom.lon, restroom.lat]) >= 4
    ? ([[here.lon, here.lat], [restroom.lon, restroom.lat]] as Array<[number, number]>)
    : null;
  useEffect(() => {
    if (walking) return;
    const m = getMapInstance();
    if (!m) return;
    showPickOnMap(m, [pinOption], restroom.id, connector);
  }, [walking, pinOption, restroom.id, here?.lon, here?.lat]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (walking) return;
    const m = getMapInstance();
    if (!m) return;
    frameRestrooms(m, here ? [[here.lon, here.lat], [restroom.lon, restroom.lat]] : [[restroom.lon, restroom.lat]]);
  }, [walking, restroom.id, restroom.lon, restroom.lat, here?.lon, here?.lat]); // eslint-disable-line react-hooks/exhaustive-deps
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
    const first = restroom.floor?.level ?? null;
    setPlan({ plan: null, level: first });
    void loadPlan(building.id).then((p) => {
      setPlan((cur) => (cur ? { plan: p, level: p && cur.level !== null && p.levels.includes(cur.level) ? cur.level : (p?.levels[0] ?? null) } : cur));
      const m = getMapInstance();
      const box = p ? planBounds(p) : [];
      if (m && box.length) frameRestrooms(m, box);
    });
  };
  const lookInStreetView = () => {
    const eye = here ?? { lon: restroom.lon, lat: restroom.lat };
    startWalk({
      ...framingSpot(restroom, eye, FRAME_M),
      pitch: PREVIEW_FRAME_PITCH,
      lookAt: { lon: restroom.lon, lat: restroom.lat },
      exact: true,
    });
  };
  const startWalking = () => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    void (async () => {
      try {
        // Always use real GPS here — never the simulated Street View eye sitting in front of the shop.
        const coords = sharedCoords() ?? (await startSharing());
        if (!coords) {
          setNote("Turn on location to walk there, or use Google Maps.");
          return;
        }
        walk(restroom, coords);
      } finally {
        setBusy(false);
      }
    })();
  };
  return (
    <div className="flex flex-col gap-2.5" data-testid="restroom-arrival">
      {exactSpot ? (
        <p className="text-sm font-semibold text-foreground" data-testid="restroom-exact-spot">{exactSpot}</p>
      ) : null}
      {restroom.address ? <p className="text-sm text-foreground">{restroom.address}</p> : null}
      {goTo ? (
        <div className="rounded-xl bg-primary/10 px-3 py-2.5" data-testid="restroom-floor-step">
          <p className="text-base font-semibold text-foreground">{goTo}</p>
          {restroom.floor?.near ? <p className="text-sm text-muted-foreground">Near {restroom.floor.near}</p> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium">
        <span className={open.status === "open" ? "rounded-full bg-[#006B3F] px-2.5 py-0.5 text-white" : open.status === "closed" ? "rounded-full bg-[#C8102E] px-2.5 py-0.5 text-white" : "rounded-full bg-[#262626] px-2.5 py-0.5 text-[#E5E5E5]"}>{hoursLabel(open, now)}</span>
        <span className={restroom.business ? "rounded-full bg-[#F7B500] px-2.5 py-0.5 font-semibold text-[#0B0B0B]" : "rounded-full bg-[#006B3F] px-2.5 py-0.5 text-white"}>{restroom.membersOnly ? "May be members only" : restroom.business ? "May be customers only" : restroom.fee === true ? "Public · fee" : "Public · free"}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {restroom.preview ? (
          <Button type="button" className="h-9 gap-1.5 rounded-full px-3.5 text-xs font-semibold" disabled={busy} onClick={startWalking}>
            <Footprints className="h-3.5 w-3.5" aria-hidden="true" />
            Walk
          </Button>
        ) : !walking ? (
          <Button type="button" variant="secondary" className="h-9 gap-1.5 rounded-full px-3.5 text-xs font-semibold" onClick={lookInStreetView}>
            <PersonStanding className="h-3.5 w-3.5" aria-hidden="true" />
            Look in Street view
          </Button>
        ) : null}
        <a href={googleHref} target="_blank" rel="noreferrer" data-testid="arrival-google-maps"
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-semibold text-foreground hover:bg-muted">
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          Google Maps
        </a>
      </div>
      {building ? (
        <div className="flex flex-col gap-1.5" data-testid="restroom-floor-map">
          <Button type="button" variant="secondary" className="h-9 gap-1.5 rounded-full text-xs font-semibold" aria-pressed={Boolean(plan)} onClick={toggleFloorMap}>
            <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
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
      {note ? <p className="text-xs text-[#FFB000]" data-testid="arrival-walk-note">{note}</p> : null}
      <RestroomPhoto
        lon={restroom.lon}
        lat={restroom.lat}
        name={restroom.name}
        address={restroom.address}
        placeId={restroom.googlePlaceId}
        photoId={restroom.business && restroom.googlePlaceId ? restroom.id : null}
        hideMapLink={true}
      />
    </div>
  );
}
