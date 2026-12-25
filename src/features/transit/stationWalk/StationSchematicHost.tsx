/**
 * Mounts the 3D station cutaway simulator directly inside the live NYC Map tree
 * (zero full-screen wall, zero `inert` lock on `#root`). Zero 3D code downloads
 * on initial map load; when zoomed tightly onto a built station without opening
 * a card, lazily reveals its 3D insides in passive mode.
 */
import { lazy, Suspense, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { Map as MapLibreMap } from "maplibre-gl";
import { onMapInstance } from "@/lib/map/mapInstance";
import { closeStationSchematic, useSchematicIndex, useStationSchematic } from "@/lib/map/schematicStore";
import { useMapState } from "@/lib/store/MapStateContext";

const StationSchematicOverlay = lazy(() =>
  import("./StationSchematicOverlay").then((m) => ({ default: m.StationSchematicOverlay })),
);
const StationZoomPeek = lazy(() =>
  import("./StationZoomPeek").then((m) => ({ default: m.StationZoomPeek })),
);

const ZOOM_ENTER = 17.6;
const ZOOM_EXIT = 17.1;
const DIST_ENTER_M = 160;
const DIST_EXIT_M = 250;

function flatDistM(a: [number, number], lng: number, lat: number): number {
  const cos = Math.cos((lat * Math.PI) / 180);
  return Math.hypot((a[0] - lng) * 111320 * cos, (a[1] - lat) * 110540);
}

export function StationSchematicHost() {
  const open = useStationSchematic();
  const stations = useSchematicIndex();
  const { walking } = useMapState();
  const navigate = useNavigate();
  const location = useLocation();
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [peekId, setPeekId] = useState<string | null>(null);

  useEffect(() => onMapInstance(setMap), []);

  useEffect(() => {
    if (open || walking || !map || !stations.length) {
      setPeekId(null);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const evaluate = () => {
      const z = map.getZoom();
      const c = map.getCenter();
      if (z < ZOOM_EXIT) {
        setPeekId(null);
        return;
      }
      let bestId: string | null = null;
      let bestD = Infinity;
      for (const s of stations) {
        if (!s.origin) continue;
        const d = flatDistM(s.origin, c.lng, c.lat);
        if (d < bestD) {
          bestD = d;
          bestId = s.id;
        }
      }
      setPeekId((prev) => {
        if (prev && bestId === prev && z >= ZOOM_EXIT && bestD <= DIST_EXIT_M) return prev;
        if (bestId && z >= ZOOM_ENTER && bestD <= DIST_ENTER_M) return bestId;
        return null;
      });
    };
    const onMove = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(evaluate, 180);
    };
    evaluate();
    map.on("moveend", onMove);
    return () => {
      if (timer) clearTimeout(timer);
      map.off("moveend", onMove);
    };
  }, [open, walking, map, stations]);

  if (open) {
    const onClose = () => {
      closeStationSchematic();
      if (location.pathname === "/station-map") navigate("/", { replace: true });
    };
    return (
      <Suspense fallback={null}>
        <StationSchematicOverlay
          request={open}
          stations={open.showStationPicker ? stations : undefined}
          onSelectStation={
            open.showStationPicker
              ? (id) => navigate(`/station-map?station=${encodeURIComponent(id)}`, { replace: true })
              : undefined
          }
          onClose={onClose}
        />
      </Suspense>
    );
  }

  if (!walking && map && peekId) {
    return (
      <Suspense fallback={null}>
        <StationZoomPeek map={map} schematicId={peekId} />
      </Suspense>
    );
  }

  return null;
}
