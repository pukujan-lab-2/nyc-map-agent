/**
 * Mounts the 3D station cutaway simulator only while a rider has opened it.
 * Zero 3D code downloads on initial map load.
 */
import { lazy, Suspense, useEffect } from "react";
import { createPortal } from "react-dom";
import { closeStationSchematic, useStationSchematic } from "@/lib/map/schematicStore";

const StationSchematicOverlay = lazy(() =>
  import("./StationSchematicOverlay").then((m) => ({ default: m.StationSchematicOverlay })),
);

export function StationSchematicHost() {
  const open = useStationSchematic();
  useEffect(() => {
    const app = document.getElementById("root");
    if (!open || !app) return;
    app.inert = true;
    return () => {
      app.inert = false;
    };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <Suspense fallback={<div className="fixed inset-0 z-50 grid place-items-center bg-[#f5f4ef] text-sm font-semibold text-slate-900">Loading 3D station…</div>}>
      <StationSchematicOverlay request={open} onClose={closeStationSchematic} />
    </Suspense>,
    document.body,
  );
}
