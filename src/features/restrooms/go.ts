import { useCallback } from "react";
import type { LngLat } from "@/lib/api/routing";
import { useSharedLocation } from "@/lib/geo/sharedLocation";
import { useDataView } from "@/lib/store/DataViewContext";
import { useMapState } from "@/lib/store/MapStateContext";
import { usePanel } from "@/lib/store/PanelContext";
import { framingSpot, hasArrived, PREVIEW_ARRIVE_M, PREVIEW_FRAME_M, PREVIEW_FRAME_PITCH, setWalkTarget } from "./arrival";
import { metresBetween } from "./layers";
import type { RestroomOption } from "./pick";
import { clearWalk, saveWalk } from "@/lib/store/walkResume";
import { requestRestroomArrival, setRestroomArrived, type RestroomWalkTarget } from "@/lib/store/restroomWalk";
import { saveVisit } from "./visit";

const walkTargetOf = (o: RestroomOption | RestroomWalkTarget, preview: boolean): RestroomWalkTarget => ({
  id: o.id,
  name: o.name,
  lon: o.lon,
  lat: o.lat,
  business: o.business,
  floor: o.floor ?? null,
  address: o.address ?? null,
  googlePlaceId: o.googlePlaceId ?? null,
  open: o.open,
  fee: o.fee ?? null,
  membersOnly: o.membersOnly ?? false,
  preview,
});

/**
 * The two ways to set off for a restroom (#249): walk now with walking
 * guidance (a row's round button, or the card's Walk me there), or play the
 * walk at street level first (the card's Preview in Street view).
 * When the rider is already right next to or on top of it, jumps straight to
 * the exact-spot arrival card and zoom instead of routing and wiping it away.
 */
export function useRestroomGo(): {
  walk: (o: RestroomOption | RestroomWalkTarget, here: LngLat, startedAt?: number) => void;
  preview: (o: RestroomOption, here: LngLat) => void;
} {
  const { setRoutePoint, setFollowingRoute, clearRoute, beginRestroomTrip } = useDataView();
  const { flyTo, setChatOpen, startWalk, stopWalk } = useMapState();
  const { closePanel } = usePanel();
  const shared = useSharedLocation();
  const accuracy = shared.status === "on" ? (shared.accuracy ?? null) : null;
  const walk = useCallback(
    (o: RestroomOption | RestroomWalkTarget, here: LngLat, startedAt = Date.now()) => {
      const dist = metresBetween([here.lon, here.lat], [o.lon, o.lat]);
      if (hasArrived(dist, accuracy)) {
        const arrivedTarget = walkTargetOf(o, false);
        setWalkTarget(null);
        clearRoute();
        clearWalk();
        setChatOpen(false);
        stopWalk();
        setRestroomArrived(arrivedTarget);
        const phone = shared.status === "on" ? shared.coords : null;
        if (phone && hasArrived(metresBetween([phone.lon, phone.lat], [o.lon, o.lat]), accuracy)) {
          saveVisit({ id: o.id, name: o.name, lon: o.lon, lat: o.lat, arrivedAt: Date.now() });
        }
        requestRestroomArrival(arrivedTarget);
        return;
      }
      setWalkTarget({ ...o, preview: false });
      setRoutePoint("start", here);
      setRoutePoint("end", { lon: o.lon, lat: o.lat });
      setFollowingRoute(true);
      // Kept in this tab, so a reload picks the walk up again (walkResume.ts).
      saveWalk({ target: { id: o.id, name: o.name, lon: o.lon, lat: o.lat, business: o.business, floor: o.floor ?? null, address: o.address ?? null, googlePlaceId: o.googlePlaceId ?? null, open: o.open, fee: o.fee ?? null, membersOnly: o.membersOnly ?? false }, startedAt });
      setChatOpen(false);
      closePanel();
      stopWalk();
      flyTo({ lon: here.lon, lat: here.lat, zoom: 16 });
    },
    [accuracy, shared.status, shared.coords, setRoutePoint, setFollowingRoute, clearRoute, setChatOpen, closePanel, stopWalk, flyTo],
  );
  const preview = useCallback(
    (o: RestroomOption, here: LngLat) => {
      if (metresBetween([here.lon, here.lat], [o.lon, o.lat]) <= PREVIEW_ARRIVE_M) {
        const arrivedTarget = walkTargetOf(o, true);
        setWalkTarget(null);
        clearRoute();
        clearWalk();
        setRestroomArrived(arrivedTarget);
        startWalk({
          ...framingSpot(o, here, PREVIEW_FRAME_M),
          pitch: PREVIEW_FRAME_PITCH,
          lookAt: { lon: o.lon, lat: o.lat },
          exact: true,
        });
        requestRestroomArrival(arrivedTarget);
        return;
      }
      // The preview arrives too: Street view turns to the building and the card shows the store.
      setWalkTarget({ ...o, preview: true });
      closePanel();
      beginRestroomTrip(here, { lon: o.lon, lat: o.lat });
    },
    [clearRoute, startWalk, closePanel, beginRestroomTrip],
  );
  return { walk, preview };
}
