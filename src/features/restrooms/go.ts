import { useCallback } from "react";
import type { LngLat } from "@/lib/api/routing";
import { useDataView } from "@/lib/store/DataViewContext";
import { useMapState } from "@/lib/store/MapStateContext";
import { usePanel } from "@/lib/store/PanelContext";
import { setWalkTarget } from "./arrival";
import type { RestroomOption } from "./pick";
import type { RestroomWalkTarget } from "@/lib/store/restroomWalk";
import { saveWalk } from "@/lib/store/walkResume";

/**
 * The two ways to set off for a restroom (#249): walk now with walking
 * guidance (a row's round button, or the card's Walk me there), or play the
 * walk at street level first (the card's Preview in Street view).
 */
export function useRestroomGo(): {
  walk: (o: RestroomOption | RestroomWalkTarget, here: LngLat, startedAt?: number) => void;
  preview: (o: RestroomOption, here: LngLat) => void;
} {
  const { setRoutePoint, setFollowingRoute, beginRestroomTrip } = useDataView();
  const { flyTo, setChatOpen, stopWalk } = useMapState();
  const { closePanel } = usePanel();
  const walk = useCallback(
    (o: RestroomOption | RestroomWalkTarget, here: LngLat, startedAt = Date.now()) => {
      setWalkTarget({ ...o, preview: false });
      setRoutePoint("start", here);
      setRoutePoint("end", { lon: o.lon, lat: o.lat });
      setFollowingRoute(true);
      // Kept in this tab, so a reload picks the walk up again (walkResume.ts).
      saveWalk({ target: { id: o.id, name: o.name, lon: o.lon, lat: o.lat, business: o.business, floor: o.floor ?? null, address: o.address ?? null, googlePlaceId: o.googlePlaceId ?? null, open: o.open, fee: o.fee ?? null }, startedAt });
      setChatOpen(false);
      closePanel();
      stopWalk();
      flyTo({ lon: here.lon, lat: here.lat, zoom: 16 });
    },
    [setRoutePoint, setFollowingRoute, setChatOpen, closePanel, stopWalk, flyTo],
  );
  const preview = useCallback(
    (o: RestroomOption, here: LngLat) => {
      // The preview arrives too: Street view turns to the building and the card shows the store.
      setWalkTarget({ ...o, preview: true });
      closePanel();
      beginRestroomTrip(here, { lon: o.lon, lat: o.lat });
    },
    [closePanel, beginRestroomTrip],
  );
  return { walk, preview };
}
