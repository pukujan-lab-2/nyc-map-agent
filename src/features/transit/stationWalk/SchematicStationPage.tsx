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

  useEffect(() => {
    openStationSchematic({
      schematicId: station,
      mode,
      entranceId,
      targetRoute,
      direction,
      stepFree,
      showStationPicker: true,
    });
  }, [station, mode, entranceId, targetRoute, direction, stepFree]);

  useEffect(() => () => closeStationSchematic(), []);

  return <Index />;
}
