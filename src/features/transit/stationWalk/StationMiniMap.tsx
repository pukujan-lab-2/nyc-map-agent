/**
 * Static visual 3D depth stack for inside-station orientation (pure SVG, zero WebGL).
 * Shows how many levels sit above and below street level, marks the ground line,
 * and moves a glowing rider marker vertically as you take stairs, escalators, or elevators.
 */
import { useEffect, useMemo, useState } from "react";
import type { NormalizedRoute, SampledRider, StationSchematic } from "@/lib/map/three/schematicStation";

type DepthBand = {
  id: string;
  depth: number;
  label: string;
  levelIds: string[];
};

function shortLevelLabel(name: string | undefined, depth: number): string {
  if (Math.abs(depth) <= 0.5) return "Street";
  const n = name ?? "";
  if (/mezzanine|concourse/i.test(n)) return /\b7\b/.test(n) ? "7 Mezz" : "Mezzanine";
  if (/overpass/i.test(n)) return "Overpass";
  if (/fare control/i.test(n)) return "Fare gate";
  if (/transfer/i.test(n)) return "Transfer";
  if (/landing/i.test(n)) return "Landing";
  if (/platform/i.test(n)) {
    if (/\b7\b/.test(n)) return "7 Plat";
    if (/\(L\)/.test(n)) return "L Plat";
    if (/E\s+F/.test(n)) return "E/F/M/R";
    return "Platform";
  }
  const clean = n.split(/[·,(]/)[0]?.trim() ?? "";
  return clean.length > 0 && clean.length <= 11 ? clean : depth > 0 ? "Upper" : "Lower";
}

function zoneColors(depth: number, active: boolean) {
  if (depth > 0.5) {
    return {
      fill: active ? "rgba(167,139,250,0.50)" : "rgba(167,139,250,0.20)",
      stroke: active ? "#ddd6fe" : "#a78bfa",
      text: active ? "#ede9fe" : "#c4b5fd",
    };
  }
  if (Math.abs(depth) <= 0.5) {
    return {
      fill: active ? "rgba(96,165,250,0.48)" : "rgba(96,165,250,0.22)",
      stroke: active ? "#dbeafe" : "#60a5fa",
      text: active ? "#eff6ff" : "#93c5fd",
    };
  }
  if (depth > -7) {
    return {
      fill: active ? "rgba(52,211,153,0.48)" : "rgba(52,211,153,0.20)",
      stroke: active ? "#d1fae5" : "#34d399",
      text: active ? "#ecfdf5" : "#6ee7b7",
    };
  }
  return {
    fill: active ? "rgba(251,191,36,0.50)" : "rgba(251,191,36,0.22)",
    stroke: active ? "#fef3c7" : "#fbbf24",
    text: active ? "#fffbeb" : "#fde68a",
  };
}

function formatDepth(depth: number): string {
  if (Math.abs(depth) <= 0.5) return "";
  const r = Math.round(depth);
  return r > 0 ? `+${r} m` : `${r} m`;
}

function shortFloorTag(label: string): string {
  if (label === "Mezzanine") return "Mezz";
  if (label === "Fare gate") return "Gate";
  if (label === "Platform") return "Plat";
  return label.length > 7 ? label.slice(0, 7) : label;
}

export function StationMiniMap({
  schematic,
  route,
  rider,
  compact = false,
}: {
  schematic: StationSchematic;
  route: NormalizedRoute | null;
  rider: SampledRider | null;
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    setExpanded(false);
  }, [schematic.id]);

  const stack = useMemo(() => {
    const sorted = [...schematic.levels].sort((a, b) => a.depth_m - b.depth_m);
    if (!sorted.length) return null;

    // Merge levels sitting very close together so crowded hubs stay legible at phone size.
    const mergeGap = sorted.length > 6 ? 1.85 : 0.8;
    const bands: DepthBand[] = [];
    for (const lv of sorted) {
      const prev = bands[bands.length - 1];
      if (prev && Math.abs(lv.depth_m - prev.depth) < mergeGap && Math.abs(lv.depth_m) > 0.5 && Math.abs(prev.depth) > 0.5) {
        prev.levelIds.push(lv.id);
        prev.depth = (prev.depth + lv.depth_m) / 2;
        if (/mezzanine|concourse/i.test(lv.name ?? "")) prev.label = shortLevelLabel(lv.name, prev.depth);
      } else {
        bands.push({
          id: lv.id,
          depth: lv.depth_m,
          label: shortLevelLabel(lv.name, lv.depth_m),
          levelIds: [lv.id],
        });
      }
    }

    const n = bands.length;
    const svgH = Math.max(92, Math.min(134, 24 + n * 18));
    const bottomY = svgH - 14;
    const topY = 16;
    const sliceY = (idx: number) => (n === 1 ? svgH / 2 : bottomY - (idx / (n - 1)) * (bottomY - topY));
    const aboveCount = bands.filter((b) => b.depth > 0.5).length;
    const belowCount = bands.filter((b) => b.depth < -0.5).length;
    const summary =
      aboveCount && belowCount
        ? `${aboveCount} up · ${belowCount} down`
        : belowCount
          ? `${belowCount} underground`
          : aboveCount
            ? `${aboveCount} above ground`
            : "Street level";

    const yForZ = (z: number): number => {
      if (n === 1) return sliceY(0);
      if (z <= bands[0].depth) return sliceY(0);
      if (z >= bands[n - 1].depth) return sliceY(n - 1);
      for (let i = 0; i < n - 1; i++) {
        const a = bands[i];
        const b = bands[i + 1];
        if (z >= a.depth && z <= b.depth) {
          const u = (z - a.depth) / (b.depth - a.depth || 1);
          return sliceY(i) + u * (sliceY(i + 1) - sliceY(i));
        }
      }
      return sliceY(0);
    };

    return { bands, svgH, sliceY, yForZ, summary };
  }, [schematic]);

  if (!stack) return null;
  const { bands, svgH, sliceY, yForZ, summary } = stack;
  const activeLevel = rider?.level ?? schematic.levels[0]?.id;
  const activeBandIdx = Math.max(
    0,
    bands.findIndex((b) => b.levelIds.includes(activeLevel ?? "")),
  );
  const activeBand = bands[activeBandIdx] ?? bands[0];
  const activeCol = zoneColors(activeBand.depth, true);
  const routeZs = route?.points.map((p) => p.z) ?? [];
  const hasRoute = routeZs.length > 1;
  const routeMinY = hasRoute ? yForZ(Math.max(...routeZs)) : null;
  const routeMaxY = hasRoute ? yForZ(Math.min(...routeZs)) : null;
  const riderY = rider ? yForZ(rider.z) : null;
  const pinX = 48;

  const fullSvg = (
    <svg viewBox={`0 0 184 ${svgH}`} className="block h-auto w-full">
      {/* Static stacked 3D depth plates from deepest (bottom) to highest (top) */}
      {bands.map((b, i) => {
        const y = sliceY(i);
        const isStreet = Math.abs(b.depth) <= 0.5;
        const active = b.levelIds.includes(activeLevel ?? "");
        const col = zoneColors(b.depth, active);
        const depthTxt = formatDepth(b.depth);
        return (
          <g key={b.id}>
            {isStreet ? (
              <line
                x1="4"
                x2="180"
                y1={y + 1}
                y2={y + 1}
                stroke="rgba(96,165,250,0.42)"
                strokeWidth="0.9"
                strokeDasharray="3 2.5"
              />
            ) : null}
            <polygon
              points={`14,${(y - 4.5).toFixed(1)} 69,${(y - 8).toFixed(1)} 82,${(y + 4.5).toFixed(1)} 27,${(y + 8).toFixed(1)}`}
              fill={col.fill}
              stroke={col.stroke}
              strokeWidth={active ? "1.6" : "0.85"}
            />
            {active ? (
              <circle cx="88.5" cy={y} r="2.2" fill="#FFFFFF" />
            ) : null}
            <text
              x="94"
              y={y + 3}
              fontSize="8.8"
              fontWeight={active ? "800" : "600"}
              fill={col.text}
            >
              {b.label}
              {depthTxt ? (
                <tspan fill={active ? "#FFFFFF" : "rgba(226,232,240,0.72)"} fontWeight="600">
                  {" "}
                  {depthTxt}
                </tspan>
              ) : null}
            </text>
          </g>
        );
      })}

      {/* Vertical guide axis + route elevation span */}
      <line
        x1={pinX}
        x2={pinX}
        y1={sliceY(bands.length - 1)}
        y2={sliceY(0)}
        stroke="rgba(255,255,255,0.18)"
        strokeWidth="1.2"
      />
      {routeMinY !== null && routeMaxY !== null && Math.abs(routeMaxY - routeMinY) > 1 ? (
        <line
          x1={pinX}
          x2={pinX}
          y1={routeMinY}
          y2={routeMaxY}
          stroke="#F7B500"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      ) : null}

      {/* Live rider depth pin */}
      {riderY !== null ? (
        <g>
          <circle cx={pinX} cy={riderY} r="6.5" fill="rgba(59,130,246,0.34)" />
          <circle cx={pinX} cy={riderY} r="3.4" fill="#2563eb" stroke="#FFFFFF" strokeWidth="1.4" />
        </g>
      ) : null}
    </svg>
  );

  if (compact) {
    if (expanded) {
      return (
        <div
          data-testid="depth-strip-expanded"
          data-map-cover
          aria-label={`Station depth: ${bands.length} levels, ${summary}`}
          className="pointer-events-auto max-h-[calc(100dvh-var(--map-chrome-bottom,128px)-var(--chat-bar-h,88px)-var(--pull-sheet-h,128px)-28px)] w-[172px] overflow-y-auto rounded-2xl border border-[#262626] bg-[#0B0B0B]/95 px-2 py-1.5 shadow-2xl backdrop-blur"
        >
          <div className="mb-1 flex items-center gap-1">
            <span className="text-[10px] font-extrabold tracking-tight text-[#F7B500]">
              {bands.length} levels
            </span>
            <span className="min-w-0 truncate text-[9px] font-semibold text-neutral-300">
              {summary}
            </span>
            <button
              type="button"
              data-testid="depth-strip-close"
              aria-label="Close station depth"
              onClick={() => setExpanded(false)}
              className="ml-auto inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-neutral-200 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500]"
            >
              ×
            </button>
          </div>
          {fullSvg}
        </div>
      );
    }

    const n = bands.length;
    const compactSvgH = Math.max(40, Math.min(62, 14 + n * 10));
    const cTop = 8;
    const cBottom = compactSvgH - 8;
    const cSliceY = (idx: number) => (n === 1 ? compactSvgH / 2 : cBottom - (idx / (n - 1)) * (cBottom - cTop));
    const cYForZ = (z: number): number => {
      if (n === 1) return cSliceY(0);
      if (z <= bands[0].depth) return cSliceY(0);
      if (z >= bands[n - 1].depth) return cSliceY(n - 1);
      for (let i = 0; i < n - 1; i++) {
        const a = bands[i];
        const b = bands[i + 1];
        if (z >= a.depth && z <= b.depth) {
          const u = (z - a.depth) / (b.depth - a.depth || 1);
          return cSliceY(i) + u * (cSliceY(i + 1) - cSliceY(i));
        }
      }
      return cSliceY(0);
    };
    const cRouteMinY = hasRoute ? cYForZ(Math.max(...routeZs)) : null;
    const cRouteMaxY = hasRoute ? cYForZ(Math.min(...routeZs)) : null;
    const cRiderY = rider ? cYForZ(rider.z) : null;

    return (
      <button
        type="button"
        data-testid="depth-strip-toggle"
        data-map-cover
        aria-expanded={false}
        aria-label={`Station depth: ${activeBand.label}, ${bands.length} levels, ${summary}. Tap to expand`}
        onClick={() => setExpanded(true)}
        className="pointer-events-auto flex w-[50px] flex-col items-center gap-0.5 rounded-xl border border-white/15 bg-[#0B0B0B]/85 px-1 py-1.5 shadow-lg backdrop-blur-sm transition hover:border-[#F7B500]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500]"
      >
        <svg viewBox={`0 0 42 ${compactSvgH}`} className="block h-auto w-9" aria-hidden="true">
          <line x1="21" x2="21" y1={cSliceY(n - 1)} y2={cSliceY(0)} stroke="rgba(255,255,255,0.2)" strokeWidth="1.4" />
          {cRouteMinY !== null && cRouteMaxY !== null && Math.abs(cRouteMaxY - cRouteMinY) > 1 ? (
            <line x1="21" x2="21" y1={cRouteMinY} y2={cRouteMaxY} stroke="#F7B500" strokeWidth="2.1" strokeLinecap="round" />
          ) : null}
          {bands.map((b, i) => {
            const y = cSliceY(i);
            const active = b.levelIds.includes(activeLevel ?? "");
            const col = zoneColors(b.depth, active);
            return (
              <polygon
                key={b.id}
                points={`7,${y.toFixed(1)} 21,${(y - 5).toFixed(1)} 35,${y.toFixed(1)} 21,${(y + 5).toFixed(1)}`}
                fill={col.fill}
                stroke={col.stroke}
                strokeWidth={active ? "1.6" : "0.95"}
              />
            );
          })}
          {cRiderY !== null ? (
            <g>
              <circle cx="21" cy={cRiderY} r="5.5" fill="rgba(59,130,246,0.38)" />
              <circle cx="21" cy={cRiderY} r="3" fill="#2563eb" stroke="#FFFFFF" strokeWidth="1.2" />
            </g>
          ) : null}
        </svg>
        <span className="max-w-full truncate text-[10px] font-bold leading-none" style={{ color: activeCol.text }}>
          {shortFloorTag(activeBand.label)}
        </span>
        <span className="text-[9px] leading-none text-neutral-400" aria-hidden="true">▸</span>
      </button>
    );
  }

  return (
    <div
      data-testid="station-depth-stack"
      aria-label={`Station depth: ${bands.length} levels, ${summary}`}
      data-map-cover
      className="pointer-events-none relative w-[186px] overflow-hidden rounded-2xl border border-[#262626] bg-[#0B0B0B]/95 px-1.5 py-1 shadow-lg backdrop-blur lg:w-[210px]"
    >
      <div className="mb-0.5 flex items-baseline justify-between gap-1 px-0.5">
        <span className="text-[10px] font-extrabold tracking-tight text-[#F7B500]">
          {bands.length} levels
        </span>
        <span className="truncate text-[9px] font-semibold text-neutral-300">
          {summary}
        </span>
      </div>
      {fullSvg}
    </div>
  );
}
