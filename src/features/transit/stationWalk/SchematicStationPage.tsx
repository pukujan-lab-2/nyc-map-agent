/**
 * Standalone `/station-map` route: renders the real NYC Map Agent `<Index />` UI
 * and opens the requested 3D station cutaway directly inside the live map.
 */
import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import Index from "@/pages/Index";
import { closeStationSchematic, openStationSchematic } from "@/lib/map/schematicStore";

export default function SchematicStationPage() {
  const [params] = useSearchParams();
  const station = params.get("station") ?? "union-sq";
  const mode = (params.get("mode") as "board" | "exit" | "transfer" | null) ?? "board";
  const entranceId = params.get("entrance") ?? undefined;
  const targetRoute = params.get("line") ?? undefined;
  const direction = (params.get("dir") as "N" | "S" | null) ?? undefined;
  const stepFree = params.get("stepFree") === "1";
  const nearParam = params.get("near");
  const nearParts = nearParam?.split(",").map(Number);
  const nearLon = nearParts?.length === 2 && Number.isFinite(nearParts[0]) ? nearParts[0] : undefined;
  const nearLat = nearParts?.length === 2 && Number.isFinite(nearParts[1]) ? nearParts[1] : undefined;

  useEffect(() => {
    const nearGeo: [number, number] | undefined =
      nearLon !== undefined && nearLat !== undefined ? [nearLon, nearLat] : undefined;
    openStationSchematic({
      schematicId: station,
      mode,
      entranceId,
      nearGeo,
      targetRoute,
      direction,
      stepFree,
      showStationPicker: true,
    });
  }, [station, mode, entranceId, nearLon, nearLat, targetRoute, direction, stepFree]);

  useEffect(() => () => closeStationSchematic(), []);

  return <Index />;
}
