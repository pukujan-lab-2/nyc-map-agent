/**
 * Lightweight pure-SVG North-up top-down underground minimap for the 3D station simulator.
 * Zero WebGL overhead — tracks the rider across floors in real time with brand colors.
 */
import { useMemo } from "react";
import type { NormalizedRoute, SampledRider, StationSchematic } from "@/lib/map/three/schematicStation";

export function StationMiniMap({
  schematic,
  route,
  rider,
}: {
  schematic: StationSchematic;
  route: NormalizedRoute | null;
  rider: SampledRider | null;
}) {
  const geom = useMemo(() => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const lv of schematic.levels) {
      for (const fl of lv.floors ?? lv.floor_polygons ?? []) {
        for (const [x, y] of fl.points) {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      }
    }
    if (!Number.isFinite(minX)) return null;
    const pad = Math.max(10, Math.max(maxX - minX, maxY - minY) * 0.1);
    const x0 = minX - pad;
    const w = Math.max(20, maxX - minX + pad * 2);
    const h = Math.max(20, maxY - minY + pad * 2);
    // SVG y goes down, blueprint y goes north (+up)
    const tx = (x: number) => ((x - x0) / w) * 100;
    const ty = (y: number) => ((maxY + pad - y) / h) * 100;
    const poly = (pts: Array<[number, number]>) => pts.map(([x, y]) => `${tx(x).toFixed(1)},${ty(y).toFixed(1)}`).join(" ");
    return { tx, ty, poly };
  }, [schematic]);

  if (!geom) return null;
  const activeLevel = rider?.level ?? schematic.levels[0]?.id;
  const streetLevel = schematic.levels.find((l) => l.depth_m === 0);
  const currentLevel = schematic.levels.find((l) => l.id === activeLevel);
  const entrances = (schematic.graph?.nodes ?? []).filter((n) => n.kind === "entrance");

  return (
    <div
      aria-label="Station minimap"
      data-map-cover
      className="pointer-events-none relative hidden overflow-hidden rounded-2xl border border-[#262626] bg-[#0B0B0B]/95 shadow-lg backdrop-blur min-[360px]:block h-24 w-24 lg:h-36 lg:w-36"
    >
      <svg viewBox="0 0 100 100" className="h-full w-full">
        {/* Faint street reference slabs */}
        {(streetLevel?.floors ?? streetLevel?.floor_polygons ?? []).map((fl) => (
          <polygon key={`s-${fl.id}`} points={geom.poly(fl.points)} fill="rgba(255,255,255,0.12)" />
        ))}
        {/* Active level floors */}
        {(currentLevel?.floors ?? currentLevel?.floor_polygons ?? []).map((fl) => (
          <polygon key={`c-${fl.id}`} points={geom.poly(fl.points)} fill="rgba(255,255,255,0.34)" stroke="rgba(255,255,255,0.22)" strokeWidth="0.8" />
        ))}
        {/* Tracks on active level */}
        {(currentLevel?.lines ?? [])
          .filter((l) => l.kind === "track")
          .map((l) => (
            <line
              key={l.id}
              x1={geom.tx(l.from[0])}
              y1={geom.ty(l.from[1])}
              x2={geom.tx(l.to[0])}
              y2={geom.ty(l.to[1])}
              stroke="rgba(255,255,255,0.52)"
              strokeWidth="1.4"
            />
          ))}
        {/* Entrance pins */}
        {entrances.map((e) => (
          <circle
            key={e.id}
            cx={geom.tx(e.at[0])}
            cy={geom.ty(e.at[1])}
            r="2"
            fill={e.accessibility === "elevator" || e.accessibility === "ramp" ? "#006B3F" : "#38bdf8"}
          />
        ))}
        {/* Full brand-yellow continuous route polyline */}
        {route && route.points.length > 1 ? (
          <polyline
            points={route.points.map((p) => `${geom.tx(p.x).toFixed(1)},${geom.ty(p.y).toFixed(1)}`).join(" ")}
            fill="none"
            stroke="#F7B500"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {/* Live rider dot */}
        {rider ? (
          <g>
            <circle cx={geom.tx(rider.x)} cy={geom.ty(rider.y)} r="5.5" fill="rgba(59,130,246,0.32)" />
            <circle cx={geom.tx(rider.x)} cy={geom.ty(rider.y)} r="3.1" fill="#3b82f6" stroke="#FFFFFF" strokeWidth="1.2" />
          </g>
        ) : null}
      </svg>
      <span className="absolute right-1.5 top-1 text-[9px] font-bold tracking-wider text-white/75">N</span>
      {activeLevel ? (
        <span className="absolute bottom-1 left-1.5 rounded bg-[#F7B500] px-1 py-0.2 text-[9px] font-extrabold text-[#0B0B0B]">
          {activeLevel}
        </span>
      ) : null}
    </div>
  );
}
