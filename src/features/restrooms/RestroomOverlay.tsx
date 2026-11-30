import { useEffect, useRef, useState } from "react";
import { useSharedLocation } from "@/lib/geo/sharedLocation";
import { useDataView } from "@/lib/store/DataViewContext";
import { useMapState } from "@/lib/store/MapStateContext";
import { usePanel } from "@/lib/store/PanelContext";
import { onRestroomPick } from "@/lib/store/restroomPick";
import { bearingTo, framingSpot, hasArrived, setWalkTarget, useWalkTarget } from "./arrival";
import { setRestroomArrived } from "@/lib/store/restroomWalk";
import { walkEye } from "@/lib/map/walkEye";
import { ArrivalQuestion } from "./ArrivalQuestion";
import { metresBetween } from "./layers";
import { pickPanel } from "./RestroomPick";

/** A Street view walk that stops this close to the restroom steps on to the storefront. */
const LAST_STEPS_M = 60;
/** Where Street view stands to look at the storefront. */
const STAND_M = 12;

/** Panel ids this overlay opens (the module's panel prefix is "restroom:"); the pick is "restroom:pick". */
const arrivalPanel = (id: string) => `restroom:arrived:${id}`;

/**
 * Renders nothing. Opens the restroom pick when the home's Restroom button
 * asks (src/lib/store/restroomPick.ts), and asks the arrival question when a
 * walk to a restroom gets within about 25 m of the restroom itself: the
 * phone's own location on a real walk, the camera in Street view, which then
 * turns to face the building. The end of the route is not the restroom.
 */
export default function RestroomOverlay() {
  const { showPanel } = usePanel();
  const { followingRoute, routeEnd, clearRoute } = useDataView();
  const { walking, startWalk } = useMapState();
  const shared = useSharedLocation();
  const target = useWalkTarget();
  const wasFollowing = useRef(false);

  useEffect(
    () => onRestroomPick(() => showPanel(pickPanel())),
    [showPanel],
  );

  // In Street view the camera is where the rider stands; the walk loop moves it without telling React, so look twice a second.
  const [eye, setEye] = useState<{ lon: number; lat: number } | null>(null);
  useEffect(() => {
    if (!walking || !target) return setEye(null);
    const read = () => {
      const e = walkEye();
      setEye((cur) => (e && (!cur || cur.lon !== e.lon || cur.lat !== e.lat) ? { lon: e.lon, lat: e.lat } : cur));
    };
    read();
    const id = window.setInterval(read, 500);
    return () => window.clearInterval(id);
  }, [walking, target]);

  useEffect(() => {
    if (!target) return;
    const toTarget = routeEnd !== null && metresBetween([routeEnd.lon, routeEnd.lat], [target.lon, target.lat]) < 5;
    if (followingRoute && toTarget) wasFollowing.current = true;
    const phone = shared.status === "on" ? shared.coords : null;
    const at = walking ? eye : phone;
    const away = at ? metresBetween([at.lon, at.lat], [target.lon, target.lat]) : Infinity;
    const there = at !== null && hasArrived(away, walking ? 0 : (shared.accuracy ?? null));
    // The Street view walk ends where the route does, on the street; a storefront set back from it is a few steps on.
    if (walking && at && !there && wasFollowing.current && !followingRoute && away <= LAST_STEPS_M) {
      const back = bearingTo(target, at);
      const k = Math.cos(target.lat * (Math.PI / 180));
      const r = (back * Math.PI) / 180;
      startWalk({ lon: target.lon + (STAND_M * Math.sin(r)) / (111_320 * k), lat: target.lat + (STAND_M * Math.cos(r)) / 110_540, heading: (back + 180) % 360, exact: true });
      return;
    }
    // The walk was stopped short, or now goes somewhere else.
    if (!there && ((wasFollowing.current && !followingRoute) || (routeEnd !== null && !toTarget))) {
      wasFollowing.current = false;
      setWalkTarget(null);
      return;
    }
    if (!there || !at || !(followingRoute || wasFollowing.current)) return;
    wasFollowing.current = false;
    setWalkTarget(null);
    clearRoute();
    // Street view turns to face the restroom's building.
    // Street view steps back across the street to show the whole storefront and its sign, facing it.
    if (walking) startWalk({ ...framingSpot(target, at), exact: true });
    setRestroomArrived({ lon: target.lon, lat: target.lat });
    // Asked either way; an answer from a phone that is not at the restroom is kept apart and never shown.
    const onSite = phone !== null && hasArrived(metresBetween([phone.lon, phone.lat], [target.lon, target.lat]), shared.accuracy ?? null);
    showPanel({ id: arrivalPanel(target.id), title: target.name, subtitle: "You're here", snap: "half", details: <ArrivalQuestion restroom={target} onSite={onSite} /> });
  }, [target, followingRoute, walking, eye, routeEnd, shared, clearRoute, showPanel, startWalk]);

  return null;
}
