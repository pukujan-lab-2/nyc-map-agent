import { useCallback } from "react";
import type { LngLat } from "@/lib/api/routing";
import { useDataView } from "@/lib/store/DataViewContext";
import { useMapState } from "@/lib/store/MapStateContext";
import { usePanel } from "@/lib/store/PanelContext";
import { setWalkTarget } from "./arrival";
import type { RestroomOption } from "./pick";

/**
 * The two ways to set off for a restroom (#249): walk now with walking
 * guidance (a row's round button, or the card's Walk me there), or play the
 * walk at street level first (the card's Preview in Street view).
 */
export function useRestroomGo(): { walk: (o: RestroomOption, here: LngLat) => void; preview: (o: RestroomOption, here: LngLat) => void } {
  const { setRoutePoint, setFollowingRoute, beginRestroomTrip } = useDataView();
  const { flyTo, setChatOpen } = useMapState();
  const { closePanel } = usePanel();
  const walk = useCallback(
    (o: RestroomOption, here: LngLat) => {
      setWalkTarget(o);
      setRoutePoint("start", here);
      setRoutePoint("end", { lon: o.lon, lat: o.lat });
      setFollowingRoute(true);
      setChatOpen(false);
      closePanel();
      flyTo({ lon: here.lon, lat: here.lat, zoom: 16 });
    },
    [setRoutePoint, setFollowingRoute, setChatOpen, closePanel, flyTo],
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

/** Only http(s) links leave the app. */
export function safeUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

/** The first number in an OSM phone tag, digits and + only, for a tel: link. */
export function telNumber(phone: string | null | undefined): string | null {
  const first = phone?.split(/[;,]/)[0].replace(/[^\d+]/g, "");
  return first ? first : null;
}
