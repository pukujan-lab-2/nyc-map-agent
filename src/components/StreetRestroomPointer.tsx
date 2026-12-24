import { useEffect, useRef } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { cameraTransform } from "@/lib/map/cameraTransform";
import { useRestroomPin } from "@/lib/store/restroomWalk";

export interface StreetCameraView {
  eyeLng: number;
  eyeLat: number;
  eyeAlt: number;
  bearingDeg: number;
  pitchDeg: number;
  fovDeg: number;
  width: number;
  height: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  padBottom: number;
}

const TARGET_HEIGHT_M = 3.8;
const MIN_HEADER_CLEAR_Y = 122;

/**
 * Projects a street-level world coordinate onto screen pixels relative to the
 * current camera pose. Returns null when behind the camera, too far away, or
 * outside the visible frame.
 */
export function projectEyePoint(
  view: StreetCameraView,
  lon: number,
  lat: number,
  heightM = TARGET_HEIGHT_M,
): { x: number; y: number } | null {
  const cosLat = Math.cos((view.eyeLat * Math.PI) / 180);
  const dx = (lon - view.eyeLng) * 111_320 * cosLat;
  const dy = (lat - view.eyeLat) * 110_540;
  const dz = heightM - view.eyeAlt;

  const th = (view.bearingDeg * Math.PI) / 180;
  const p = (view.pitchDeg * Math.PI) / 180;

  const ahead = dx * Math.sin(th) + dy * Math.cos(th);
  const right = dx * Math.cos(th) - dy * Math.sin(th);
  const fwd = ahead * Math.sin(p) - dz * Math.cos(p);
  const up = ahead * Math.cos(p) + dz * Math.sin(p);

  if (!Number.isFinite(fwd) || fwd <= 0.5 || fwd > 260) return null;

  const f = (view.height / 2) / Math.tan((view.fovDeg * Math.PI) / 360);
  const x = view.width / 2 + (view.padLeft - view.padRight) / 2 + (right / fwd) * f;
  const y = view.height / 2 + (view.padTop - view.padBottom) / 2 - (up / fwd) * f;

  if (x < 8 || x > view.width - 8 || y > view.height - 24) return null;
  const minY = Math.max(MIN_HEADER_CLEAR_Y, view.padTop + 58);
  const maxY = Math.max(minY, view.height - view.padBottom - 16);
  return {
    x: Math.max(44, Math.min(view.width - 44, x)),
    y: Math.min(maxY, Math.max(minY, y)),
  };
}

/** Projects a geographic point above the street using a live MapLibre map. */
export function projectStreetPoint(
  map: MapLibreMap,
  lon: number,
  lat: number,
  heightM = TARGET_HEIGHT_M,
): { x: number; y: number } | null {
  const cv = map.getCanvas();
  const width = cv.clientWidth;
  const height = cv.clientHeight;
  if (width <= 0 || height <= 0) return null;

  const bearingDeg = map.getBearing();
  const pitchDeg = map.getPitch();
  const fovDeg = map.getVerticalFieldOfView();
  const pad = map.getPadding();

  const tr = cameraTransform(map);
  const rawEye = tr?.getCameraLngLat();
  const rawAlt = tr?.getCameraAltitude();

  let eyeLng: number;
  let eyeLat: number;
  let eyeAlt: number;

  if (
    rawEye &&
    Number.isFinite(rawEye.lng) &&
    Number.isFinite(rawEye.lat) &&
    typeof rawAlt === "number" &&
    Number.isFinite(rawAlt)
  ) {
    eyeLng = rawEye.lng;
    eyeLat = rawEye.lat;
    eyeAlt = rawAlt;
  } else {
    const c = map.getCenter();
    const f = (height / 2) / Math.tan((fovDeg * Math.PI) / 360);
    const dist = (f * (40_075_016.686 * Math.cos((c.lat * Math.PI) / 180))) / (512 * 2 ** map.getZoom());
    const p = (pitchDeg * Math.PI) / 180;
    const th = (bearingDeg * Math.PI) / 180;
    const back = dist * Math.sin(p);
    const cosLat = Math.cos((c.lat * Math.PI) / 180);
    eyeLng = c.lng - (back * Math.sin(th)) / (111_320 * cosLat);
    eyeLat = c.lat - (back * Math.cos(th)) / 110_540;
    eyeAlt = dist * Math.cos(p);
  }

  return projectEyePoint(
    {
      eyeLng,
      eyeLat,
      eyeAlt,
      bearingDeg,
      pitchDeg,
      fovDeg,
      width,
      height,
      padLeft: pad.left ?? 0,
      padRight: pad.right ?? 0,
      padTop: pad.top ?? 0,
      padBottom: pad.bottom ?? 0,
    },
    lon,
    lat,
    heightM,
  );
}

/**
 * High-contrast non-interactive Street View pointer badge and downward arrow
 * hovering over the target restroom storefront.
 */
export function StreetRestroomPointer({
  map,
  active,
}: {
  map: MapLibreMap | null;
  active: boolean;
}) {
  const pin = useRestroomPin();
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!active || !pin || !map) return;

    const update = () => {
      const el = ref.current;
      if (!el) return;
      const pos = projectStreetPoint(map, pin.lon, pin.lat, TARGET_HEIGHT_M);
      if (!pos) {
        el.style.opacity = "0";
        return;
      }
      el.style.transform = `translate3d(${Math.round(pos.x)}px, ${Math.round(pos.y)}px, 0) translate(-50%, -100%)`;
      el.style.opacity = "1";
    };

    update();
    map.on("move", update);
    map.on("render", update);
    map.on("resize", update);
    return () => {
      map.off("move", update);
      map.off("render", update);
      map.off("resize", update);
    };
  }, [map, active, pin]);

  if (!active || !pin || !map) return null;

  const isPublic = pin.business === false;
  const fill = isPublic ? "#006B3F" : "#F7B500";
  const ink = isPublic ? "#FFFFFF" : "#0B0B0B";
  const edge = isPublic ? "#FFFFFF" : "#0B0B0B";

  return (
    <div
      ref={ref}
      data-testid="street-restroom-pointer"
      aria-hidden="true"
      className="pointer-events-none select-none absolute left-0 top-0 z-10 flex flex-col items-center"
      style={{ opacity: 0, willChange: "transform, opacity" }}
    >
      <div
        className="flex max-w-[220px] items-center gap-1.5 whitespace-nowrap rounded-full border-2 px-3 py-1 text-[13px] font-extrabold shadow-lg"
        style={{ backgroundColor: fill, borderColor: edge, color: ink }}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className="shrink-0">
          <circle cx="5" cy="3.2" r="1.4" fill={ink} />
          <path d="M3 6.2h4v4.2H6v3.6H4v-3.6H3V6.2Z" fill={ink} />
          <circle cx="11" cy="3.2" r="1.4" fill={ink} />
          <path d="M9.6 6.2h2.8l1.2 4.5h-1.4V14h-2.4v-3.3H8.4l1.2-4.5Z" fill={ink} />
        </svg>
        <span className="truncate">{pin.name}</span>
      </div>
      <svg width="28" height="22" viewBox="0 0 28 22" fill="none" className="-mt-0.5 drop-shadow">
        <path
          d="M14 20L3 3h22L14 20Z"
          fill={fill}
          stroke={edge}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
