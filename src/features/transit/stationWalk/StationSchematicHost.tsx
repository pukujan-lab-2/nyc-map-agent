/**
 * Mounts the 3D station cutaway simulator directly inside the live NYC Map tree
 * (zero full-screen wall, zero `inert` lock on `#root`). Zero 3D code downloads
 * on initial map load.
 */
import { lazy, Suspense } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { closeStationSchematic, useSchematicIndex, useStationSchematic } from "@/lib/map/schematicStore";

const StationSchematicOverlay = lazy(() =>
  import("./StationSchematicOverlay").then((m) => ({ default: m.StationSchematicOverlay })),
);

export function StationSchematicHost() {
  const open = useStationSchematic();
  const stations = useSchematicIndex();
  const navigate = useNavigate();
  const location = useLocation();
  if (!open) return null;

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
