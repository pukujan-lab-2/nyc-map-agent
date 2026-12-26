/**
 * Shared state store & React hook for opening the lazy 3D station cutaway simulator
 * from any feature (station cards in transit, planned trip steps in agent).
 */
import { useEffect, useSyncExternalStore, useState } from "react";
import { sendCamera } from "./cameraMode";
import {
  getCachedSchematicIndex,
  loadSchematicIndex,
  matchSchematicEntry,
  type SchematicIndexEntry,
} from "./schematicRegistry";
import type { StationRouteMode } from "./three/stationGraphRouter";

export type StationSchematicOpen = {
  schematicId: string;
  mode?: StationRouteMode;
  entranceId?: string;
  nearGeo?: [number, number];
  targetRoute?: string;
  direction?: "N" | "S";
  targetStopId?: string;
  fromRoute?: string;
  fromDirection?: "N" | "S";
  fromStopId?: string;
  stepFree?: boolean;
  autoPlay?: boolean;
  approachLabel?: string;
  /** Real multi-turn sidewalk-and-crosswalk coordinates `[lon, lat]` from OpenTripPlanner. */
  approachPath?: Array<[number, number]>;
  /** Full outdoor walking distance (meters) from OpenTripPlanner for wait-time estimates. */
  approachDistanceM?: number;
  outOfServiceEquipment?: string[];
  /** Show the station switcher dropdown inside the top banner (used on `/station-map`). */
  showStationPicker?: boolean;
} | null;

let state: StationSchematicOpen = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

export function openStationSchematic(opts: NonNullable<StationSchematicOpen>): void {
  state = opts;
  // Leaving Street View before emitting ensures Street View chrome (banner, D-pad, mini-map)
  // and 3D street-level mode never collide with the 3D station cutaway.
  sendCamera({ type: "leave-street" });
  emit();
}

export function isStationSchematicOpen(): boolean {
  return state !== null;
}

export function closeStationSchematic(): void {
  state = null;
  emit();
}

export function useStationSchematic(): StationSchematicOpen {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => null,
  );
}

export function useSchematicIndex(): SchematicIndexEntry[] {
  const [entries, setEntries] = useState<SchematicIndexEntry[]>(() => getCachedSchematicIndex() ?? []);
  useEffect(() => {
    if (getCachedSchematicIndex()) return;
    let alive = true;
    void loadSchematicIndex().then((rows) => {
      if (alive) setEntries(rows);
    });
    return () => {
      alive = false;
    };
  }, []);
  return entries;
}

export function useSchematicMatch(stopId?: string | null, stationName?: string | null): SchematicIndexEntry | null {
  const entries = useSchematicIndex();
  if (!stopId && !stationName) return null;
  return matchSchematicEntry(entries, stopId, stationName);
}
