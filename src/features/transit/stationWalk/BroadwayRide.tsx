import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import MapLibreMap, { Layer, Marker, Source } from "react-map-gl/maplibre";
import "@/lib/map/maplibreWorker";
import "maplibre-gl/dist/maplibre-gl.css";
import { BASEMAP_STYLE_URL } from "@/lib/map/basemap";
import { broadwayTrip, last } from "./broadwayTrip";
import type { StaticSystem } from "../model";

export default function BroadwayRide({ onArrival, onReturn }: { onArrival: () => void; onReturn: () => void }) {
  const query = useQuery({
    queryKey: ["transit", "static", "subway"],
    queryFn: async () => {
      const response = await fetch("/transit/subway.json");
      if (!response.ok) throw new Error("Subway data unavailable");
      return await response.json() as StaticSystem;
    },
    staleTime: Infinity,
  });
  const trip = useMemo(() => query.data && broadwayTrip(query.data), [query.data]);
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!playing || !ready || !trip) return;
    let previous = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const delta = Math.min(250, now - previous) / 3400;
      previous = now;
      setProgress(p => Math.min(last, p + delta));
    }, 50);
    return () => window.clearInterval(id);
  }, [playing, ready, trip]);
  useEffect(() => {
    if (playing && progress >= last) onArrival();
  }, [progress, playing, onArrival]);

  const [lon, lat] = trip?.position(progress) ?? [0, 0];
  const next = Math.min(last, Math.floor(progress) + 1);
  return (
    <main className="fixed inset-0 flex flex-col bg-slate-950 text-white" aria-label="Uptown R train">
      <header className="flex items-center justify-center gap-3 p-3">
        <span className="grid size-9 place-items-center rounded-full bg-yellow-400 text-xl font-bold text-black">R</span>
        <div><h1 className="font-bold">Cortlandt St → Union Square</h1>
          <p className="text-xs text-slate-300">Uptown · 5 stops · Simulated ride</p>
        </div>
      </header>
      <div className="min-h-0 flex-1">
        {trip && <MapLibreMap mapStyle={String(BASEMAP_STYLE_URL)} interactive={false}
          initialViewState={{ bounds: [trip.stops[0].at, trip.stops[last].at], fitBoundsOptions: { padding: 42 } }}
          onLoad={() => setReady(true)}>
          <Source type="geojson" data={trip.path}>
            <Layer type="line" paint={{ "line-color": "#142032", "line-width": 10 }} />
            <Layer type="line" paint={{ "line-color": "#fccc0a", "line-width": 6 }} />
          </Source>
          {trip.stops.map(({ id, name, at }, i) => (
            <Marker key={id} longitude={at[0]} latitude={at[1]}>
              <div className="relative size-3 rounded-full border-2 border-black bg-white">
                <span className={`absolute -top-2 whitespace-nowrap rounded-md bg-slate-950/95 px-2 py-1 text-xs font-semibold text-white ${i < 3 ? "left-6" : "right-6"}`}>{name}</span>
              </div>
            </Marker>
          ))}
          <Marker longitude={lon} latitude={lat} style={{ zIndex: 2 }}>
            <div className="grid size-8 place-items-center rounded-full border-[3px] border-white bg-yellow-400 font-bold text-black shadow-lg">R</div>
          </Marker>
        </MapLibreMap>}
      </div>
      <section className="mx-auto w-full max-w-lg px-4 py-3">
        <div className="flex items-center justify-between">
          <strong>{query.isError ? "Map unavailable" : !ready ? "Loading route…" : progress === last ? "14 St–Union Sq" : "Next · " + trip?.stops[next].name}</strong>
          <span className="text-sm text-slate-300">Stop {next} of {last}</span>
        </div>
        <input aria-label="Train progress" className="block h-9 w-full accent-yellow-400" type="range" step="0.01" min="0" max={last} value={progress}
          onChange={e => { setPlaying(false); setProgress(Number(e.target.value)); }} />
        <div className="flex justify-between gap-1 text-sm font-semibold">
          <button className="h-11 px-2" onClick={onReturn}>Cortlandt St</button>
          <button className="h-11 flex-1 rounded-xl bg-white text-slate-950" onClick={() => setPlaying(!playing)}>{playing ? "Pause" : "Resume"}</button>
          <button className="h-11 px-2 text-yellow-300" onClick={onArrival}>Union Sq →</button>
        </div>
      </section>
    </main>
  );
}
