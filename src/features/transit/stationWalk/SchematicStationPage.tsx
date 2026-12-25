/**
 * Standalone `/station-map` page listing every generated 3D station hub from
 * `/transit/schematics/index.json` using the shared `StationSchematicOverlay`.
 */
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { removeShell } from "@/lib/shellDraft";
import { loadSchematicIndex, type SchematicIndexEntry } from "@/lib/map/schematicRegistry";
import { StationSchematicOverlay } from "./StationSchematicOverlay";

export default function SchematicStationPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [stations, setStations] = useState<SchematicIndexEntry[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    removeShell();
    let alive = true;
    void loadSchematicIndex().then((rows) => {
      if (!alive) return;
      setStations(rows);
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const requested = params.get("station");
  const activeId =
    (requested && stations.some((s) => s.id === requested) ? requested : null) ??
    requested ??
    stations[0]?.id ??
    "union-sq";

  if (!ready) {
    return (
      <main className="fixed inset-0 grid place-items-center bg-[#f5f4ef] text-sm font-semibold text-slate-900">
        Loading stations…
      </main>
    );
  }

  return (
    <StationSchematicOverlay
      request={{
        schematicId: activeId,
        mode: (params.get("mode") as "board" | "exit" | "transfer" | null) ?? "board",
        entranceId: params.get("entrance") ?? undefined,
        targetRoute: params.get("line") ?? undefined,
        direction: (params.get("dir") as "N" | "S" | null) ?? undefined,
        stepFree: params.get("stepFree") === "1",
      }}
      stations={stations}
      onSelectStation={(id) => setParams({ station: id }, { replace: true })}
      onClose={() => navigate("/")}
    />
  );
}
