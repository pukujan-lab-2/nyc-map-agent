import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import Index from "@/pages/Index";
import { loadPresentPage, loadRecordPage, loadStationCloudPage, loadTrackerHealthPage } from "@/features";

const PresentPage = lazy(loadPresentPage);
const RecordPage = lazy(loadRecordPage);
const StationCloudPage = lazy(loadStationCloudPage);
const TrackerHealthPage = lazy(loadTrackerHealthPage);
const CityDataPage = lazy(() => import("@/pages/CityData"));
const SchematicStationPage = lazy(() => import("@/features/transit/stationWalk/SchematicStationPage"));

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Index />} />
      <Route path="/app" element={<Index />} />
      <Route path="/city-data" element={<Suspense fallback={<div className="fixed inset-0 bg-background" />}><CityDataPage /></Suspense>} />
      <Route path="/present" element={<Suspense fallback={<div className="fixed inset-0 bg-black" />}><PresentPage /></Suspense>} />
      <Route path="/record" element={<Suspense fallback={<div className="fixed inset-0 bg-black" />}><RecordPage /></Suspense>} />
      <Route path="/station-3d" element={<Suspense fallback={<div className="fixed inset-0 bg-black" />}><StationCloudPage /></Suspense>} />
      <Route path="/station-map" element={<Suspense fallback={<div className="fixed inset-0 bg-background" />}><SchematicStationPage /></Suspense>} />
      <Route path="/tracker-health" element={<Suspense fallback={<div className="fixed inset-0 bg-[#0B0B0B]" />}><TrackerHealthPage /></Suspense>} />
    </Routes>
  );
}
