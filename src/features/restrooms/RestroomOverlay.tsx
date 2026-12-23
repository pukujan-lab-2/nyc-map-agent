import { useEffect, useRef, useState } from "react";
import { startSharing, useSharedLocation } from "@/lib/geo/sharedLocation";
import { clearWalk, loadWalk } from "@/lib/store/walkResume";
import { useRestroomGo } from "./go";
import { useDataView } from "@/lib/store/DataViewContext";
import { useMapState } from "@/lib/store/MapStateContext";
import { usePanel } from "@/lib/store/PanelContext";
import { onRestroomPick } from "@/lib/store/restroomPick";
import { bearingTo, framingSpot, FRAME_M, hasArrived, PREVIEW_ARRIVE_M, PREVIEW_FRAME_M, PREVIEW_FRAME_PITCH, setWalkTarget, useWalkTarget } from "./arrival";
import { clearRestroomPin, onRestroomArrival, setRestroomArrived } from "@/lib/store/restroomWalk";
import { walkEye } from "@/lib/map/walkEye";
import { ArrivalCard } from "./ArrivalCard";
import { VisitQuestion } from "./VisitQuestion";
import { clearVisit, loadVisit, saveVisit, visitDue } from "./visit";
import { metresBetween } from "./layers";
import { pickPanel } from "./RestroomPick";

/** A Street view walk that stops this close to the restroom steps on to the storefront. */
const LAST_STEPS_M = 60;
/** Where Street view stands to look at the storefront. */
const STAND_M = 12;

/** Panel ids this overlay opens (the module's panel prefix is "restroom:"); the pick is "restroom:pick". */
const arrivalPanel = (id: string) => `restroom:arrived:${id}`;
const visitPanel = (id: string) => `restroom:visit:${id}`;
/** How often an open app looks again whether the reminder is due. */
const LOOK_MS = 30_000;

/**
 * Renders nothing. Opens the restroom pick when the home's Restroom button
 * asks (src/lib/store/restroomPick.ts), and shows the arrival card when a
 * walk to a restroom gets within about 25 m of the restroom itself: the
 * phone's own location on a real walk, the camera in Street view, which then
 * turns to face the building. The end of the route is not the restroom.
 *
 * A real walk's arrival is remembered on the phone, and later, once the rider has been there a while or walked
 * away, one question comes as a small panel: "Did you get to use the restroom?" (./visit.ts). It waits while another
 * panel or a walk is open, and is asked once.
 */
