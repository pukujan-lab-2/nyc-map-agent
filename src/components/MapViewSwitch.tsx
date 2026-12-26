import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Marker, type Map as MapLibreMap } from "maplibre-gl";
import { onMapInstance } from "@/lib/map/mapInstance";
import { metresBetween } from "@/lib/map/walk";
import { backToStreet, setStreetSpot, showView, useStreetSpot, type ViewName } from "@/lib/map/viewChange";
import { useMapState } from "@/lib/store/MapStateContext";
import { riderHeading } from "@/lib/geo/riderHeading";
import { walkFollow } from "@/lib/map/walkFollow";
import { useLeftChips } from "@/lib/sheet/sheet";
import { useStationSchematic } from "@/lib/map/schematicStore";

/** Tilted past this, the map counts as 3D. */
const TILTED_DEG = 20;
/** Street from the map goes back to where you stood when the map is still about there. */
const SAME_SPOT_M = 150;

function useMap(): MapLibreMap | null {
  const [map, setMap] = useState<MapLibreMap | null>(null);
  useEffect(() => onMapInstance(setMap), []);
  return map;
}

function useTilted(map: MapLibreMap | null): boolean {
  const [tilted, setTilted] = useState(false);
  useEffect(() => {
    if (!map) return;
    const sync = () => setTilted(map.getPitch() > TILTED_DEG);
    sync();
    map.on("pitch", sync);
    return () => { map.off("pitch", sync); };
  }, [map]);
  return tilted;
}

/** Map, 3D or Street for the spot you are looking at, keeping the heading. */
export function pickView(map: MapLibreMap | null, view: ViewName, walking: boolean, spot: ReturnType<typeof useStreetSpot>): void {
  if (!map) return;
  const c = map.getCenter();
  if (view === "street" && !walking && spot && metresBetween([spot.lon, spot.lat], [c.lng, c.lat]) < SAME_SPOT_M) {
    backToStreet();
    return;
  }
  // While walking, MapView stands in for the eye; elsewhere it is the middle of the map. On a walk that
  // follows you, street view faces the way you do, the same heading as your dot (src/lib/geo/riderHeading.ts).
  const facing = walkFollow().kind === "follow" ? riderHeading() : null;
  showView(view, walking ? null : { lon: c.lng, lat: c.lat }, walking ? null : facing ?? map.getBearing());
}

/** Which of Map, 3D and Street is showing. */
export function useCurrentView(): { map: MapLibreMap | null; current: ViewName; walking: boolean; spot: ReturnType<typeof useStreetSpot> } {
  const map = useMap();
  const { walking } = useMapState();
  const tilted = useTilted(map);
  const spot = useStreetSpot();
  return { map, current: walking ? "street" : tilted ? "3d" : "map", walking, spot };
}

/**
 * After street view: a "you" marker where you stood, pointing the way you
 * faced, and "Back to street view" to stand there again.
 */
/** The dark pill both top chips wear, wherever they stand. */
const CHIP = "flex items-center gap-1 rounded-full border border-[#263449] bg-[rgba(15,23,42,0.92)] p-1 text-[#f1f5f9] shadow-[0_6px_18px_rgba(0,0,0,0.35)]";

export function BackToStreet() {
  const map = useMap();
  const { walking } = useMapState();
  const spot = useStreetSpot();
  const schematic = useStationSchematic();
  const show = !walking && !schematic && spot !== null;
  const row = useLeftChips();

  useEffect(() => {
    if (!map || !show || !spot) return;
    const el = document.createElement("div");
    el.setAttribute("data-testid", "street-spot-marker");
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = "width:80px;height:80px;pointer-events:none";
    el.innerHTML = `<svg viewBox="0 0 80 80" width="80" height="80"><path d="M40 40 L22 6 A38 38 0 0 1 58 6 Z" fill="#60a5fa" fill-opacity="0.55" stroke="#60a5fa" stroke-width="1.5"/><circle cx="40" cy="40" r="10" fill="#2563eb" stroke="#fff" stroke-width="3"/></svg>`;
    const marker = new Marker({ element: el, rotation: spot.heading, rotationAlignment: "map", pitchAlignment: "map" })
      .setLngLat([spot.lon, spot.lat])
      .addTo(map);
    return () => { marker.remove(); };
  }, [map, show, spot]);

  if (!show) return null;
  const pill = (
    <div data-testid="back-to-street"
      className={row ? CHIP : `pointer-events-auto absolute left-1/2 top-[calc(env(safe-area-inset-top)+16px)] z-40 -translate-x-1/2 ${CHIP}`}>
      <button type="button" onClick={backToStreet}
        className="h-9 whitespace-nowrap rounded-full bg-[#2563eb] px-4 text-[14px] font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]">
        Back to street view
      </button>
      <button type="button" aria-label="Dismiss" onClick={() => setStreetSpot(null)}
        className="flex h-9 w-9 items-center justify-center rounded-full text-[18px] leading-none text-[#a5b4cb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]">×</button>
    </div>
  );
  // On wide screens it joins the chip row at the top of the left side.
  return row ? createPortal(pill, row) : pill;
}
