/**
 * Passive zoom-in cutaway peek: when the rider zooms closely into one of the
 * built 3D stations on the main map, its inside geometry (vivid green stairs,
 * violet escalators, blue elevators, tracks, and main entrance signs) reveals
 * automatically with zero cards, zero buttons, and zero camera hijacking.
 */
import { useEffect, useRef } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { loadSchematic } from "@/lib/map/schematicRegistry";
import { mountSchematicOnMap } from "@/lib/map/three/schematicMapLayer";

export function StationZoomPeek({ map, schematicId }: { map: MapLibreMap; schematicId: string }) {
  const isCompact = !useMediaQuery("(min-width: 640px)");
  const labelsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    let dispose: (() => void) | null = null;
    loadSchematic(schematicId)
      .then((schematic) => {
        if (!alive || !schematic?.levels?.length) return;
        const ctrl = mountSchematicOnMap(map, schematic, {
          isCompact,
          initialRoute: null,
          labelsEl: labelsRef.current,
          passive: true,
          onProgress: () => {},
          onCameraModeChange: () => {},
          onNorthChange: () => {},
          onManualChange: () => {},
          onWebglError: () => {},
        });
        dispose = ctrl.dispose;
      })
      .catch(() => {});
    return () => {
      alive = false;
      dispose?.();
    };
  }, [map, schematicId, isCompact]);

  return <div ref={labelsRef} aria-hidden className="pointer-events-none fixed inset-0 z-20 overflow-hidden" />;
}