export default function RestroomOverlay() {
  const { showPanel, content, modeActive } = usePanel();
  const { followingRoute, routeEnd, clearRoute } = useDataView();
  const { walking, startWalk } = useMapState();
  const shared = useSharedLocation();
  const target = useWalkTarget();
  const wasFollowing = useRef(false);

  useEffect(
    () => onRestroomPick(() => showPanel(pickPanel())),
    [showPanel],
  );
  useEffect(
    () =>
      onRestroomArrival((t) =>
        showPanel({
          id: arrivalPanel(t.id),
          title: t.name,
          subtitle: t.preview ? "Preview ended · Here it is" : "You're here",
          snap: "half",
          details: <ArrivalCard restroom={t} />,
        }),
      ),
    [showPanel],
  );

  // The page reloaded in the middle of a walk (iPhone throws away a tab left in the background): pick the walk up
  // again, from the last place guidance believed if that was in the last ten minutes, else from the first fix.
  const { walk } = useRestroomGo();
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    const saved = loadWalk();
    if (!saved) return;
    // The walk was on when the tab went away, so location was already shared; ask for it again to carry on.
    void startSharing().then((coords) => {
      const last = saved.lastGood && Date.now() - saved.lastGood.at < 10 * 60_000 ? saved.lastGood : null;
      const from = last ? { lon: last.lon, lat: last.lat } : coords;
      if (from) walk(saved.target, from, saved.startedAt);
      else clearWalk();
    });
  }, [walk]);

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
    const arriveThreshold = walking && target.preview ? PREVIEW_ARRIVE_M : undefined;
    const there = at !== null && (arriveThreshold !== undefined ? away <= arriveThreshold : hasArrived(away, walking ? 0 : (shared.accuracy ?? null)));
    const endedClose = walking && at !== null && wasFollowing.current && !followingRoute && away <= LAST_STEPS_M;
    // The Street view walk ends where the route does, on the street; a storefront set back from it is a few steps on.
    if (walking && at && !there && endedClose && !target.preview) {
      const back = bearingTo(target, at);
      const k = Math.cos(target.lat * (Math.PI / 180));
      const r = (back * Math.PI) / 180;
      startWalk({ lon: target.lon + (STAND_M * Math.sin(r)) / (111_320 * k), lat: target.lat + (STAND_M * Math.cos(r)) / 110_540, heading: (back + 180) % 360, exact: true });
      return;
    }
    // The walk was stopped short, or now goes somewhere else.
    if (!there && !endedClose && ((wasFollowing.current && !followingRoute) || (routeEnd !== null && !toTarget))) {
      wasFollowing.current = false;
      setWalkTarget(null);
      return;
    }
    if (!(there || endedClose) || !at || !(followingRoute || wasFollowing.current)) return;
    wasFollowing.current = false;
    setWalkTarget(null);
    clearRoute();
    // Street view turns to face the restroom's building, angled gently upward so the awning, sign, and pointer fit above the card.
    if (walking) startWalk({
      ...framingSpot(target, at, target.preview ? PREVIEW_FRAME_M : FRAME_M),
      pitch: PREVIEW_FRAME_PITCH,
      lookAt: { lon: target.lon, lat: target.lat },
      exact: true,
    });
    setRestroomArrived(target);
    clearWalk();
    // Only a phone that is really there is asked later; a Street view preview never is.
    const onSite = phone !== null && hasArrived(metresBetween([phone.lon, phone.lat], [target.lon, target.lat]), shared.accuracy ?? null);
    if (onSite && !target.preview) saveVisit({ id: target.id, name: target.name, lon: target.lon, lat: target.lat, arrivedAt: Date.now() });
    showPanel({
      id: arrivalPanel(target.id),
      title: target.name,
      subtitle: target.preview ? "Preview ended · Here it is" : "You're here",
      snap: "half",
      details: <ArrivalCard restroom={target} />,
    });
  }, [target, followingRoute, walking, eye, routeEnd, shared, clearRoute, showPanel, startWalk]);

  // Clear the 3D Street view pointer once the arrival panel is closed.
  const arrivalOpen = Boolean(content?.id.startsWith("restroom:arrived:"));
  const hadArrival = useRef(false);
  useEffect(() => {
    if (arrivalOpen) hadArrival.current = true;
    else if (hadArrival.current && !target) {
      hadArrival.current = false;
      clearRestroomPin();
    }
  }, [arrivalOpen, target]);

  // The reminder: looked at when the app comes back, every so often while it is open, and as the rider moves.
  const [look, setLook] = useState(0);
  useEffect(() => {
    const again = () => setLook((n) => n + 1);
    const id = window.setInterval(again, LOOK_MS);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", again);
    };
  }, []);
  const phoneLon = shared.status === "on" ? (shared.coords?.lon ?? null) : null;
  const phoneLat = shared.status === "on" ? (shared.coords?.lat ?? null) : null;
  useEffect(() => {
    if (document.visibilityState === "hidden") return;
    const visit = loadVisit();
    if (!visit) return;
    const due = visitDue(visit, Date.now(), phoneLon !== null && phoneLat !== null ? { lon: phoneLon, lat: phoneLat } : null);
    if (due === "forget") return clearVisit();
    // Not over another panel (the arrival card it follows is fine) or during a walk.
    const busy = (content !== null && !content.id.startsWith("restroom:arrived:")) || modeActive || target !== null;
    if (due !== "ask" || busy) return;
    clearVisit();
    showPanel({ id: visitPanel(visit.id), title: visit.name, subtitle: "Did you get to use the restroom?", snap: "peek", summary: <VisitQuestion visit={visit} /> });
  }, [look, phoneLon, phoneLat, content, modeActive, target, showPanel]);

  return null;
}
